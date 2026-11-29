CREATE TABLE kroshka.books (
    id uuid PRIMARY KEY,
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991)
);

CREATE TABLE kroshka.book_settings (
    book_id uuid NOT NULL REFERENCES kroshka.books(id) ON DELETE CASCADE,
    key text NOT NULL,
    value text NOT NULL,
    PRIMARY KEY (book_id, key)
);

CREATE TABLE kroshka.sessions (
    token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    book_id uuid NOT NULL REFERENCES kroshka.books(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_book_expiration ON kroshka.sessions (book_id, expires_at);

CREATE TABLE kroshka.photos (
    book_id uuid NOT NULL REFERENCES kroshka.books(id) ON DELETE CASCADE,
    id uuid NOT NULL,
    object_key text NOT NULL UNIQUE,
    mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    byte_size bigint NOT NULL CHECK (byte_size > 0),
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    state text NOT NULL CHECK (state IN ('staged', 'ready')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (book_id, id)
);

CREATE TABLE kroshka.recipes (
    book_id uuid NOT NULL REFERENCES kroshka.books(id) ON DELETE CASCADE,
    id text NOT NULL CHECK (id ~ '^[A-Za-z0-9_-]{1,100}$'),
    content json NOT NULL,
    shelf text NOT NULL CHECK (shelf IN ('main', 'trial')),
    catalog_id text CHECK (catalog_id ~ '^[A-Za-z0-9_-]{1,80}$'),
    sort_position bigint GENERATED ALWAYS AS IDENTITY,
    photo_id uuid,
    PRIMARY KEY (book_id, id),
    FOREIGN KEY (book_id, photo_id) REFERENCES kroshka.photos(book_id, id)
);
CREATE INDEX recipes_book_order ON kroshka.recipes (book_id, sort_position);
CREATE INDEX recipes_book_catalog ON kroshka.recipes (book_id, catalog_id) WHERE catalog_id IS NOT NULL;
CREATE INDEX recipes_book_photo ON kroshka.recipes (book_id, photo_id) WHERE photo_id IS NOT NULL;

REVOKE ALL ON SCHEMA kroshka FROM PUBLIC;
GRANT USAGE ON SCHEMA kroshka TO kroshka_app;
GRANT SELECT ON kroshka.schema_migrations, kroshka.books, kroshka.book_settings TO kroshka_app;
GRANT UPDATE (revision) ON kroshka.books TO kroshka_app;
GRANT SELECT, INSERT, DELETE ON kroshka.sessions TO kroshka_app;
GRANT SELECT, DELETE ON kroshka.recipes TO kroshka_app;
GRANT INSERT (book_id, id, content, shelf, catalog_id), UPDATE (content, shelf, catalog_id)
    ON kroshka.recipes TO kroshka_app;
GRANT USAGE ON SEQUENCE kroshka.recipes_sort_position_seq TO kroshka_app;
