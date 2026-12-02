/**
 * E-mail do funil de carrinho com a identidade da plataforma.
 *
 * O texto continua puro no banco (cart_recovery_settings.templates) — aqui só
 * entra o envelope: nome/logo de Personalização e cor do tema ativo (preset
 * vence a cor manual, mesma regra do manifesto PWA). O botão leva ao checkout.
 */
import { THEME_PRESETS } from "../../../src/types/theme-presets.ts";
import { escapeHtml, renderBrandedEmail } from "./email-layout.ts";

export type CartVars = {
  nome: string;
  produto: string;
  preco: string;
  link: string;
};

export type Branding = {
  platformName: string;
  logoUrl: string;
  primaryColor: string;
};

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
  return null;
}

/** Nome, logo e cor vivos em Admin → Personalização. */
export async function loadBranding(supabase: any): Promise<Branding> {
  const { data: platform } = await supabase
    .from("platform_settings")
    .select("page_title, logo_text, logo_horizontal_url, logo_image_url, favicon_url, gradient_end_color")
    .eq("is_active", true)
    .maybeSingle();

  const { data: theme } = await supabase
    .from("theme_settings")
    .select("primary_color, color_palette, preset")
    .eq("is_active", true)
    .maybeSingle();

  const preset = THEME_PRESETS.find((p) => p.id === theme?.preset);
  const primaryColor =
    hslToHex(preset?.dark["--primary"]) ??
    hslToHex((theme?.color_palette as Record<string, string> | null)?.["500"]) ??
    hslToHex(theme?.primary_color) ??
    "#18181b";

  return {
    platformName: platform?.page_title || platform?.logo_text || "Flow",
    logoUrl: platform?.logo_horizontal_url || platform?.logo_image_url || platform?.favicon_url || "",
    primaryColor,
  };
}

function safeUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "#";
  } catch {
    return "#";
  }
}

/**
 * Monta o HTML completo do estágio. `subject`/`body` já chegam com as
 * variáveis interpoladas pela edge (ou pelo preview) — nenhum HTML do admin
 * é confiado, tudo escapado antes de entrar no layout.
 */
export function buildCartEmail(
  content: { subject: string; body: string },
  vars: CartVars,
  branding: Branding,
): string {
  const greeting = vars.nome ? `Olá, ${vars.nome}!` : "Olá!";
  const linhas = content.body
    .split(/\r?\n/)
    .map((linha) => escapeHtml(linha.trim()))
    .filter(Boolean);

  const mensagem = linhas
    .map((linha) => {
      // A linha que só contém o link vira o próprio CTA; as demais seguem texto.
      if (linha === escapeHtml(vars.link)) return "";
      return `<p style="margin:0 0 12px;">${linha}</p>`;
    })
    .join("");

  const resumo = vars.produto
    ? `<div class="summary"><div class="summary-name">${escapeHtml(vars.produto)}</div><div class="summary-price">${escapeHtml(vars.preco)}</div></div>`
    : "";

  return renderBrandedEmail({
    subject: escapeHtml(content.subject),
    greeting: escapeHtml(greeting),
    message: `${mensagem}${resumo}`,
    logoUrl: branding.logoUrl,
    platformName: branding.platformName,
    primaryColor: branding.primaryColor,
    ctaLabel: "Finalizar minha compra",
    ctaUrl: escapeHtml(safeUrl(vars.link)),
  });
}
