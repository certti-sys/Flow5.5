import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { THEME_PRESETS } from "../../../src/types/theme-presets.ts";

/**
 * Manifesto PWA dinâmico — a identidade do app instalado segue a personalização
 * feita em Admin → Personalização (nome, cor, favicon). Não substitui o
 * service worker nem muda start_url/scope: inscrições push e instalações
 * existentes continuam válidas.
 *
 * Rota pública, sem JWT. `public/manifest.webmanifest` permanece como fallback
 * estático caso o rewrite do Vercel não esteja ativo.
 */

const FALLBACK = "#8b5cf6";

function hslToHex(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const partes = valor.trim().match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (partes) {
    const h = Number(partes[1]) / 360;
    const s = Number(partes[2]) / 100;
    const l = Number(partes[3]) / 100;
    const chroma = (1 - Math.abs(2 * l - 1)) * s;
    const x = chroma * (1 - Math.abs(((h * 6) % 2) - 1));
    const m = l - chroma / 2;
    let r = 0, g = 0, b = 0;
    if (h < 1 / 6) [r, g, b] = [chroma, x, 0];
    else if (h < 2 / 6) [r, g, b] = [x, chroma, 0];
    else if (h < 3 / 6) [r, g, b] = [0, chroma, x];
    else if (h < 4 / 6) [r, g, b] = [0, x, chroma];
    else if (h < 5 / 6) [r, g, b] = [x, 0, chroma];
    else [r, g, b] = [chroma, 0, x];
    const hex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }
  if (/^#[0-9a-f]{6}$/i.test(valor.trim())) return valor.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(valor.trim())) {
    const v = valor.trim().slice(1);
    return `#${v[0]}${v[0]}${v[1]}${v[1]}${v[2]}${v[2]}`.toLowerCase();
  }
  return null;
}

function escuroDe(hex: string): string {
  // 12% da cor sobre #0a0a0a: fundo do app sem perder a identidade da marca.
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const mix = (c: number) => Math.round(10 * 0.88 + c * 0.12).toString(16).padStart(2, "0");
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

Deno.serve(async (req) => {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ error: "method not allowed" }), { status: 405 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );

  const { data: theme } = await supabase
    .from("theme_settings")
    .select("primary_color, color_palette, preset, is_active")
    .eq("is_active", true)
    .maybeSingle();

  const { data: plataforma } = await supabase
    .from("platform_settings_public")
    .select(
      "page_title, logo_text, favicon_url, logo_image_url, pwa_name, pwa_short_name, pwa_description, pwa_theme_color, pwa_icon_192_url, pwa_icon_512_url",
    )
    .eq("is_active", true)
    .maybeSingle();

  const preset = THEME_PRESETS.find((p) => p.id === theme?.preset);
  const corPrimaria =
    hslToHex(plataforma?.pwa_theme_color) ??
    hslToHex(preset?.dark["--primary"]) ??
    hslToHex((theme?.color_palette as Record<string, string> | null)?.["500"]) ??
    hslToHex(theme?.primary_color) ??
    FALLBACK;

  const corFundo = hslToHex(preset?.dark["--background"]) ?? escuroDe(corPrimaria);
  // Campos próprios do PWA vencem; sem eles, deriva do branding web.
  const nome = plataforma?.pwa_name || plataforma?.page_title || plataforma?.logo_text || "Flow";
  const curto = (plataforma?.pwa_short_name || plataforma?.logo_text || nome).slice(0, 12);
  const descricao = plataforma?.pwa_description || "Cursos online, aulas e certificados.";
  // Chrome escolhe o maior ícone com tamanho DECLARADO para o prompt de
  // instalação. Um favicon com `sizes: "any"` perde para os arquivos estáticos
  // 192/512 — era por isso que o prompt mostrava o "F" antigo mesmo com o
  // logo novo configurado. Declarar 192/512 no ícone custom resolve.
  const icone192 = plataforma?.pwa_icon_192_url || plataforma?.favicon_url || plataforma?.logo_image_url;
  const icone512 = plataforma?.pwa_icon_512_url || icone192;

  const icons = icone192
    ? [
        { src: icone192, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: icone512, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: icone512, sizes: "512x512", type: "image/png", purpose: "maskable" },
      ]
    : [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ];

  const manifest = {
    id: "/",
    name: nome,
    short_name: curto,
    description: descricao,
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: corFundo,
    theme_color: corPrimaria,
    lang: "pt-BR",
    prefer_related_applications: false,
    icons,
  };

  return new Response(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Access-Control-Allow-Origin": "*",
    },
  });
});
