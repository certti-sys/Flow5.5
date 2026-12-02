import { logger } from "./logger.ts";
import { escapeHtml, renderBrandedEmail } from "./email-layout.ts";
import { hslToHex, loadBranding, type Branding } from "./email-branding.ts";

/**
 * Renderização e entrega de e-mail transacional.
 *
 * Vive aqui, e não em `send-email`, porque agora há dois chamadores: a edge
 * `send-email` (chamada avulsa/teste) e o drenador da fila durável
 * (`email-queue.ts`). Duplicar o render faria o e-mail da fila sair sem marca,
 * sem template e sem a checagem de bloqueio do Brevo.
 */

export type EmailSettings = {
  provider: string;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_user: string | null;
  smtp_password: string | null;
  smtp_secure: boolean | null;
  brevo_api_key: string | null;
  from_email: string;
  from_name: string;
  welcome_subject: string | null;
  welcome_template: string | null;
  template_colors: Record<string, any> | null;
};

export type EmailType =
  | "welcome"
  | "notification"
  | "password_reset"
  | "custom"
  | "level_up"
  | "achievement_unlocked"
  | "streak_at_risk";

export async function loadEmailSettings(supabase: any): Promise<EmailSettings | null> {
  const { data } = await supabase.from("email_settings").select("*").eq("is_active", true).single();
  return (data as EmailSettings) ?? null;
}

/** Tipos marcados pelo admin como desligados não devem ser enfileirados. */
export function isTypeEnabled(settings: EmailSettings, type: EmailType): boolean {
  if (type === "welcome" || type === "password_reset" || type === "custom") return true;
  const toggles = settings.template_colors?.notification_toggles ?? {};
  return toggles[type] !== false;
}

async function sendViaBrevo(
  apiKey: string,
  fromEmail: string,
  fromName: string,
  to: string,
  toName: string | undefined,
  subject: string,
  html: string,
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: fromName, email: fromEmail },
        to: [{ email: to, name: toName || to }],
        subject,
        htmlContent: html,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      logger.error("Error via Brevo", data);
      return { success: false, error: data.message || "Error via Brevo" };
    }
    return { success: true, messageId: data.messageId };
  } catch (error: any) {
    logger.error("Brevo exception", error);
    return { success: false, error: error.message };
  }
}

/**
 * O Brevo aceita o POST e bloqueia depois, na fila: sem esta checagem o painel
 * mostra "enviado" e o e-mail nunca chega. Falha de rede aqui não bloqueia o
 * envio — é diagnóstico, não pré-requisito.
 */
async function isBrevoBlocked(apiKey: string, email: string): Promise<string | null> {
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/blockedContacts?limit=100", {
      headers: { accept: "application/json", "api-key": apiKey },
    });
    if (!response.ok) return null;

    const data = await response.json().catch(() => null);
    const hit = (data?.contacts ?? []).find(
      (c: any) => String(c?.email ?? "").toLowerCase() === email.toLowerCase(),
    );
    if (!hit) return null;

    const reason = hit?.reason?.message || hit?.reason?.code || "sem motivo informado";
    return `Destinatário bloqueado no Brevo (${reason})`;
  } catch {
    return null;
  }
}

export function replaceVariables(template: string, variables: Record<string, string>): string {
  let result = template;
  for (const [key, value] of Object.entries(variables)) {
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), value || "");
  }
  return result;
}

/** Usa o mesmo layout do funil, com os dados vivos de Personalização. */
function getBrandedWrapper(
  content: string,
  vars: {
    logo_url: string;
    platform_name: string;
    primary_color: string;
    subject: string;
    greeting: string;
  },
): string {
  return renderBrandedEmail({
    subject: vars.subject,
    greeting: vars.greeting,
    message: content,
    logoUrl: vars.logo_url,
    platformName: vars.platform_name,
    primaryColor: vars.primary_color,
    ctaLabel: "Acessar Plataforma",
    ctaUrl: "{{login_url}}",
  });
}

export type RenderedEmail = { subject: string; html: string; skipped: boolean };

/** Monta assunto e HTML a partir do template do admin; cai no texto padrão. */
export async function renderEmail(
  supabase: any,
  settings: EmailSettings,
  _platform: any,
  input: {
    type: EmailType;
    subject?: string;
    html?: string;
    variables?: Record<string, string>;
  },
): Promise<RenderedEmail> {
  // `login_url` vazio, não ausente: o botão do wrapper usa `{{login_url}}` e um
  // `replaceVariables` sem a chave deixaria o link literal no HTML.
  const variables = { login_url: "", ...(input.variables ?? {}) };
  // Nome, logo e cor vêm de Personalização (mesma fonte do funil e do PWA).
  const branding = await loadBranding(supabase);
  const templates = settings.template_colors?.email_templates ?? {};

  let fSubject = input.subject || "";
  let fHtml = input.html || "";

  if (input.type === "welcome" && settings.welcome_template) {
    fSubject = settings.welcome_subject || "Bem-vindo!";
    fHtml = replaceVariables(settings.welcome_template, {
      ...variables,
      login_url: variables.login_url || "",
    });
  } else if (templates[input.type]) {
    const template = templates[input.type];
    fSubject = replaceVariables(template.subject || settings.welcome_subject || "", variables);
    const greeting = replaceVariables(template.greeting || "", variables);
    const message = replaceVariables(template.message || "", variables);

    fHtml = getBrandedWrapper(message, {
      logo_url: branding.logoUrl,
      platform_name: branding.platformName,
      primary_color: branding.primaryColor,
      subject: fSubject,
      greeting,
    });

    fHtml = replaceVariables(fHtml, variables);
  }

  // Sem template configurado (ex.: instalação nova) o e-mail sairia vazio.
  if (!fHtml.trim()) {
    fSubject = fSubject || settings.welcome_subject || "Bem-vindo!";
    fHtml = getBrandedWrapper(
      replaceVariables(
        "Sua conta foi criada.\n\nE-mail: {{user_email}}\nSenha temporária: {{temp_password}}\n\nRecomendamos alterar a senha no primeiro acesso.",
        variables,
      ),
      {
        logo_url: branding.logoUrl,
        platform_name: branding.platformName,
        primary_color: branding.primaryColor,
        subject: fSubject,
        greeting: `Olá, ${variables.user_name || ""}`.trim(),
      },
    );
    fHtml = replaceVariables(fHtml, variables);
  }

  return { subject: fSubject, html: fHtml, skipped: false };
}

export type DeliveryResult = {
  success: boolean;
  /** `true` quando não adianta insistir (sem chave, destinatário bloqueado). */
  permanent?: boolean;
  /** `true` quando o endereço está morto/descadastrado: vira opt-out. */
  optOut?: boolean;
  error?: string;
};

/** Renderiza e entrega. Quem chama é dono de registrar o resultado na fila. */
export async function deliverEmail(
  settings: EmailSettings,
  input: { to: string; toName?: string; subject: string; html: string },
): Promise<DeliveryResult> {
  if (!settings.brevo_api_key) {
    return { success: false, permanent: true, error: "brevo_api_key não configurada em email_settings" };
  }

  const blocked = await isBrevoBlocked(settings.brevo_api_key, input.to);
  // O Brevo bloqueia justamente em hard bounce e descadastro: insistir só
  // queima reputação de domínio. Isso vira opt-out, não retry.
  if (blocked) return { success: false, permanent: true, optOut: true, error: blocked };

  const result = await sendViaBrevo(
    settings.brevo_api_key,
    settings.from_email,
    settings.from_name,
    input.to,
    input.toName,
    input.subject,
    input.html,
  );

  return { success: result.success, error: result.error };
}
