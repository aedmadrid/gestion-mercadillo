/**
 * Persistencia de la app: SQLite en un fichero local.
 *
 * En Coolify se monta un volumen en `/data` y se define
 * `DATABASE_PATH=/data/mercadillo.db`. En desarrollo, `./data/mercadillo.db`.
 *
 * El esquema se aplica al arrancar (idempotente). No hay servidor de base de
 * datos aparte: toda la app vive en el mismo contenedor.
 */
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Booking, Period } from "../mercado";

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  nua TEXT NOT NULL DEFAULT '',
  picture TEXT NOT NULL DEFAULT '',
  perchero INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  spot_id TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('manana','tarde')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (spot_id, period)
);

CREATE INDEX IF NOT EXISTS bookings_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS bookings_spot ON bookings(spot_id);
`;

interface DbGlobal {
  __gestionMercadilloDb?: DatabaseSync;
}

function databasePath(): string {
  return resolve(process.env.DATABASE_PATH || "./data/mercadillo.db");
}

function openDatabase(): DatabaseSync {
  const path = databasePath();
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  return db;
}

function database(): DatabaseSync {
  const global = globalThis as unknown as DbGlobal;
  if (!global.__gestionMercadilloDb) {
    global.__gestionMercadilloDb = openDatabase();
  }
  return global.__gestionMercadilloDb;
}

export interface UserRow {
  user_id: string;
  name: string;
  username: string;
  nua: string;
  picture: string;
  perchero: number;
}

export interface BookingRow {
  user_id: string;
  spot_id: string;
  period: Period;
  name: string;
  username: string;
  nua: string;
  picture: string;
  perchero: number;
  created_at: string;
}

export interface PublicUser {
  userId: string;
  name: string;
  username: string;
  nua: string;
  picture: string;
  perchero: boolean;
}

export interface Slot {
  spotId: string;
  period: Period;
}

export function rememberUser(profile: {
  sub: string;
  name: string;
  username: string;
  nua: string;
  picture: string;
}): void {
  database()
    .prepare(
      `INSERT INTO users (user_id, name, username, nua, picture)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         name = excluded.name,
         username = excluded.username,
         nua = excluded.nua,
         picture = excluded.picture,
         updated_at = datetime('now')`,
    )
    .run(
      profile.sub,
      profile.name,
      profile.username,
      profile.nua,
      profile.picture,
    );
}

export function percheroOf(userId: string): boolean {
  const row = database()
    .prepare("SELECT perchero FROM users WHERE user_id = ?")
    .get(userId) as { perchero?: number } | undefined;
  return Boolean(row?.perchero);
}

export function listBookings(): Booking[] {
  const rows = database()
    .prepare(
      `SELECT b.user_id, b.spot_id, b.period, b.created_at,
              u.name, u.username, u.nua, u.picture, u.perchero
       FROM bookings b
       JOIN users u ON u.user_id = b.user_id
       ORDER BY b.created_at, b.spot_id, b.period`,
    )
    .all() as unknown as BookingRow[];

  return rows.map((row) => ({
    spotId: row.spot_id,
    period: row.period,
    userId: row.user_id,
    name: row.name,
    username: row.username,
    picture: row.picture,
    perchero: Boolean(row.perchero),
    createdAt: row.created_at,
  }));
}

export function listUsers(): PublicUser[] {
  const rows = database()
    .prepare(
      `SELECT user_id, name, username, nua, picture, perchero
       FROM users
       ORDER BY name COLLATE NOCASE, username COLLATE NOCASE`,
    )
    .all() as unknown as UserRow[];

  return rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    username: row.username,
    nua: row.nua,
    picture: row.picture,
    perchero: Boolean(row.perchero),
  }));
}

/**
 * Guarda la reserva completa del usuario en una transacción.
 *
 * Devuelve `"ok"` o `"ocupado"` si otra persona se ha quedado con alguno de
 * los turnos entre la lectura y la escritura. El `BEGIN IMMEDIATE` evita que
 * dos reservas simultáneas se pisen.
 */
export function saveReservation(input: {
  userId: string;
  slots: Slot[];
  perchero: boolean;
}): "ok" | "ocupado" {
  const db = database();
  const exists = db.prepare(
    "SELECT 1 FROM bookings WHERE spot_id = ? AND period = ? AND user_id <> ? LIMIT 1",
  );

  db.exec("BEGIN IMMEDIATE");
  try {
    for (const slot of input.slots) {
      if (exists.get(slot.spotId, slot.period, input.userId)) {
        db.exec("ROLLBACK");
        return "ocupado";
      }
    }

    db.prepare("DELETE FROM bookings WHERE user_id = ?").run(input.userId);
    const insert = db.prepare(
      "INSERT INTO bookings (user_id, spot_id, period) VALUES (?, ?, ?)",
    );
    for (const slot of input.slots) {
      insert.run(input.userId, slot.spotId, slot.period);
    }
    db.prepare(
      "UPDATE users SET perchero = ?, updated_at = datetime('now') WHERE user_id = ?",
    ).run(input.perchero ? 1 : 0, input.userId);
    db.exec("COMMIT");
    return "ok";
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ya estaba en rollback */
    }
    if (
      error instanceof Error &&
      /UNIQUE constraint failed/i.test(error.message)
    ) {
      return "ocupado";
    }
    throw error;
  }
}
