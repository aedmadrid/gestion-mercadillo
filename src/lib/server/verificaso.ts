/**
 * Guarda un enlace en las notas de VerificASO con el token del usuario.
 *
 * Se usa desde `/api/autolink` (snippet de cabecera) y desde la propia app.
 * La API de aso-portal valida el Bearer y hace el upsert por URL.
 */
import { VERIFICASO_URL } from "../config";

export interface AddLinkResult {
  ok: boolean;
  status: number;
}

export async function addVerificasoLink(
  token: string,
  titulo: string,
  url: string,
): Promise<AddLinkResult> {
  let response: Response;
  try {
    response = await fetch(`${VERIFICASO_URL}/api/app/links`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ titulo, url }),
    });
  } catch {
    return { ok: false, status: 0 };
  }
  return { ok: response.ok, status: response.status };
}
