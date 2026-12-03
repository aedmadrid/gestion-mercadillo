import { defineMiddleware } from "astro:middleware";

/**
 * Único estado de servidor: `?app=1`.
 *
 * No se leen cookies de sesión ni se validan tokens en servidor: el token de
 * VerificASO vive en `localStorage` y el backend valida el Bearer por
 * petición. `?app_token=` lo consume el script del layout en el cliente.
 */
export const onRequest = defineMiddleware((context, next) => {
  context.locals.isApp = context.url.searchParams.get("app") === "1";
  return next();
});
