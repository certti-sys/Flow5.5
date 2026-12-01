// Contrato do manifesto PWA dinâmico: identidade do app instalado segue
// a personalização da plataforma sem mexer em push nem no service worker.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const edge = fs.readFileSync('supabase/functions/pwa-manifest/index.ts', 'utf8');
const config = fs.readFileSync('supabase/config.toml', 'utf8');
const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
const html = fs.readFileSync('index.html', 'utf8');
const hook = fs.readFileSync('src/hooks/useTheme.tsx', 'utf8');
const sw = fs.readFileSync('public/sw.js', 'utf8');
const nginx = fs.readFileSync('nginx.conf', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261130210000_pwa_settings.sql', 'utf8');
const branding = fs.readFileSync('src/components/admin/BrandingCustomization.tsx', 'utf8');
const redirects = fs.readFileSync('public/_redirects', 'utf8');

assert.ok(edge.includes('platform_settings_public'), 'edge não lê identidade da plataforma');
assert.ok(edge.includes('pwa_name') && edge.includes('pwa_icon_512_url'), 'edge ignora campos PWA do admin');
// Multi-host: Vercel (rewrite), Dokploy/nginx (proxy), Netlify/CF (link direto + _redirects).
assert.ok(migration.includes('pwa_name') && migration.includes('platform_settings_public'), 'migration sem campos PWA');
assert.ok(branding.includes('pwa_icon_512_url') && branding.includes('Aplicativo (PWA)'), 'admin sem card PWA');
assert.ok(nginx.includes('proxy_pass $pwa_manifest'), 'nginx sem proxy do manifesto');
assert.ok(redirects.includes('/index.html'), 'Netlify/CF sem fallback de SPA');
assert.ok(edge.includes('theme_settings'), 'edge não lê tema ativo');
assert.ok(edge.includes('THEME_PRESETS'), 'edge não respeita preset global');
assert.ok(edge.includes('application/manifest+json'), 'Content-Type errado');
assert.ok(edge.includes('must-revalidate'), 'sem cache curto no manifesto');
assert.ok(edge.includes('purpose: "maskable"'), 'sem ícone maskable');
assert.ok(/\[functions\.pwa-manifest\][\s\S]*?verify_jwt = false/.test(config), 'rota não é pública');
assert.ok(
  vercel.rewrites?.some((r) => r.source === '/manifest.webmanifest' && r.destination.includes('pwa-manifest')),
  'Vercel sem rewrite do manifesto',
);
assert.ok(html.includes('setThemeColor('), 'sem theme-color na primeira pintura');
// Produção é nginx na VPS (não Vercel): manifesto precisa ser same-origin
// (start_url/scope resolvem contra a origem do manifesto) e cada host faz o
// proxy/rewrite para a edge. CSP default-src 'self' também bloquearia cross-origin.
assert.ok(
  html.includes('<link rel="manifest" href="/manifest.webmanifest" />'),
  'link do manifesto não é same-origin',
);
assert.ok(hook.includes('applyThemeColorMeta(') && hook.includes('hslTokenToHex('), 'React não atualiza theme-color');
assert.ok(sw.includes('self.addEventListener("push"') && sw.includes('self.registration.showNotification'), 'SW de push alterado');

console.log('ok — manifesto PWA dinâmico, theme-color e push intacto');
