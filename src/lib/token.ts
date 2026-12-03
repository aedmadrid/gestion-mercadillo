/**
 * Token de VerificASO en el navegador.
 *
 * Vive en `localStorage` y viaja como `Authorization: Bearer` en cada llamada
 * a la API. No hay cookies ni sesión en el servidor.
 */
export const TOKEN_KEY = "aedm_token";

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export function storedToken(): string {
  if (!hasWindow()) return "";
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writeToken(token: string): void {
  if (!hasWindow()) return;
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* almacenamiento bloqueado */
  }
}

export function clearToken(): void {
  if (!hasWindow()) return;
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* noop */
  }
}
