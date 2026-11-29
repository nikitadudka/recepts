ALTER TABLE kroshka.photos DROP CONSTRAINT photos_state_check;
ALTER TABLE kroshka.photos ADD CONSTRAINT photos_state_check
    CHECK (state IN ('staged', 'ready', 'deleting', 'deleted'));

GRANT SELECT ON kroshka.photos TO kroshka_app;
GRANT INSERT (book_id, id, object_key, mime, byte_size, sha256, state), UPDATE (state)
    ON kroshka.photos TO kroshka_app;
GRANT UPDATE (photo_id) ON kroshka.recipes TO kroshka_app;
