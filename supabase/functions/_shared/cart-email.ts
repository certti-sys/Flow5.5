/**
 * E-mail do funil de carrinho com a identidade da plataforma.
 *
 * O texto continua puro no banco (cart_recovery_settings.templates) — aqui só
 * entra o envelope: nome/logo de Personalização e cor do tema ativo (preset
 * vence a cor manual, mesma regra do manifesto PWA). O botão leva ao checkout.
 */
import { escapeHtml, renderBrandedEmail } from "./email-layout.ts";
import { loadBranding, type Branding } from "./email-branding.ts";

export type CartVars = {
  nome: string;
  produto: string;
  preco: string;
  link: string;
};

export { loadBranding, type Branding };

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
