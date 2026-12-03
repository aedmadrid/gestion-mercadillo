/**
 * CORS del endpoint público de auto-guardado.
 *
 * El snippet `verificaso-autolink.js` se incrusta en cualquier web de la casa
 * (`*.aedm.org.es`) y llama a `/api/autolink` con el Bearer del usuario. El
 * endpoint solo acepta orígenes de `aedm.org.es` (y localhost en desarrollo).
 */
export function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    const host = url.hostname.toLowerCase();
    if (url.protocol === "https:" && (host === "aedm.org.es" || host.endsWith(".aedm.org.es"))) {
      return origin;
    }
    if (
      url.protocol === "http:" &&
      (host === "localhost" || host === "127.0.0.1" || host === "[::1]")
    ) {
      return origin;
    }
  } catch {
    /* origen no parseable */
  }
  return null;
}

export function corsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  });
  const allowed = allowedOrigin(origin);
  if (allowed) headers.set("Access-Control-Allow-Origin", allowed);
  return headers;
}
