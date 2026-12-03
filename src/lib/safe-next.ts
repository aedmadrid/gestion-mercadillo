/**
 * Solo rutas internas. Devuelve "/" si `next` falta o está vacío y `null`
 * cuando es un destino externo (no se redirige fuera).
 *
 * Es puro y se puede usar en servidor (Astro frontmatter) y en cliente.
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw === "") return "/";
  if (!raw.startsWith("/")) return null;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (/[\u0000-\u001F\u007F]/.test(raw)) return null;
  return raw;
}
