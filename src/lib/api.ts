import { API_BASE } from "./config";
import { clearToken, storedToken } from "./token";

/**
 * Cliente de la API de contenido (solo cliente).
 *
 * - Base `/api` en el mismo origen.
 * - `Authorization: Bearer <token>` cuando hay sesión.
 * - Errores HTTP → `ApiError` legible.
 * - Un 200 que no sea objeto JSON → `ApiError`; la UI nunca recibe `null`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status = 0, code: string | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface ErrorBody {
  error?: unknown;
  message?: unknown;
  code?: unknown;
}

function fallbackMessage(status: number): string {
  switch (status) {
    case 401:
      return "Tu sesión ha caducado. Vuelve a entrar con VerificASO.";
    case 403:
      return "No tienes permiso para hacer esto.";
    case 404:
      return "El recurso no existe.";
    case 429:
      return "Demasiadas solicitudes. Espera un momento.";
    default:
      return status >= 500
        ? "El servidor ha fallado. Inténtalo de nuevo más tarde."
        : "No se pudo completar la operación.";
  }
}

function joinApi(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}${clean}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");

  const token = storedToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(joinApi(path), { ...init, headers });
  } catch {
    throw new ApiError(
      "No se pudo conectar con la API. Revisa tu conexión.",
      0,
      "sin_conexion",
    );
  }

  const text = await response.text().catch(() => "");
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    // Un 401 significa que el Bearer ya no vale: se borra el token local y se
    // avisa a <SesionGate> para que vuelva a la tarjeta de entrada.
    if (response.status === 401) {
      clearToken();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("aedm:session"));
      }
    }

    const data = (body ?? {}) as ErrorBody;
    const message =
      (typeof data.message === "string" && data.message.trim()) ||
      (typeof data.error === "string" && data.error.trim()) ||
      fallbackMessage(response.status);
    throw new ApiError(
      message,
      response.status,
      typeof data.code === "string"
        ? data.code
        : typeof data.error === "string"
          ? data.error
          : null,
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(
      "La API no ha respondido con datos válidos. Inténtalo de nuevo.",
      response.status,
      "respuesta_invalida",
    );
  }

  return body as T;
}

export interface Me {
  id?: string | number;
  name?: string | null;
  username?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
}

/** GET /api/me: ejemplo de lectura privada con Bearer. */
export function getMe(): Promise<Me> {
  return request<Me>("/me");
}

/** POST /api/posts: ejemplo de escritura con Bearer. */
export function createPost(input: {
  title: string;
  body: string;
}): Promise<{ item?: unknown }> {
  return request<{ item?: unknown }>("/posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

/** Mensaje legible para cualquier error. */
export function messageForError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "No se pudo completar la operación. Inténtalo de nuevo.";
}
