-- Esquema de la app (SQLite). La app lo aplica sola al arrancar; este fichero
-- queda como referencia y para inicializar una base a mano con `npm run db:init`.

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
