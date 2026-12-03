import type { APIRoute } from "astro";
import { json } from "../../lib/server/json";

export const GET: APIRoute = async () =>
  json({ ok: true, app: "gestion-mercadillo", time: new Date().toISOString() });
