// Contrato do agendamento de campanhas: a coluna scheduled_at deixou de ser
// decorativa — a edge escreve e o cron respeita. Sem migration.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const edge = readFileSync('supabase/functions/send-campaign/index.ts', 'utf8');
const ui = readFileSync('src/pages/admin/EmailCampaigns.tsx', 'utf8');
const migration = readFileSync('supabase/migrations/20261118170000_email_campaigns.sql', 'utf8');

assert.ok(migration.includes('scheduled_at timestamptz'), 'coluna scheduled_at não existe');
assert.ok(/action: z\.literal\("schedule"\)/.test(edge), 'edge sem action schedule');
assert.ok(/action: z\.literal\("unschedule"\)/.test(edge), 'edge sem action unschedule');
assert.ok(edge.includes('scheduledAt: z.string().datetime({ offset: true })'), 'data sem validação ISO com offset');
assert.ok(edge.includes('(!c.scheduled_at || c.scheduled_at <= now)'), 'cron não respeita a data');
assert.ok(edge.includes('escolha uma data no futuro'), 'agendamento passado aceito');
assert.ok(edge.includes('scheduled_at: new Date().toISOString()'), 'antecipar não zera a data');
assert.ok(!/unscheduled: body\.action/.test(edge), 'antecipar ainda mexe no contrato do prepare');
// A UI precisa de botão com texto e confirmação, não só ícone mudo.
assert.ok(ui.includes('Agendar'), 'UI sem botão Agendar');
assert.ok(ui.includes('Enviar agora'), 'UI sem botão Enviar agora');
assert.ok(ui.includes('type="datetime-local"'), 'UI sem campo de data');
assert.ok(ui.includes('confirm(`Enviar a campanha'), 'envio sem confirmação');
assert.ok(ui.includes('new Date(c.scheduled_at).getTime() > Date.now()'), 'badge de agendado ausente');

console.log('ok — agendamento: coluna usada, cron respeita, UI com data e envio confirmado.');
