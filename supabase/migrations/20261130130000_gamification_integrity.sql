-- Integridade do motor de gamificação (Fase 2).
--
-- Problemas corrigidos:
--   1. user_progress e user_achievements sem UNIQUE, mas onConflict no código.
--   2. XP concedido por leitura-modifica-escrita sem transação (race/dupes).
--   3. lessons_today nunca era zerado -> e-mail "Ofensiva em Risco" morto.
--   4. Dia do aluno em UTC, enquanto drip/assinaturas usam America/São_Paulo.
--
-- Toda a escrita de XP/streak passa a acontecer dentro das RPCs abaixo, com
-- lock de linha em user_stats e incremento atômico.

-- ============================================================================
-- 1. Deduplicação + constraints únicas
-- ============================================================================

with duplicados as (
    select id,
           row_number() over (
               partition by user_id, lesson_id
               order by coalesce(completed_at, last_watched_at, created_at) desc, id desc
           ) as rn
    from public.user_progress
)
delete from public.user_progress p
using duplicados d
where p.id = d.id and d.rn > 1;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'user_progress_user_id_lesson_id_key'
          and conrelid = 'public.user_progress'::regclass
    ) then
        alter table public.user_progress
            add constraint user_progress_user_id_lesson_id_key unique (user_id, lesson_id);
    end if;
end;
$$;

with duplicados as (
    select id,
           row_number() over (
               partition by user_id, achievement_id
               order by unlocked_at asc, id asc
           ) as rn
    from public.user_achievements
)
delete from public.user_achievements ua
using duplicados d
where ua.id = d.id and d.rn > 1;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'user_achievements_user_id_achievement_id_key'
          and conrelid = 'public.user_achievements'::regclass
    ) then
        alter table public.user_achievements
            add constraint user_achievements_user_id_achievement_id_key unique (user_id, achievement_id);
    end if;
end;
$$;

-- ============================================================================
-- 2. RPC de conclusão de aula (upsert + XP + streak num só ponto)
-- ============================================================================

create or replace function public.complete_lesson(
    p_user_id uuid,
    p_lesson_id uuid,
    p_course_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
    v_primeira boolean;
    v_dados jsonb;
    v_stats public.user_stats%rowtype;
    v_total integer;
    v_nivel integer;
    v_streak integer;
    v_best integer;
    v_aulas integer;
    v_dias integer;
    v_hoje date := (timezone('America/Sao_Paulo', now()))::date;
begin
    -- xmax = 0 sinaliza INSERT; UPDATE sobConflict tem xmax > 0. Assim a
    -- decisão de dar XP é atômica, não uma leitura separada sujeita a race.
    insert into public.user_progress
        (user_id, lesson_id, course_id, progress_percent, completed, completed_at, last_watched_at)
    values
        (p_user_id, p_lesson_id, p_course_id, 100, true, now(), now())
    on conflict (user_id, lesson_id) do update set
        progress_percent = 100,
        completed = true,
        completed_at = coalesce(public.user_progress.completed_at, now()),
        last_watched_at = now()
    returning (xmax = 0) into v_primeira;

    v_dados := jsonb_build_object(
        'progress_percent', 100,
        'completed', true,
        'last_watched_at', now()
    );

    if v_primeira then
        insert into public.user_stats
            (user_id, total_xp, level, current_streak, best_streak, lessons_today, last_activity_date)
        values
            (p_user_id, 0, 1, 0, 0, 0, null)
        on conflict (user_id) do nothing;

        select * into v_stats from public.user_stats where user_id = p_user_id for update;

        v_dias := v_hoje - v_stats.last_activity_date;
        v_streak := coalesce(v_stats.current_streak, 0);

        if v_dias is null then
            v_streak := 1;
        elsif v_dias = 1 then
            v_streak := v_streak + 1;
        elsif v_dias > 1 then
            v_streak := 1;
        end if;

        v_best := greatest(coalesce(v_stats.best_streak, 0), v_streak);

        if v_stats.last_activity_date = v_hoje then
            v_aulas := coalesce(v_stats.lessons_today, 0) + 1;
        else
            v_aulas := 1;
        end if;

        v_total := coalesce(v_stats.total_xp, 0) + 50;
        v_nivel := (v_total / 100) + 1;

        update public.user_stats
           set total_xp = v_total,
               level = v_nivel,
               current_streak = v_streak,
               best_streak = v_best,
               lessons_today = v_aulas,
               last_activity_date = v_hoje,
               updated_at = now()
         where user_id = p_user_id;
    end if;

    return jsonb_build_object(
        'data', v_dados,
        'xpGained', case when v_primeira then 50 else 0 end
    );
end;
$function$;

revoke execute on function public.complete_lesson(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.complete_lesson(uuid, uuid, uuid) to service_role;

-- ============================================================================
-- 3. RPC de concessão de conquistas (insert idempotente + XP atômico)
-- ============================================================================

create or replace function public.grant_achievements(
    p_user_id uuid,
    p_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
    v_inseridos uuid[];
    v_xp integer := 0;
    v_total integer;
    v_nivel integer;
    v_velho_nivel integer;
begin
    with inseridos as (
        insert into public.user_achievements (user_id, achievement_id)
        select p_user_id, unnest(coalesce(p_ids, '{}'::uuid[]))
        on conflict (user_id, achievement_id) do nothing
        returning achievement_id
    )
    select array_agg(achievement_id) into v_inseridos from inseridos;

    select coalesce(sum(xp_reward), 0) into v_xp
    from public.achievements
    where id = any(coalesce(v_inseridos, '{}'::uuid[]));

    insert into public.user_stats (user_id, total_xp, level)
    values (p_user_id, 0, 1)
    on conflict (user_id) do nothing;

    select level into v_velho_nivel from public.user_stats where user_id = p_user_id;

    update public.user_stats
       set total_xp = coalesce(total_xp, 0) + v_xp,
           level = ((coalesce(total_xp, 0) + v_xp) / 100) + 1,
           updated_at = now()
     where user_id = p_user_id
    returning total_xp, level into v_total, v_nivel;

    return jsonb_build_object(
        'inserted', coalesce(v_inseridos, '{}'::uuid[]),
        'xp', v_xp,
        'totalXp', v_total,
        'level', v_nivel,
        'oldLevel', v_velho_nivel
    );
end;
$function$;

revoke execute on function public.grant_achievements(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.grant_achievements(uuid, uuid[]) to service_role;

-- ============================================================================
-- 4. Reset diário de lessons_today (America/São_Paulo)
-- ============================================================================

create or replace function public.reset_daily_lesson_counts()
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
    v_afetados integer;
begin
    update public.user_stats
       set lessons_today = 0,
           updated_at = now()
     where coalesce(lessons_today, 0) <> 0
       and (
           last_activity_date is null
           or last_activity_date < (timezone('America/Sao_Paulo', now()))::date
       );

    get diagnostics v_afetados = row_count;
    return v_afetados;
end;
$function$;

revoke execute on function public.reset_daily_lesson_counts() from public, anon, authenticated;
grant execute on function public.reset_daily_lesson_counts() to service_role;

do $$
begin
    if exists (select 1 from cron.job where jobname = 'reset-daily-lessons') then
        perform cron.unschedule('reset-daily-lessons');
    end if;
end;
$$;

-- 03:00 UTC = 00:00 em Brasília. Antes do retention-cron das 21:00 UTC.
select cron.schedule(
    'reset-daily-lessons',
    '0 3 * * *',
    'select public.reset_daily_lesson_counts();'
);
