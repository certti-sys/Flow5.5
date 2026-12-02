/**
 * Layout HTML dos e-mails transacionais e do funil de carrinho.
 *
 * Um único lugar para o "padrão" visual: header escuro, cartão branco,
 * CTA em destaque e rodapé. Transactional (email.ts) e carrinho
 * (cart-email.ts) chamam a mesma função — o que muda é o conteúdo e o CTA.
 */

export type BrandedEmailOptions = {
  subject: string;
  greeting: string;
  message: string;
  logoUrl: string;
  platformName: string;
  primaryColor: string;
  ctaLabel?: string;
  ctaUrl?: string;
};

/** Texto do admin/variável nunca deve virar markup no e-mail. */
export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Luminância simples: texto preto em cor clara, branco em cor escura. */
export function foregroundOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#000000";
  const h = m[1];
  const channel = (n: number) => {
    const v = n / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const l =
    0.2126 * channel(parseInt(h.slice(0, 2), 16)) +
    0.7152 * channel(parseInt(h.slice(2, 4), 16)) +
    0.0722 * channel(parseInt(h.slice(4, 6), 16));
  return l > 0.4 ? "#000000" : "#ffffff";
}

export function renderBrandedEmail(opts: BrandedEmailOptions): string {
  const ctaLabel = opts.ctaLabel || "Acessar Plataforma";
  const ctaUrl = opts.ctaUrl || "{{login_url}}";
  const primary = opts.primaryColor || "#18181b";
  const fg = foregroundOn(primary);

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f4f4f5; color: #18181b; margin: 0; padding: 0; }
    .wrapper { background-color: #f4f4f5; padding: 40px 20px; }
    .container { max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06); }
    .header { background-color: #18181b; padding: 40px 20px; text-align: center; }
    .logo { max-height: 48px; max-width: 220px; margin-bottom: 20px; }
    .title { color: #ffffff; font-size: 24px; font-weight: 700; margin: 0; letter-spacing: -0.025em; }
    .content { padding: 40px; line-height: 1.6; }
    .greeting { font-size: 18px; font-weight: 600; color: #18181b; margin-bottom: 16px; }
    .message { font-size: 16px; color: #52525b; margin-bottom: 32px; white-space: normal; }
    .summary { border: 1px solid #e4e4e7; border-left: 4px solid ${primary}; border-radius: 10px; padding: 16px 20px; margin: 0 0 32px; background-color: #fafafa; }
    .summary-name { font-size: 16px; font-weight: 700; color: #18181b; }
    .summary-price { font-size: 14px; color: #52525b; margin-top: 4px; }
    .footer { padding: 20px; text-align: center; font-size: 12px; color: #a1a1aa; background-color: #fafafa; }
    .button { display: inline-block; padding: 14px 28px; background-color: ${primary}; color: ${fg}; text-decoration: none; border-radius: 10px; font-weight: 700; font-size: 15px; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <div class="header">
        ${opts.logoUrl ? `<img src="${opts.logoUrl}" alt="${opts.platformName}" class="logo">` : ""}
        <h1 class="title">${opts.subject}</h1>
      </div>
      <div class="content">
        <div class="greeting">${opts.greeting}</div>
        <div class="message">${opts.message}</div>
        <div style="text-align: center;">
          <a href="${ctaUrl}" class="button">${ctaLabel}</a>
        </div>
      </div>
      <div class="footer">
        &copy; ${new Date().getFullYear()} ${opts.platformName}. Todos os direitos reservados.
      </div>
    </div>
  </div>
</body>
</html>
  `;
}
