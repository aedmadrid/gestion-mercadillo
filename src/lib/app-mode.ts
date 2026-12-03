/**
 * Modo app (`?app=1`) y chrome común de las mini web apps.
 *
 * - Consume `?app_token=` (puente de ASO.app) y lo guarda en `localStorage`.
 * - Marca `body.in-app` para que el CSS oculte el chrome de web.
 * - Propaga `app=1` a los enlaces internos.
 * - Gestiona el aviso de almacenamiento local fuera de la app.
 *
 * Se importa desde el layout en un `<script>` de cliente. Nunca se ejecuta en
 * el servidor.
 */
import { consumeAppToken, isAppEnvironment } from "./session";

function marcarApp(): void {
  document.body.classList.toggle("in-app", isAppEnvironment());
}

function propagarApp(): void {
  if (!isAppEnvironment()) return;
  document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
    const raw = a.getAttribute("href");
    if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return;
    try {
      const url = new URL(raw, window.location.origin);
      if (!url.searchParams.has("app")) url.searchParams.set("app", "1");
      const next = url.pathname + url.search + url.hash;
      if (a.getAttribute("href") !== next) a.setAttribute("href", next);
    } catch {
      /* href no parseable: se deja como está */
    }
  });
}


function arrancar(): void {
  consumeAppToken();
  marcarApp();
  propagarApp();

  document.addEventListener("astro:page-load", () => {
    marcarApp();
    propagarApp();
  });
  window.addEventListener("popstate", () => {
    marcarApp();
    propagarApp();
  });

  const observador = new MutationObserver(() => propagarApp());
  observador.observe(document.body, { childList: true, subtree: true });
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", arrancar, { once: true });
  } else {
    arrancar();
  }
}

export {};
