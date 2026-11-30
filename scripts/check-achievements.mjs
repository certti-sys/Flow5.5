// Contrato do motor de conquistas: todo critério oferecido no admin
// precisa ser tratado pelo switch de check-achievements, senão a conquista
// fica impossível de ganhar (o banco aceita criteria_type livre).
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rule = (p) => fs.readFileSync(p, 'utf8');

const front = rule('src/pages/admin/Achievements.tsx');
const edge = rule('supabase/functions/check-achievements/index.ts');
const provider = rule('src/components/gamification/CelebrationProvider.tsx');
const modal = rule('src/components/gamification/AchievementCelebrationModal.tsx');
const lesson = rule('src/pages/Lesson.tsx');
const progress = rule('src/hooks/useLessonProgress.ts');
const app = rule('src/App.tsx');
const migration = rule('supabase/migrations/20261130130000_gamification_integrity.sql');
const lessonEdge = rule('supabase/functions/lesson-progress/index.ts');
const retention = rule('supabase/functions/retention-cron/index.ts');

const offered = [...front.matchAll(/value:\s*"([a-z_]+)"/g)].map((m) => m[1]);
const handled = [...edge.matchAll(/case\s+'([a-z_]+)'/g)].map((m) => m[1]);

const esperados = [
  'lessons_completed', 'streak_days', 'daily_lessons',
  'course_completed', 'comments_count',
];

assert.deepEqual(offered, esperados, `Select do admin oferece: ${offered.join(', ')}`);
for (const c of esperados) {
  assert.ok(handled.includes(c), `check-achievements não trata "${c}" — conquista impossível`);
}
assert.ok(edge.includes('course_completion_percent'), 'course_completed sem RPC de progresso');
assert.ok(edge.includes("from('comments')"), 'comments_count sem contagem em comments');

// Contrato da fila de celebração (F1 do sistema de e-mails / gamificação).
assert.ok(edge.includes('queue: fila'), 'edge não devolve a fila de conquistas');
assert.ok(edge.includes('xpFromAchievements'), 'edge não devolve XP das conquistas');
assert.ok(/functions\.invoke\(["']check-achievements["']\)/.test(provider), 'provider parou de checar conquistas');
assert.ok(provider.includes('checkAndCelebrate'), 'provider sem checkAndCelebrate');
assert.ok(app.includes('CelebrationProvider'), 'provider não está montado no App');
assert.ok(!lesson.includes('totalXpGained'), 'Lesson ainda lê totalXpGained (campo inexistente)');
assert.ok(lesson.includes('checkAndCelebrate'), 'botão/PDF não disparam a celebração');
assert.ok(progress.includes('checkAndCelebrate'), 'fim de vídeo não dispara a celebração');
assert.ok(modal.includes('Compartilhar conquista'), 'modal sem compartilhar');
assert.ok(modal.includes('Ver meus troféus'), 'modal sem link para a galeria');
assert.ok(modal.includes('temProxima'), 'modal sem fila de conquistas');

// Integridade do motor (Fase 2).
assert.ok(migration.includes('user_progress_user_id_lesson_id_key'), 'sem UNIQUE em user_progress');
assert.ok(migration.includes('user_achievements_user_id_achievement_id_key'), 'sem UNIQUE em user_achievements');
assert.ok(migration.includes('complete_lesson'), 'sem RPC de conclusão atômica');
assert.ok(migration.includes('grant_achievements'), 'sem RPC de concessão atômica');
assert.ok(migration.includes('reset-daily-lessons'), 'sem reset diário de lessons_today');
assert.ok(lessonEdge.includes("'complete_lesson'"), 'lesson-progress não usa a RPC atômica');
assert.ok(edge.includes("'grant_achievements'"), 'check-achievements não usa a RPC atômica');
assert.ok(retention.includes('hojeBrasilia'), 'retention-cron ainda usa UTC');

console.log(`ok — ${offered.length} critérios, fila de celebração e XP da conquista contratados`);
