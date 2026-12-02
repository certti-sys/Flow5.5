// Prévia do e-mail do funil — usa o MESMO builder do envio
// (_shared/cart-email.ts). Nunca enfileira nem envia nada.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, validateCSRF } from "../_shared/cors.ts";
import { buildCartEmail, loadBranding } from "../_shared/cart-email.ts";

const EXEMPLO = {
  nome: "João Silva",
  produto: "Curso de Exemplo",
  preco: "R$ 197,00",
  link: "https://v5.flowmembers.app/c/exemplo",
};

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const csrf = validateCSRF(req);
  if (csrf) return csrf;

  try {
    const auth = req.headers.get("Authorization") ?? "";
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: auth } } },
    );
    const { data: { user } } = await supabase.auth.getUser(token);
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: corsHeaders,
      });
    }
    const { data: role } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();
    if (!role) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: corsHeaders,
      });
    }

    const body = await req.json().catch(() => ({}));
    // Service role só para ler branding: as tabelas de tema são admin-only.
    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );
    const branding = await loadBranding(admin);
    const vars = {
      nome: typeof body.nome === "string" && body.nome ? body.nome : EXEMPLO.nome,
      produto: typeof body.produto === "string" && body.produto ? body.produto : EXEMPLO.produto,
      preco: typeof body.preco === "string" && body.preco ? body.preco : EXEMPLO.preco,
      link: EXEMPLO.link,
    };
    const subject = String(body.subject ?? `Você esqueceu algo em ${vars.produto}`);
    const rawBody = String(
      body.body ??
        `Oi, {nome}! Vi que você começou a comprar {produto} ({preco}) e não terminou.\n\nSeu checkout continua aberto:\n{link}`,
    );
    const resolvedBody = rawBody
      .split("{nome}").join(vars.nome)
      .split("{produto}").join(vars.produto)
      .split("{preco}").join(vars.preco)
      .split("{link}").join(vars.link);

    const html = buildCartEmail({ subject, body: resolvedBody }, vars, branding);
    return new Response(JSON.stringify({ html }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500, headers: corsHeaders,
    });
  }
});
