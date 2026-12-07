-- RIPCLOUD · fuera las playlists: la app se queda con biblioteca y lanzamientos.
-- Los enlaces públicos de playlists dejan de existir con ellas.

DELETE FROM shares WHERE kind = 'playlist';
DROP TABLE playlist_items;
DROP TABLE playlists;
