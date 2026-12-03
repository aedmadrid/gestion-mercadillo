import type { APIRoute } from "astro";
import { corsHeaders } from "../../lib/server/cors";
import { bearerToken } from "../../lib/server/auth";
import { addVerificasoLink } from "../../lib/server/verificaso";
import { json } from "../../lib/server/json";

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function isAedmUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host === "aedm.org.es" || host.endsWith(".aedm.org.es");
  } catch {
    return false;
  }
}

export const OPTIONS: APIRoute = async ({ request }) =>
  new Response(null, {
    status: 204,
    headers: corsHeaders(request.headers.get("origin")),
  });

export const POST: APIRoute = async ({ request }) => {
  const headers = corsHeaders(request.headers.get("origin"));
  const token = bearerToken(request);
  if (!token) {
    return json({ ok: false, error: "no_autorizado" }, 401, headers);
  }

  let body: { titulo?: unknown; url?: unknown };
  try {
    body = (await request.json()) as { titulo?: unknown; url?: unknown };
  } catch {
    return json({ ok: false, error: "peticion_invalida" }, 400, headers);
  }

  const titulo = clean(body.titulo, 200) || "Web de la AEDM";
  const url = clean(body.url, 2000);
  if (!isAedmUrl(url)) {
    return json({ ok: false, error: "url_invalida" }, 400, headers);
  }

  const result = await addVerificasoLink(token, titulo, url);
  if (!result.ok) {
    const status = result.status === 401 ? 401 : 502;
    return json(
      { ok: false, error: status === 401 ? "no_autorizado" : "no_disponible" },
      status,
      headers,
    );
  }

  return json({ ok: true }, 200, headers);
};
