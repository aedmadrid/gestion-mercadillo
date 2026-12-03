/**
 * Inicializa la base SQLite a mano (normalmente no hace falta: la app aplica
 * el esquema al arrancar).
 *
 *   node scripts/init-db.mjs
 *   DATABASE_PATH=/data/mercadillo.db node scripts/init-db.mjs
 */
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const path = resolve(process.env.DATABASE_PATH || "./data/mercadillo.db");
mkdirSync(dirname(path), { recursive: true });

const db = new DatabaseSync(path);
db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
db.close();

console.log(`Base inicializada en ${path}`);
