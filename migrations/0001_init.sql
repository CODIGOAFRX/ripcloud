-- RIPCLOUD · esquema inicial

CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  username    TEXT NOT NULL UNIQUE,
  pass_hash   TEXT NOT NULL,
  pass_salt   TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'demo')),
  quota_bytes INTEGER DEFAULT 104857600,           -- NULL = sin límite
  used_bytes  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE songs (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  artist            TEXT NOT NULL DEFAULT '',
  active_version_id TEXT,
  cover_key         TEXT,                          -- portada propia (singles); NULL = sin portada
  cover_bytes       INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL
);
CREATE INDEX songs_user ON songs(user_id, created_at);

CREATE TABLE versions (
  id         TEXT PRIMARY KEY,
  song_id    TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  r2_key     TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  mime       TEXT NOT NULL,
  duration_s REAL,
  peaks      TEXT,                                  -- JSON: ~200 valores entre 0 y 1
  created_at INTEGER NOT NULL
);
CREATE INDEX versions_song ON versions(song_id, created_at);

CREATE TABLE playlists (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX playlists_user ON playlists(user_id, created_at);

CREATE TABLE playlist_items (
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  song_id     TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, song_id)
);

-- Lanzamientos: 'album' (una portada para todo) o 'singles' (cada canción con la suya).
CREATE TABLE releases (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('album', 'singles')),
  cover_key    TEXT,
  cover_bytes  INTEGER NOT NULL DEFAULT 0,
  release_date TEXT,                                -- AAAA-MM-DD, opcional
  created_at   INTEGER NOT NULL
);
CREATE INDEX releases_user ON releases(user_id, created_at);

-- Una canción pertenece como mucho a un lanzamiento.
CREATE TABLE release_items (
  release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  song_id    TEXT NOT NULL UNIQUE REFERENCES songs(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  PRIMARY KEY (release_id, song_id)
);

CREATE TABLE shares (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('song', 'playlist', 'release')),
  target_id  TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX shares_target ON shares(kind, target_id);

CREATE TABLE uploads (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  r2_upload_id TEXT NOT NULL,
  r2_key       TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL,
  filename     TEXT NOT NULL,
  mime         TEXT NOT NULL,
  song_id      TEXT,
  created_at   INTEGER NOT NULL
);
CREATE INDEX uploads_user ON uploads(user_id);

-- Límite de intentos de acceso y registro por IP (ventanas de un minuto).
CREATE TABLE rate_limits (
  ip     TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip, bucket)
);
