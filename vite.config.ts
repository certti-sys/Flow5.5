import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 5173,
    strictPort: false,
    headers: {
      // CSP: manter em sincronia com index.html (meta) e vercel.json (produção)
      "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://sdk.mercadopago.com https://js.stripe.com https://connect.facebook.net https://analytics.tiktok.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data: blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.brevo.com https://*.b-cdn.net https://*.bunnycdn.com https://*.googlevideo.com https://*.vimeocdn.com https://api.mercadopago.com https://*.mercadopago.com https://*.mercadolibre.com https://*.mercadolivre.com https://api.stripe.com https://*.stripe.com https://*.pagseguro.uol.com.br https://*.hotmart.com https://*.kiwify.com.br https://connect.facebook.net https://www.facebook.com https://analytics.tiktok.com https://*.tiktok.com https://www.googletagmanager.com https://*.google-analytics.com https://googleads.g.doubleclick.net; frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://www.youtube.com https://youtube.com https://*.youtube.com https://www.youtube-nocookie.com https://vimeo.com https://*.vimeo.com https://player.vimeo.com https://*.wistia.com https://*.wistia.net https://iframe.mediadelivery.net https://*.pandavideo.com.br https://*.vturb.com.br https://player.vturb.com.br https://drive.google.com https://*.mercadopago.com https://*.mercadolibre.com https://*.mercadolivre.com https://*.dropbox.com https://*.onedrive.live.com https://*.sharepoint.com; media-src 'self' https://*.supabase.co https://*.b-cdn.net https://*.bunnycdn.com https://*.googlevideo.com https://*.vimeo.com https://*.cloudfront.net https://*.cloudflare.com; worker-src 'self' blob:; frame-ancestors 'self'; upgrade-insecure-requests;",
      "X-Frame-Options": "SAMEORIGIN",
      "X-Content-Type-Options": "nosniff",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
      "Referrer-Policy": "no-referrer-when-downgrade"
    }
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Otimiza imports de barrel files (regra 2.1 da skill vercel-react-best-practices).
  // Vite 5.4+ transforma `import { X } from 'lucide-react'` em imports diretos,
  // eliminando o custo de carregar 1.583 módulos por página. Sem quebrar TS.
  optimizePackageImports: [
    "lucide-react",
    "@tanstack/react-query",
    "date-fns",
    "recharts",
    "framer-motion",
  ],
  // Sem `manualChunks`: forçar chunks de feature (player, charts, admin...)
  // fazia o Vite gerar <link rel=modulepreload> para TODOS eles no index.html,
  // baixando ~1,6MB no load inicial. As páginas já são `lazy()` no App.tsx —
  // o code-splitting natural é melhor que o forçado aqui.
}));
