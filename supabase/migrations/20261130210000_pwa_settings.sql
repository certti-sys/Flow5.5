-- Identidade do PWA editável em Admin → Personalização → Branding.
-- O manifesto dinâmico (edge pwa-manifest) passa a ler estes campos com
-- fallback para page_title/logo_text/favicon — sem eles, o derivado antigo.
alter table public.platform_settings
  add column if not exists pwa_name text,
  add column if not exists pwa_short_name text,
  add column if not exists pwa_description text,
  add column if not exists pwa_theme_color text,
  add column if not exists pwa_icon_192_url text,
  add column if not exists pwa_icon_512_url text;

create or replace view public.platform_settings_public
with (security_invoker = false) as
  select id,
    banner_badge_text,
    banner_title_line1,
    banner_title_line2,
    banner_title_line3,
    banner_subtitle,
    banner_button_primary_text,
    banner_button_primary_link,
    banner_button_secondary_text,
    banner_button_secondary_link,
    banner_background_url,
    banner_show_stats_card,
    logo_text,
    logo_image_url,
    logo_horizontal_url,
    favicon_url,
    logo_display_mode,
    page_title,
    gradient_start_color,
    gradient_end_color,
    certificate_signature_url,
    certificate_instructor_name,
    certificate_logo_url,
    certificate_template,
    login_background_url,
    login_overlay_opacity,
    navigation_layout,
    sidebar_default_collapsed,
    is_active,
    monitoring_sentry_dsn,
    monitoring_sentry_active,
    monitoring_internal_logs_active,
    created_at,
    updated_at,
    banner_title_size,
    certificates_enabled,
    pwa_name,
    pwa_short_name,
    pwa_description,
    pwa_theme_color,
    pwa_icon_192_url,
    pwa_icon_512_url
  from public.platform_settings
  where is_active = true;

grant select on public.platform_settings_public to anon, authenticated;
