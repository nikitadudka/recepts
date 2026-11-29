-- Bootstrap only the disposable Compose database. Application grants are set by migrations.
BEGIN;

CREATE ROLE kroshka_migrator LOGIN PASSWORD 'kroshka-test-migrator'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE kroshka_app LOGIN PASSWORD 'kroshka-test-app'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

REVOKE ALL ON DATABASE kroshka_test FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE kroshka_test TO kroshka_migrator;
GRANT CONNECT ON DATABASE kroshka_test TO kroshka_app;

COMMIT;
