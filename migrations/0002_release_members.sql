-- RIPCLOUD · lanzamientos compartidos con otros usuarios registrados.
-- El miembro ve y escucha el lanzamiento como si fuera suyo, pero no puede cambiarlo.
-- Lo compartido no cuenta en su cuota: los archivos siguen siendo del dueño.

CREATE TABLE release_members (
  release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_by   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (release_id, user_id)
);
CREATE INDEX release_members_user ON release_members(user_id);
