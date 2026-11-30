/** Converte o token HSL do tema ("181 96% 50%") em hex para meta/theme-color. */
export function hslTokenToHex(valor: string | null | undefined): string | null {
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

export function applyThemeColorMeta(cor: string | null | undefined) {
  if (!cor) return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = cor;
}
