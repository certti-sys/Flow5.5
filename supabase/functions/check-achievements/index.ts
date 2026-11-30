import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, validateCSRF } from "../_shared/cors.ts";
import { logger } from "../_shared/logger.ts";
import { checkRateLimit } from "../_shared/rate-limiter.ts";
import { enqueueEmail } from "../_shared/email-queue.ts";
import { z } from "https://esm.sh/zod@3.22.4";

interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  criteria_type: string;
  criteria_value: number;
  xp_reward: number;
  order_index?: number;
}

const UserAchievementSchema = z.object({
  achievement_id: z.string().uuid(),
});

type UserAchievement = z.infer<typeof UserAchievementSchema>;

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const csrfError = validateCSRF(req);
  if (csrfError) return csrfError;

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) throw new Error('No authorization header');

    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: userError } = await supabaseClient.auth.getUser(token);
    if (userError || !user) throw new Error('Invalid user token');

    // --- RATE LIMITING ---
    const rateLimit = await checkRateLimit(supabaseClient, user.id, 'check-achievements', 30, 60);
    if (!rateLimit.allowed) {
      return new Response(JSON.stringify({ error: 'Muitas solicitações.' }), { status: 429, headers: corsHeaders });
    }

    // Fetch user profile for notifications
    const { data: profile } = await supabaseClient.from('profiles').select('name, email, whatsapp').eq('id', user.id).single();

    const { data: achievements } = await supabaseClient.from('achievements').select('*').order('order_index');
    const { data: userAchievements } = await supabaseClient.from('user_achievements').select('achievement_id').eq('user_id', user.id);
    const unlockedIds = new Set(userAchievements?.map((ua: any) => ua.achievement_id) || []);

    let { data: userStats } = await supabaseClient.from('user_stats').select('*').eq('user_id', user.id).single();
    if (!userStats) {
      // Create initial stats if missing
      const { data: initialStats } = await supabaseClient.from('user_stats').insert({ user_id: user.id, total_xp: 0, level: 1 }).select().single();
      userStats = initialStats;
    }

    let oldLevel = userStats?.level || 1;

    // Fetch progress data
    const { count: lessonsCompleted } = await supabaseClient.from('user_progress').select('*', { count: 'exact', head: true }).eq('user_id', user.id).eq('completed', true);

    // Critérios adicionais (item 8 das pendências), ambos com service role:
    //   course_completed  -> cursos com 100% de progresso via RPC existente
    //   comments_count    -> total de comentários do aluno
    const { data: enrolledCourses } = await supabaseClient
      .from('user_course_access')
      .select('course_id')
      .eq('user_id', user.id);
    let coursesCompleted = 0;
    for (const row of enrolledCourses ?? []) {
      const { data: percent } = await supabaseClient.rpc('course_completion_percent', {
        p_user_id: user.id,
        p_course_id: row.course_id,
      });
      if ((percent ?? 0) >= 100) coursesCompleted++;
    }
    const { count: commentsCount } = await supabaseClient
      .from('comments')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id);

    const candidatos: Achievement[] = [];

    for (const achievement of (achievements || [])) {
      if (unlockedIds.has(achievement.id)) continue;

      let shouldUnlock = false;
      const criteriaValue = achievement.criteria_value;

      switch (achievement.criteria_type) {
        case 'lessons_completed': shouldUnlock = (lessonsCompleted || 0) >= criteriaValue; break;
        case 'streak_days': shouldUnlock = (userStats?.current_streak || 0) >= criteriaValue; break;
        case 'daily_lessons': shouldUnlock = (userStats?.lessons_today || 0) >= criteriaValue; break;
        case 'course_completed': shouldUnlock = coursesCompleted >= criteriaValue; break;
        case 'comments_count': shouldUnlock = (commentsCount || 0) >= criteriaValue; break;
      }

      if (shouldUnlock) candidatos.push(achievement);
    }

    // Valores atuais de cada critério — reaproveitados no popup para mostrar
    // progresso e qual será a próxima conquista do mesmo tipo.
    const valores: Record<string, number> = {
      lessons_completed: lessonsCompleted || 0,
      streak_days: userStats?.current_streak || 0,
      daily_lessons: userStats?.lessons_today || 0,
      course_completed: coursesCompleted,
      comments_count: commentsCount || 0,
    };

    // Concessão atômica: a RPC insere com ON CONFLICT DO NOTHING e incrementa
    // total_xp/level no mesmo statement. O XP devolvido é o das linhas
    // realmente inseridas, não a soma otimista da edge.
    let inseridos: string[] = [];
    let xpToAdd = 0;
    let totalXp = userStats?.total_xp || 0;
    let newLevel = userStats?.level || 1;

    if (candidatos.length) {
      const { data: grant, error: grantError } = await supabaseClient.rpc('grant_achievements', {
        p_user_id: user.id,
        p_ids: candidatos.map((a) => a.id),
      });
      if (grantError) throw grantError;

      inseridos = (grant?.inserted ?? []) as string[];
      xpToAdd = grant?.xp ?? 0;
      totalXp = grant?.totalXp ?? totalXp;
      newLevel = grant?.level ?? newLevel;
      oldLevel = grant?.oldLevel ?? oldLevel;
    }

    const inseridosSet = new Set(inseridos);
    const newlyUnlocked = candidatos.filter((a) => inseridosSet.has(a.id));

    const todasDesbloqueadas = new Set([...unlockedIds, ...newlyUnlocked.map((a) => a.id)]);
    const fila = newlyUnlocked.map((a) => {
      const atual = valores[a.criteria_type] ?? 0;
      const alvo = a.criteria_value || 1;
      const proxima = (achievements || [])
        .filter((x) => x.criteria_type === a.criteria_type && !todasDesbloqueadas.has(x.id))
        .sort((x, y) => (x.order_index ?? 0) - (y.order_index ?? 0))[0] ?? null;

      return {
        ...a,
        unlocked_at: new Date().toISOString(),
        progress: {
          current: atual,
          target: alvo,
          percent: Math.min(100, Math.round((atual / alvo) * 100)),
        },
        next: proxima
          ? {
              title: proxima.title,
              icon: proxima.icon,
              target: proxima.criteria_value,
              missing: Math.max(0, proxima.criteria_value - atual),
            }
          : null,
      };
    });

    // --- NOTIFICATIONS DISPATCH ---
    const notify = async (type: string, variables: any) => {
      const email = profile?.email || user.email;
      if (!email) return;

      // E-mail vai para a fila durável: se o Brevo estiver fora, a linha fica
      // `queued` e é retentada pelo cron em vez de se perder.
      await enqueueEmail(supabaseClient, {
        to: email,
        toName: profile?.name || 'Aluno',
        type,
        variables,
        source: 'check-achievements',
      });

      // Call WhatsApp Function if user has whatsapp number
      if (profile?.whatsapp) {
        const waPayload = {
          phone: profile.whatsapp,
          templateKey: type,
          variables
        };
        await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-whatsapp`, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json', 
            'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
          },
          body: JSON.stringify(waPayload)
        }).catch(e => logger.error('WhatsApp dispatch error', e));
      }
    };

    // achievement notifications
    for (const ach of newlyUnlocked) {
      await notify('achievement_unlocked', {
        user_name: profile?.name || 'Aluno',
        medalha: ach.title,
        descricao_medalha: ach.description,
        xp_medalha: String(ach.xp_reward)
      });
    }

    // level up notification
    if (newLevel > oldLevel) {
      await notify('level_up', {
        user_name: profile?.name || 'Aluno',
        level: String(newLevel),
        xp: String(totalXp)
      });
    }

    return new Response(
      JSON.stringify({
        // Campos antigos preservados: front existente continua funcionando.
        newlyUnlocked: fila,
        newLevel,
        totalXp,
        levelUp: newLevel > oldLevel,
        // Campos novos para a fila de celebração.
        queue: fila,
        xpGained: xpToAdd,
        xpFromAchievements: xpToAdd,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    logger.error(`Error in check-achievements`, error);
    return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: corsHeaders });
  }
});

