# gestion-mercadillo

Mini web app de la AEDM para que cada persona elija dónde poner su mesa en el
mercadillo. La pantalla se llama **«Mesas del mercadillo»**. Se entra con **VerificASO** (OAuth público con PKCE) y, si se abre
desde **ASO.app**, la sesión viaja en `?app_token=`.

- **Web:** https://gestiona-mercadillo.aedm.org.es
- **Stack:** Astro 7 (SSR, adapter Node) + Leaflet + SQLite (`node:sqlite`).
- **Datos:** un fichero SQLite en un volumen de Coolify. No hay base externa.
- **Estilo:** el de la casa (aso-portal / ASO.app): botones verdes planos, sin
  bordes negros, sin minitítulos en mayúsculas y con la banda de la AEDM en la
  web. En `?app=1` no se muestra ni la banda ni el menú de perfil.
- **Móvil:** plano fijo a pantalla completa y **bottom sheet** de 3 estados
  (peek / half / full) para las opciones, como el editor de horarios. Al tocar
  una mesa, la hoja sube a `half`. En `?app=1` no hay título: todo el fondo es
  mapa.
- **Entrada:** sin sesión no hay pantalla intermedia: se redirige directamente
  al login de VerificASO. Si se abre desde ASO.app, el token viaja en
  `?app_token=` y no hay que entrar de nuevo.

## Qué hace

- Plano interactivo del mercadillo (Leaflet, `CRS.Simple`) con 15 mesas.
- Cada mesa tiene dos mitades, **A** y **B**, y cada mitad se puede reservar en
  **mañana** (hasta las 15:00) o **tarde** (desde las 15:00).
- Colores del plano:
  - verde: disponible todo el día;
  - azul: disponible hasta las 15:00 (la tarde está ocupada);
  - lila: disponible desde las 15:00 (la mañana está ocupada);
  - rojo: ocupada;
  - punto con anillo negro y ✓: tu mesa.
- Se pueden elegir **como máximo dos medias mesas** (dos lados A/B), con sus
  turnos de mañana y/o tarde. La reserva se guarda completa en una transacción;
  si otra persona se ha quedado con un turno entre medias, se avisa y se quitan
  solo los turnos que ya no están libres.
- «Solicitar perchero» es una casilla por persona.
- Listado público de «quién ya tiene mesa» con sus turnos.

## Desarrollo

```bash
bun install
cp .env.example .env
bun run dev          # http://localhost:4321
```

La base se crea sola en `./data/mercadillo.db`. Para crearla a mano:

```bash
npm run db:init
```

## Despliegue en Coolify

1. Crea un servicio desde el repositorio y usa el `Dockerfile` incluido.
2. Puerto: **4321**.
3. Volumen persistente: monta un volumen en **`/data`**.
4. Variables:
   - `PUBLIC_VERIFICASO_URL=https://verificaso.aedm.org.es`
   - `PUBLIC_SITE_URL=https://gestiona-mercadillo.aedm.org.es`
   - `PUBLIC_OAUTH_CLIENT_ID=gestion-mercadillo`
   - `PUBLIC_OAUTH_SCOPES=identity profile.name profile.username`
   - `DATABASE_PATH=/data/mercadillo.db`
   - `HOST=0.0.0.0`, `PORT=4321`
5. Dominio: `gestiona-mercadillo.aedm.org.es`.

El healthcheck usa `GET /api/health`.

## OAuth de VerificASO

Cliente público ya registrado en VerificASO (`oauth_clients`):

- `client_id`: `gestion-mercadillo`
- `token_endpoint_auth_method`: `none` (PKCE S256, sin secreto)
- Redirect URIs:
  - `https://gestiona-mercadillo.aedm.org.es/auth/callback`
  - `http://localhost:4321/auth/callback`
- Scopes: `identity profile.name profile.username`

El login del navegador usa `startLogin()` (`src/lib/session.ts`). La vuelta se
canjea en `/auth/callback` y el `access_token` se guarda en `localStorage`
(`aedm_token`). El servidor valida el Bearer contra
`GET https://verificaso.aedm.org.es/api/oauth/userinfo` (con caché de 5 min).

### Desde ASO.app

La app acepta `?app=1&app_token=<token>`. El layout consume el token y lo guarda
en `localStorage`; después se pide `/api/state` con Bearer. Para que ASO.app
pase el token a esta web, el dominio tiene que estar en la lista de sesión de
`aso-app` (`src/lib/sessionUrl.ts`), igual que VotaSO.

## Auto-guardado en notas de VerificASO

El fichero `public/verificaso-autolink.js` es un snippet reutilizable para
cualquier web de `aedm.org.es`. Al detectar una sesión de VerificASO, guarda la
página actual en las notas del usuario (idempotente por URL).

Incrustar en el `<head>`:

```html
<script
  src="https://gestiona-mercadillo.aedm.org.es/verificaso-autolink.js"
  data-verificaso-titulo="Nombre del sitio"
  defer
></script>
```

- Solo se ejecuta en `aedm.org.es` y `*.aedm.org.es` (y localhost en desarrollo).
- Lee el token de `?app_token=`, `localStorage.aedm_token` o
  `localStorage.verificaso_token`.
- Tras un login, las apps pueden emitir `window.dispatchEvent(new Event("aedm:session"))`
  para reintentar.
- Llama a `POST /api/autolink` de esta app, que reenvía a
  `POST https://verificaso.aedm.org.es/api/app/links` con el Bearer.

La propia app incluye el snippet en su página principal, así que se añade sola
a las notas al entrar.

## Estructura

```
src/
  client/mercado.ts       Plano Leaflet, selección y reserva (cliente).
  components/             Botones, campos, tarjetas, hoja, sesión…
  layouts/Layout.astro    Layout base (estilo aso-portal).
  lib/mercado.ts          Mesas, mitades, turnos y cálculo de disponibilidad.
  lib/session.ts          OAuth PKCE + puente de ASO.app.
  lib/server/auth.ts      Validación del Bearer contra userinfo.
  lib/server/db.ts        SQLite: usuarios y reservas.
  pages/api/state.ts      GET estado + reservas.
  pages/api/reserve.ts    POST guarda/libera la reserva.
  pages/api/autolink.ts   POST guarda un enlace en VerificASO.
  pages/index.astro       Selector de mesas.
  pages/entrar.astro      Login con VerificASO.
public/
  plano-mercado.svg       Plano base.
  styles/global.css       Sistema de diseño (copiado de aso-portal).
  styles/mercado.css      Estilos del mercadillo.
  verificaso-autolink.js  Snippet de auto-guardado.
db/schema.sql             Esquema SQLite de referencia.
```

## Cambiar el plano o las mesas

Las coordenadas están en `src/lib/mercado.ts` y son las del SVG
(`public/plano-mercado.svg`, 1118 × 691). Cada mitad tiene su rectángulo (o
polígono, para la mesa 6) y el punto de color. Si cambia el plano, actualiza
esos valores y el SVG.

## Detalles de UI

- **Banda superior** (solo fuera de `?app=1`): las dos imágenes de
  `biiunguere.aedm.org.es` (`public/banda/aso.jpg` y `aedm.jpg`), enlazadas a
  `https://aedm.org.es/`.
- **Menú de perfil** (solo fuera de `?app=1`): foto con `border-radius: 25%` y
  desplegable con «Ir a VerificASO», «Editar perfil» y «Cerrar sesión».
- **Aviso de cookies**: mismo texto y comportamiento que VerificASO.
- **Plano**: el SVG lleva las fuentes de la casa incrustadas en base64 para que
  las etiquetas se vean igual aunque el SVG se cargue como imagen en Leaflet.

## Chrome de ASO.app (tag en el `<head>`)

Para que ASO.app no muestre los botones de **compartir** y **añadir a
VerificASO** al abrir esta web en su visor (`EmptyDefaultView`), la página
incluye:

```html
<meta name="aso-app" content="no-share no-add" />
```

- `no-share`: oculta compartir.
- `no-add`: oculta añadir a VerificASO.
- `no-actions`: oculta los dos.
- El botón de **atrás** no se toca.

Cualquier web de la casa puede usar el mismo tag. Si no está, ASO.app mantiene
el comportamiento de siempre.

## Notas

- En un navegador móvil, si no hay sesión, la app intenta abrir **la misma web
  dentro de ASO.app** con `asoapp://web?url=<url>` (sin botón visible). ASO.app
  la carga en su visor con `app_token`. Si el sistema no abre la app, a los
  ~900 ms sigue con el login de VerificASO.
- Dentro del visor de ASO.app, si no llega token, no se lanza el OAuth (evita
  el bucle de redirecciones): se pide cerrar y volver a abrir el mercadillo
  desde ASO.app.
- No hay cookies de sesión ni datos privados en el HTML del servidor.
- El token nunca se guarda en el servidor; solo se usa para validar la petición
  y para guardar el enlace en VerificASO.
- Los botones no llevan borde negro: el estilo sale de aso-portal.
