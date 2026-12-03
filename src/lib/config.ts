/**
 * Configuración pública de la app y del cliente OAuth.
 *
 * Astro sustituye `import.meta.env.PUBLIC_*` en el build. Ninguno de estos
 * valores es un secreto: el cliente es público y usa PKCE S256.
 */
const FALLBACK_VERIFICASO_URL = "https://verificaso.aedm.org.es";
const FALLBACK_SITE_URL = "https://gestiona-mercadillo.aedm.org.es";

export const VERIFICASO_URL = String(
  import.meta.env.PUBLIC_VERIFICASO_URL || FALLBACK_VERIFICASO_URL,
).replace(/\/+$/, "");

export const SITE_URL = String(
  import.meta.env.PUBLIC_SITE_URL || FALLBACK_SITE_URL,
).replace(/\/+$/, "");

/** `client_id` registrado en VerificASO para esta web. */
export const OAUTH_CLIENT_ID = String(
  import.meta.env.PUBLIC_OAUTH_CLIENT_ID || "gestion-mercadillo",
).trim();

export const OAUTH_SCOPES = String(
  import.meta.env.PUBLIC_OAUTH_SCOPES || "identity profile.name profile.username",
)
  .trim()
  .replace(/\s+/g, " ");

/** Base de la API de contenido: mismo origen. */
export const API_BASE = "/api";

/** Nombre con el que se guarda el enlace en las notas de VerificASO. */
export const AUTO_LINK_TITLE = "Mercadillo · Elige tu mesa";
