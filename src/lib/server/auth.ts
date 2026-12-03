/**
 * Validación del Bearer de VerificASO.
 *
 * El token es un access token OAuth del IdP de VerificASO. Se valida contra
 * `GET /api/oauth/userinfo`, que es la misma fuente que usa ASO.app. Se cachea
 * en memoria unos minutos para no repetir la llamada en cada petición.
 */
import { VERIFICASO_URL } from "../config";

export interface Profile {
  sub: string;
  name: string;
  username: string;
  nua: string;
  picture: string;
}

interface UserInfo {
  sub?: string;
  nombre?: string | null;
  apellido?: string | null;
  username?: string | null;
  nua?: string | null;
  picture?: string | null;
}

interface CacheEntry {
  profile: Profile;
  expiresAt: number;
}

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, CacheEntry>();

export function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return "";
  return header.slice(7).trim();
}

function normalize(data: UserInfo): Profile | null {
  const sub = typeof data.sub === "string" ? data.sub.trim() : "";
  if (!sub) return null;
  const nombre = (data.nombre ?? "").trim();
  const apellido = (data.apellido ?? "").trim();
  const name = [nombre, apellido].filter(Boolean).join(" ") || "Sin nombre";
  const nua = (data.nua ?? "").trim();
  const username = (data.username ?? "").trim() || nua || sub;
  const picture =
    typeof data.picture === "string" && data.picture.trim()
      ? data.picture.trim()
      : `${VERIFICASO_URL}/api/avatar/${encodeURIComponent(sub)}?format=png`;
  return { sub, name, username, nua, picture };
}

export async function verifyToken(token: string): Promise<Profile | null> {
  if (!token) return null;
  const now = Date.now();
  const cached = cache.get(token);
  if (cached && cached.expiresAt > now) return cached.profile;

  let response: Response;
  try {
    response = await fetch(`${VERIFICASO_URL}/api/oauth/userinfo`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
  } catch {
    return null;
  }

  if (response.status === 401) {
    cache.delete(token);
    return null;
  }
  if (!response.ok) return null;

  let data: UserInfo;
  try {
    data = (await response.json()) as UserInfo;
  } catch {
    return null;
  }

  const profile = normalize(data);
  if (!profile) return null;
  cache.set(token, { profile, expiresAt: now + CACHE_MS });
  return profile;
}

export async function authFromRequest(
  request: Request,
): Promise<{ token: string; profile: Profile } | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const profile = await verifyToken(token);
  return profile ? { token, profile } : null;
}

export function unauthorized(): Response {
  return new Response(JSON.stringify({ ok: false, error: "no_autorizado" }), {
    status: 401,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
