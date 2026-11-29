CREATE TABLE kroshka.login_limits (
  book_id uuid PRIMARY KEY REFERENCES kroshka.books(id) ON DELETE CASCADE,
  attempt_count integer NOT NULL CHECK (attempt_count BETWEEN 1 AND 40),
  window_ends_at timestamptz NOT NULL
);

GRANT SELECT, INSERT ON kroshka.login_limits TO kroshka_app;
GRANT UPDATE (attempt_count, window_ends_at) ON kroshka.login_limits TO kroshka_app;
