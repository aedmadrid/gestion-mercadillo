/**
 * VerificASO · auto-guardado de sitios de la AEDM.
 *
 * Incrustar en el <head> de cualquier web de la casa:
 *
 *   <script
 *     src="https://gestiona-mercadillo.aedm.org.es/verificaso-autolink.js"
 *     data-verificaso-titulo="Nombre del sitio"
 *     defer
 *   ></script>
 *
 * Al detectar una sesión de VerificASO (token de ASO.app, del OAuth de la
 * plantilla o de localStorage), guarda la página actual en las notas del
 * usuario. Solo se ejecuta en `aedm.org.es` y sus subdominios.
 *
 * Contrato del token:
 *   - `?app_token=<token>` en la URL (puente de ASO.app), o
 *   - `localStorage.aedm_token` / `verificaso_token` / `aso_verificaso_token`.
 * Las apps pueden emitir `aedm:session` tras un login para que se reintente.
 */
(function () {
  "use strict";

  var host = location.hostname.toLowerCase();
  var esAedm = host === "aedm.org.es" || /\.aedm\.org\.es$/.test(host);
  var esLocal = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  if (!esAedm && !esLocal) return;

  var script = document.currentScript;
  if (!script || !/verificaso-autolink\.js/.test(script.src || "")) {
    script = document.querySelector('script[src*="verificaso-autolink.js"]');
  }

  var apiBase = (
    (script && script.getAttribute("data-verificaso-api")) ||
    "https://gestiona-mercadillo.aedm.org.es"
  ).replace(/\/+$/, "");
  var titulo =
    (script && script.getAttribute("data-verificaso-titulo")) ||
    document.title ||
    "Web de la AEDM";
  var urlForzada = script && script.getAttribute("data-verificaso-url");
  var claves = ["aedm_token", "verificaso_token", "aso_verificaso_token"];

  function token() {
    try {
      var query = new URLSearchParams(location.search);
      var appToken = query.get("app_token");
      if (appToken) return appToken.trim();
    } catch (e) {
      /* URL no parseable */
    }
    for (var i = 0; i < claves.length; i++) {
      try {
        var valor = localStorage.getItem(claves[i]);
        if (valor) return valor.trim();
      } catch (e) {
        /* almacenamiento bloqueado */
      }
    }
    return window.__AEDM_TOKEN__ ? String(window.__AEDM_TOKEN__).trim() : "";
  }

  function urlCanonica() {
    if (urlForzada) return urlForzada;
    return location.origin + location.pathname;
  }

  async function add() {
    var bearer = token();
    if (!bearer) return;
    var url = urlCanonica();
    if (!/^https?:\/\//.test(url)) return;

    var clave =
      "verificaso-autolink:" +
      url +
      ":" +
      bearer.slice(-12);
    try {
      if (sessionStorage.getItem(clave) === "1") return;
    } catch (e) {
      /* sin sessionStorage: se intenta igualmente */
    }

    try {
      var res = await fetch(apiBase + "/api/autolink", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + bearer,
        },
        body: JSON.stringify({ titulo: titulo, url: url }),
      });
      if (res.ok) {
        try {
          sessionStorage.setItem(clave, "1");
        } catch (e) {
          /* noop */
        }
      }
    } catch (e) {
      /* silencioso: no debe romper la web anfitriona */
    }
  }

  function programar() {
    window.setTimeout(function () {
      void add();
    }, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", programar, { once: true });
  } else {
    programar();
  }
  ["aedm:session", "verificaso:login", "verificaso:token"].forEach(function (evento) {
    window.addEventListener(evento, programar);
  });
  window.addEventListener("storage", function (evento) {
    if (!evento.key || claves.indexOf(evento.key) >= 0) programar();
  });

  window.VerificASOAutolink = { add: add };
})();
