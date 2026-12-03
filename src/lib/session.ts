import { ApiError } from "./api";
import { OAUTH_CLIENT_ID, OAUTH_SCOPES, VERIFICASO_URL } from "./config";
import { clearToken, storedToken, writeToken } from "./token";

/**
 * Sesión de la mini web app con VerificASO.
 *
 * - Navegador: OAuth público con PKCE S256; el `access_token` vive en
 *   `localStorage` y se manda como `Authorization: Bearer` a la API.
 * - Webview de ASO.app: la app abre `?app=1&app_token=…`; el token se consume
 *   en cliente y la URL queda limpia. Nunca se pide login dentro del webview.
 *
 * Este módulo es SOLO de cliente. El servidor no valida tokens ni guarda
 * sesiones: el backend valida el Bearer por petición contra VerificASO.
 */
const SS_VERIFIER = "aedm_oauth_verifier";
const SS_STATE = "aedm_oauth_state";
const SS_CLIENT = "aedm_oauth_client";
const SS_NEXT = "aedm_oauth_next";

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export { storedToken };

/** `logout()` local: borra el token y deja la web en anónimo. */
export function logout(): void {
  clearToken();
  if (hasWindow()) window.dispatchEvent(new CustomEvent("aedm:session"));
}

/** ¿Estamos dentro del webview de ASO.app o abiertos con `?app=1`? */
export function isAppEnvironment(): boolean {
  if (!hasWindow()) return false;
  try {
    const query = new URLSearchParams(window.location.search || "");
    if (query.get("app") === "1" || query.get("app_token")) return true;
    // El webview de ASO.app manda este UA incluso si el enlace no trae ?app=1.
    if (/ASO\.app 2/i.test(navigator.userAgent || "")) return true;
    return Boolean(
      (window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView,
    );
  } catch {
    return false;
  }
}

/**
 * Consume `?app_token=` al arrancar. Guarda el token en `localStorage`,
 * limpia la URL con `history.replaceState` (sin tocar el servidor) y devuelve
 * el token encontrado ("" si no había).
 */
export function consumeAppToken(): string {
  if (!hasWindow()) return "";
  try {
    const query = new URLSearchParams(window.location.search || "");
    const token = query.get("app_token") || "";
    if (!token) return "";

    writeToken(token);
    window.dispatchEvent(new CustomEvent("aedm:session"));
    query.delete("app_token");

    const search = query.toString();
    const clean =
      window.location.pathname +
      (search ? `?${search}` : "") +
      (window.location.hash || "");
    window.history.replaceState(null, "", clean);
    return token;
  } catch {
    return "";
  }
}

/* ── OAuth público (PKCE S256) ──────────────────────────────────────────── */

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

/** URL de vuelta del OAuth: `<origin>/auth/callback`. */
export function redirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

/**
 * Inicia el OAuth público de VerificASO con PKCE S256.
 *
 * @param clientId cliente registrado para esta app (sin `client_secret`).
 * @param next ruta interna a la que volver tras entrar.
 */
export async function startLogin(
  clientId: string = OAUTH_CLIENT_ID,
  next = "/",
): Promise<void> {
  if (!hasWindow()) return;

  const verifier = randomString(48);
  const state = randomString(24);

  try {
    sessionStorage.setItem(SS_VERIFIER, verifier);
    sessionStorage.setItem(SS_STATE, state);
    sessionStorage.setItem(SS_CLIENT, clientId);
    sessionStorage.setItem(SS_NEXT, next);
  } catch {
    window.alert("Tu navegador bloquea el almacenamiento de sesión.");
    return;
  }

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const challenge = base64Url(new Uint8Array(digest));

  const url =
    `${VERIFICASO_URL}/oauth/authorize?response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri())}` +
    `&scope=${encodeURIComponent(OAUTH_SCOPES)}` +
    `&state=${encodeURIComponent(state)}` +
    `&code_challenge=${encodeURIComponent(challenge)}` +
    `&code_challenge_method=S256`;

  window.location.assign(url);
}

/** Ruta interna guardada al iniciar el login (se consume una sola vez). */
export function takeLoginNext(): string {
  if (!hasWindow()) return "/";
  try {
    const next = sessionStorage.getItem(SS_NEXT) || "/";
    sessionStorage.removeItem(SS_NEXT);
    return next.startsWith("/") && !next.startsWith("//") ? next : "/";
  } catch {
    return "/";
  }
}

/**
 * Canjea el código si la URL trae `?code&state`. El intercambio se hace en el
 * navegador contra `POST {VERIFICASO}/api/oauth/token` (cliente público con
 * `code_verifier`, sin `client_secret`). Devuelve el token guardado, o "" si
 * no había código. Lanza `ApiError` legible si el canje falla.
 */
export async function completeOAuthIfPresent(): Promise<string> {
  if (!hasWindow()) return "";

  const query = new URLSearchParams(window.location.search || "");
  const code = query.get("code") || "";
  const state = query.get("state") || "";
  if (!code) return "";

  let verifier = "";
  let expectedState = "";
  let clientId = OAUTH_CLIENT_ID;
  try {
    verifier = sessionStorage.getItem(SS_VERIFIER) || "";
    expectedState = sessionStorage.getItem(SS_STATE) || "";
    clientId = sessionStorage.getItem(SS_CLIENT) || OAUTH_CLIENT_ID;
  } catch {
    throw new ApiError(
      "Tu navegador bloquea el almacenamiento de sesión. Actívalo e inténtalo de nuevo.",
      0,
      "sin_almacenamiento",
    );
  }

  if (!verifier || !state || state !== expectedState) {
    throw new ApiError(
      "La vuelta desde VerificASO no es válida o ha caducado. Vuelve a entrar.",
      400,
      "oauth_state",
    );
  }

  const body = new URLSearchParams();
  body.set("grant_type", "authorization_code");
  body.set("code", code);
  body.set("redirect_uri", redirectUri());
  body.set("client_id", clientId);
  body.set("code_verifier", verifier);

  let response: Response;
  try {
    response = await fetch(`${VERIFICASO_URL}/api/oauth/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    });
  } catch {
    throw new ApiError(
      "No se pudo contactar con VerificASO para completar la entrada.",
      0,
      "verificaso_no_disponible",
    );
  }

  if (!response.ok) {
    let message = "VerificASO no ha aceptado la entrada. Inténtalo de nuevo.";
    try {
      const payload = (await response.json()) as {
        error_description?: unknown;
        message?: unknown;
      };
      if (typeof payload.message === "string" && payload.message.trim()) {
        message = payload.message.trim();
      } else if (
        typeof payload.error_description === "string" &&
        payload.error_description.trim()
      ) {
        message = payload.error_description.trim();
      }
    } catch {
      /* respuesta sin JSON */
    }
    throw new ApiError(message, response.status, "oauth_token");
  }

  let token = "";
  try {
    const payload = (await response.json()) as { access_token?: unknown };
    if (typeof payload.access_token === "string") {
      token = payload.access_token.trim();
    }
  } catch {
    /* se trata abajo */
  }

  if (!token) {
    throw new ApiError(
      "VerificASO no ha devuelto un token válido. Inténtalo de nuevo.",
      502,
      "oauth_token_vacio",
    );
  }

  writeToken(token);
  window.dispatchEvent(new CustomEvent("aedm:session"));
  try {
    sessionStorage.removeItem(SS_VERIFIER);
    sessionStorage.removeItem(SS_STATE);
    sessionStorage.removeItem(SS_CLIENT);
  } catch {
    /* noop */
  }

  const clean = `${window.location.pathname}${window.location.hash || ""}`;
  window.history.replaceState(null, "", clean);
  return token;
}
