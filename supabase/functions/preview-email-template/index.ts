// Prévia fiel dos templates transacionais: usa o MESMO renderEmail do envio
// (layout, nome, logo e cor de Personalização). Nunca envia nada.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, validateCSRF } from "../_shared/cors.ts";
import { loadEmailSettings, renderEmail, type EmailType } from "../_shared/email.ts";

const PREVIEW_VARS: Record<string, string> = {
  login_url: "https://v5.flowmembers.app/login",
  user_name: "João Silva",
  user_email: "joao@example.com",
  nome: "João Silva",
  total: "R$ 97,00",
  produto: "Curso de Exemplo",
  curso: "Curso de Exemplo",
  cursos: "Curso de Exemplo",
  itens: "Aula 1 — Boas-vindas",
  aula: "Aula 1 — Boas-vindas",
  pagamento: "PIX",
  level: "5",
  xp: "1250",
  medalha: "Primeira Aula",
  descricao_medalha: "Concluiu a primeira aula",
  xp_medalha: "50",
  dias_ofensiva: "7",
};

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const csrf = validateCSRF(req);
  if (csrf) return csrf;

  try {
    const auth = req.headers.get("Authorization") ?? "";
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    const anon = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: auth } } },
    );
    const { data: { user } } = await anon.auth.getUser(token);
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: corsHeaders,
      });
    }
    const { data: role } = await anon
      .from("user_roles")
      .select("role").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    if (!role) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: corsHeaders,
      });
    }

    // Service role só para ler configurações; a autorização já foi conferida.
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );
    const settings = await loadEmailSettings(supabase);
    if (!settings) {
      return new Response(JSON.stringify({ error: "Configurações de e-mail inativas" }), {
        status: 422, headers: corsHeaders,
      });
    }
    const body = await req.json().catch(() => ({}));
    const type = (typeof body.type === "string" ? body.type : "notification") as EmailType;
    const subject = typeof body.subject === "string" ? body.subject : undefined;

    const rendered = await renderEmail(supabase, settings, null, {
      type,
      subject,
      variables: PREVIEW_VARS,
    });

    return new Response(JSON.stringify({ html: rendered.html, subject: rendered.subject }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500, headers: corsHeaders,
    });
  }
});
