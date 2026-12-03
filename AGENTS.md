# AGENTS.md — gestion-mercadillo

Selector de mesas del mercadillo de la ESD. App independiente (no vive dentro
de `aso-app`), desplegada en Coolify.

## Reglas

- **Astro 7 server + `@astrojs/node` standalone**. No hay Cloudflare Workers ni
  D1: todo va en el contenedor de Coolify.
- **SQLite** con `node:sqlite` en `DATABASE_PATH` (en Coolify,
  `/data/mercadillo.db`). La app aplica `db/schema.sql` al arrancar.
- **Estilo = aso-portal / ASO.app**: botones verdes planos, **nunca borde negro
  en botones**, esquinas rectas, `TitleFont` para títulos y `MainFont` para
  texto. El CSS base está en `public/styles/global.css` (copiado de
  aso-portal). Nada de minitítulos en mayúsculas ni cajas innecesarias.
- **Web vs ASO.app**: fuera de `?app=1` se muestra la banda de la AEDM
  (`public/banda/`) y el menú de perfil (foto con radio 25 %); dentro de
  `?app=1` no se muestra ninguno de los dos.
- **Sin sesión**: redirección directa al login de VerificASO (no hay pantalla
  intermedia). El menú de perfil permite cerrar sesión; al volver a `/` se
  redirige otra vez al login.
- **Máximo 2 medias mesas** por persona (dos `spotId`, con sus turnos). Se
  valida en cliente y en `POST /api/reserve`.
- **Móvil sin sesión**: se intenta abrir la misma web dentro de ASO.app con
  `asoapp://web?url=…`. Dentro del visor, si no llega token, no se lanza OAuth:
  se muestra un aviso para volver a abrirla desde ASO.app.
- **Móvil**: mapa fijo a pantalla completa y bottom sheet de 3 estados
  (peek/half/full) con las opciones. Al tocar una mesa, la hoja sube a `half`.
  En `?app=1` no se pinta el título: todo el fondo es mapa.
- **Sesión**: OAuth público de VerificASO con PKCE S256. Token en
  `localStorage` (`aedm_token`) y `Authorization: Bearer` en las APIs. Si se
  abre desde ASO.app, `?app_token=` se consume en cliente. No hay cookies de
  sesión ni datos privados en el HTML del servidor.
- **Auto-guardado en VerificASO**: `public/verificaso-autolink.js` es un snippet
  para el `<head>` de webs `aedm.org.es`. Llama a `POST /api/autolink`, que
  reenvía a `POST https://verificaso.aedm.org.es/api/app/links`.
- **Plano**: Leaflet con `CRS.Simple` sobre `public/plano-mercado.svg`. Las
  coordenadas de mesas/mitades/puntos viven en `src/lib/mercado.ts`.

## Comandos

```bash
bun install
bun run dev      # http://localhost:4321
bun run build
bun run start    # node dist/server/entry.mjs
npm run db:init  # crea la base a mano
```

## Estructura

- `src/pages/index.astro` — selector.
- `src/client/mercado.ts` — Leaflet, selección, reserva y polling.
- `src/pages/api/state.ts`, `reserve.ts`, `autolink.ts`, `health.ts`.
- `src/lib/server/auth.ts` — valida Bearer con `/api/oauth/userinfo`.
- `src/lib/server/db.ts` — SQLite.
- `src/lib/mercado.ts` — datos y disponibilidad.
- `public/styles/global.css` — sistema de diseño de aso-portal.
- `public/styles/mercado.css` — estilos propios.
