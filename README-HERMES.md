# Para Hermes · despliegue de `gestion-mercadillo` en Coolify

Repo: **`gestion-mercadillo`** (nuevo, no vive dentro de `aso-app`).
Web pública: **`https://gestiona-mercadillo.aedm.org.es`**.

La app es un contenedor Node que sirve Astro SSR y guarda **todo** en un
**SQLite** dentro de un volumen. No necesita Supabase, Postgres, Worker ni D1.

## 1. Qué hay que crear en Coolify

1. Un **servicio nuevo** desde el repositorio `gestion-mercadillo`.
2. Build pack: **Dockerfile** (o Docker Compose con `compose.yaml`).
3. Puerto del contenedor: **4321**.
4. **Volumen persistente** montado en **`/data`** (obligatorio).
5. Dominio: `gestiona-mercadillo.aedm.org.es` (HTTPS).
6. Healthcheck: `GET /api/health` (ya viene en el Dockerfile).

> Si el volumen no se monta en `/data`, las reservas se pierden en cada
> redeploy. No uses el sistema de ficheros efímero del contenedor.

## 2. Variables de entorno

En el servicio de Coolify (runtime):

```env
HOST=0.0.0.0
PORT=4321
DATABASE_PATH=/data/mercadillo.db
```

Opcionales (build args; si no se ponen, los valores por defecto ya son los de
producción):

```env
PUBLIC_VERIFICASO_URL=https://verificaso.aedm.org.es
PUBLIC_SITE_URL=https://gestiona-mercadillo.aedm.org.es
PUBLIC_OAUTH_CLIENT_ID=gestion-mercadillo
PUBLIC_OAUTH_SCOPES=identity profile.name profile.username
```

No hay secretos: el cliente OAuth es público (PKCE S256, sin
`client_secret`).

## 3. OAuth de VerificASO

Ya está registrado el cliente `gestion-mercadillo` en
`verificaso.aedm.org.es` (`oauth_clients`) con:

- `token_endpoint_auth_method = none`
- Redirect URIs:
  - `https://gestiona-mercadillo.aedm.org.es/auth/callback`
  - `http://localhost:4321/auth/callback`
- Scopes: `identity profile.name profile.username`

Si cambia el dominio, hay que añadir el nuevo `redirect_uri` en
`/admin/apps` de VerificASO (o en la tabla `oauth_clients`) y actualizar
`PUBLIC_SITE_URL` en el build.

## 4. Qué hace la app

- Sin `?app=1`: banda superior de la AEDM, menú de perfil (foto con radio 25 %:
  Ir a VerificASO, Editar perfil, Cerrar sesión) y aviso de cookies.
- Sin sesión: **redirige directamente al login de VerificASO** (no hay pantalla
  intermedia).
- Con `?app=1&app_token=<token>` (ASO.app): consume el token y entra sin login.
- Selector de mesas con Leaflet: cada mesa tiene dos mitades A/B y dos turnos
  (mañana hasta las 15:00, tarde desde las 15:00).
- **Máximo dos medias mesas** por persona; se valida en cliente y servidor.
- Al seleccionar una media mesa, se pinta **en verde** en el plano.
- Reserva transaccional en SQLite; si otro usuario coge un turno entre medias,
  se avisa y se quitan solo los conflictos.
- Listado «Quién ya tiene mesa» y perchero opcional.

## 5. Auto-guardado en notas de VerificASO

El fichero `public/verificaso-autolink.js` es un snippet para el `<head>` de
cualquier web de `aedm.org.es`. En esta app ya está incluido. Para otras webs:

```html
<script
  src="https://gestiona-mercadillo.aedm.org.es/verificaso-autolink.js"
  data-verificaso-titulo="Nombre del sitio"
  defer
></script>
```

Solo se ejecuta en `aedm.org.es` y `*.aedm.org.es`. Llama a
`POST /api/autolink`, que reenvía a `POST https://verificaso.aedm.org.es/api/app/links`
con el Bearer. El endpoint tiene CORS restringido a orígenes de la casa.

## 6. ASO.app

En `aso-app` ya se añadió `gestiona-mercadillo.aedm.org.es` a
`src/lib/sessionUrl.ts` (y a `openLink.ts`): al abrir la web desde ASO.app se
le pasa `?app=1&app_token=<token>`. Solo hay que desplegar esa versión de
ASO.app (OTA/build) para que la sesión viaje. Si Hermes no toca `aso-app`,
la app sigue funcionando: en web redirige al login de VerificASO.

## 7. Comprobaciones después del deploy

```bash
curl -sS https://gestiona-mercadillo.aedm.org.es/api/health
# {"ok":true,"app":"gestion-mercadillo",...}

curl -sS -o /dev/null -w '%{http_code}\n' https://gestiona-mercadillo.aedm.org.es/
# 200

curl -sS -i -X OPTIONS \
  -H 'Origin: https://aedm.org.es' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,content-type' \
  https://gestiona-mercadillo.aedm.org.es/api/autolink
# 204 + access-control-allow-origin: https://aedm.org.es
```

Prueba funcional:

1. Abrir la web sin sesión → debe ir directo al login de VerificASO.
2. Volver tras el login → selector visible.
3. Abrir `https://gestiona-mercadillo.aedm.org.es/?app=1&app_token=<token>`
   (token OAuth de ASO.app) → entra sin login.
4. Seleccionar dos medias mesas y reservar; recargar y comprobar que siguen.
5. Intentar una tercera media mesa → debe bloquearse.

## 8. Copias de seguridad

La base es un solo fichero:

```bash
# dentro del contenedor o desde el host con el volumen montado
cp /data/mercadillo.db /data/backup-mercadillo-$(date +%F).db
```

SQLite crea también `mercadillo.db-wal` y `mercadillo.db-shm`; para una copia en
caliente, usa `sqlite3 /data/mercadillo.db ".backup '/data/backup.db'"` o para
el contenedor y copia los tres ficheros.

## 9. Desarrollo local

```bash
bun install
cp .env.example .env
bun run dev          # http://localhost:4321
```

La base se crea sola en `./data/mercadillo.db`. Para probar el contenedor:

```bash
docker compose up --build
# http://localhost:4321
```

## 10. Deep link a la misma web dentro de ASO.app

En móvil, si se abre la web en un navegador y no hay sesión, la app intenta:

```text
asoapp://web?url=https%3A%2F%2Fgestiona-mercadillo.aedm.org.es%2F
```

ASO.app tiene una ruta `/web` que redirige a su visor interno
(`EmptyDefaultView`) con `sessionUrl`, así que la web se abre dentro de la app
con `?app=1&app_token=…`. Si no hay app instalada, se sigue con el login web.

## 11. Tag para el chrome de ASO.app

En el `<head>` de la web:

```html
<meta name="aso-app" content="no-share no-add" />
```

ASO.app lo lee dentro del webview y oculta compartir y/o añadir a VerificASO.
`no-actions` oculta los dos. El botón de atrás sigue igual. Esta app ya lo
lleva.

## 12. Auto-deploy con webhook de GitHub

El repo es **público** (`aedmadrid/gestion-mercadillo`): la org tiene las deploy
keys desactivadas y Coolify solo clona repos privados con deploy key o GitHub
App. Si algún día se quiere privado, hay que activar deploy keys en la org
(Settings → Repository policies) y cambiar el servicio a *deploy key*.

- Webhook de GitHub → `https://coolify.aedm.org.es/webhooks/source/github/events/manual`
  (evento `push`, `application/json`). El secreto vive en el webhook de GitHub y
  en el *manual webhook secret* del servicio de Coolify; **no** va en el repo.
- Cada `git push` a `main` despliega solo (el deployment aparece con
  `is_webhook: true`).
- El contenedor se sirve a través del proxy de Coolify: el túnel `COOLIFY`
  enruta `gestiona-mercadillo.aedm.org.es` → `http://coolify-proxy:80`, y el
  fqdn del servicio está en **http** a propósito (con https, Traefik redirige a
  https y se entra en bucle detrás de Cloudflare). El TLS lo pone Cloudflare.
- Healthcheck del servicio: `GET http://127.0.0.1:4321/api/health`. Tiene que
  ser `127.0.0.1`, no `localhost`: Astro escucha solo IPv4 y `localhost`
  resuelve a `::1` dentro del contenedor (el healthcheck falla y Coolify hace
  rollback).

## 13. Notas

- Node 22 es obligatorio (`node:sqlite`).
- El Dockerfile compila con Bun y ejecuta con Node (`dist/server/entry.mjs`).
- `PUBLIC_*` se fijan en **build time**; si cambias dominio o client_id, hay
  que reconstruir la imagen (no basta con cambiar la variable en runtime).
- No hay cookies de sesión ni datos privados en el HTML del servidor.
- El token nunca se guarda en el servidor; solo se usa para validar la petición
  y para guardar el enlace en VerificASO.
