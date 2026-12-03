import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { normalizeCheckoutConfig } from "@/types/checkout-config";

/**
 * Identidade do checkout público: nome e logo vêm da configuração do PRODUTO
 * (checkout_config.logo_url / seo.title / footer.logo_url), não do branding
 * global da plataforma. Decisão 2 do AGENTS.md: checkout é config manual por
 * produto — nada de preset global vazando.
 *
 * Fallback para platform_settings só quando o produto não definiu nada (evita
 * o "EduStream" hardcoded de antes em instalações novas).
 */
export interface CheckoutBranding {
  name: string;
  logoUrl: string;
  footerText: string;
}

export function useCheckoutBranding(): CheckoutBranding {
  const { slug, productId } = useParams<{ slug?: string; productId?: string }>();

  const { data: product } = useQuery({
    queryKey: ["checkout-branding", slug ?? productId],
    queryFn: async () => {
      let query = supabase.from("products").select("name, checkout_config, checkout_slug");
      query = productId
        ? query.eq("id", productId)
        : query.eq("checkout_slug", slug!).eq("active", true);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!slug || !!productId,
    staleTime: 1000 * 60 * 5,
  });

  const { data: platform } = useQuery({
    queryKey: ["checkout-branding-platform"],
    queryFn: async () => {
      const { data } = await supabase
        .from("platform_settings_public")
        .select("page_title, logo_text, logo_horizontal_url, logo_image_url, favicon_url")
        .eq("is_active", true)
        .maybeSingle();
      return data;
    },
    staleTime: 1000 * 60 * 5,
  });

  const config = normalizeCheckoutConfig(product?.checkout_config);

  return {
    // Nome do site (Personalização) vence o nome do produto no cabeçalho e
    // rodapé — é o que o admin espera ao trocar a identidade da plataforma.
    // Só um título SEO explícito no produto tem prioridade sobre ele.
    // Enquanto carrega, não mostra "Flow" (nome antigo do PWA): string vazia
    // evita o flash de identidade errada no header/rodapé.
    name:
      config.seo.title ||
      platform?.page_title ||
      platform?.logo_text ||
      product?.name ||
      "",
    logoUrl:
      config.footer.logo_url ||
      config.logo_url ||
      platform?.logo_horizontal_url ||
      platform?.logo_image_url ||
      "",
    footerText: config.footer.text || "",
  };
}
