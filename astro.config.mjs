import { defineConfig } from "astro/config";
import node from "@astrojs/node";

// App autohospedada en Coolify: servidor Node standalone + SQLite local.
// No hay adapter de Cloudflare ni Workers: el despliegue es un contenedor.
export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  server: {
    host: "0.0.0.0",
    port: 4321,
  },
  security: {
    // El CSRF lo resuelve el propio OAuth (PKCE + state). Las APIs de la app
    // se autentican con Bearer y no usan cookies.
    checkOrigin: false,
  },
});
