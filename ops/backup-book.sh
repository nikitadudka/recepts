#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -ne 1 || "${1:-}" == -* || "${1:-}" != *.tar.age ]]; then
  printf '%s\n' 'Usage: bash ops/backup-book.sh /private/path/backup.tar.age' >&2
  exit 1
fi

: "${BOOK_ID:?Set BOOK_ID explicitly}"
: "${CODE_REVISION:?Set the deployed Git commit SHA in CODE_REVISION}"
: "${AGE_RECIPIENT:?Set the public age recipient in AGE_RECIPIENT}"
: "${PGHOST:?Set PGHOST}"
: "${PGDATABASE:?Set PGDATABASE}"
: "${PGUSER:?Set PGUSER}"

if ! [[ "$BOOK_ID" =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ &&
    "$CODE_REVISION" =~ ^[0-9a-f]{40}$ ]] || [[ -n "${PGHOSTADDR:-}" ]]; then
  printf '%s\n' 'Use a canonical BOOK_ID, a Git SHA, and a single PGHOST without PGHOSTADDR.' >&2
  exit 1
fi

if [[ "$PGUSER" != kroshka_backup && "$PGUSER" != kroshka_backup.* ]] ||
   [[ "$PGHOST" == *','* || "$PGHOST" == *'/'* ]] ||
   ! [[ "$PGDATABASE" =~ ^[a-zA-Z0-9_-]+$ && "${PGPORT:-5432}" =~ ^[0-9]+$ ]]; then
  printf '%s\n' 'Use the backup login for one TCP host.' >&2
  exit 1
fi

if [[ "${PGSSLMODE:-}" == verify-full ]]; then
  : "${PGSSLROOTCERT:?Set PGSSLROOTCERT to the provider CA certificate file}"
  : "${KROSHKA_BACKUP_SCRATCH_DIR:?Set KROSHKA_BACKUP_SCRATCH_DIR to a protected encrypted directory}"
  [[ -r "$PGSSLROOTCERT" ]]
elif [[ "${KROSHKA_BACKUP_TEST_LOOPBACK:-}" != 1 || "${PGSSLMODE:-}" != disable ||
        ( "$PGHOST" != 127.0.0.1 && "$PGHOST" != ::1 ) ]]; then
  printf '%s\n' 'verify-full TLS is required outside the explicit loopback fixture.' >&2
  exit 1
fi

# Prevent libpq service configuration or environment options from changing the target.
unset PGSERVICE PGSERVICEFILE PGOPTIONS
export PGCONNECT_TIMEOUT=5 PGCLIENTENCODING=UTF8 PGGSSENCMODE=disable
for executable in psql pg_dump pg_restore node tar age; do
  command -v "$executable" >/dev/null || { printf 'Required command missing: %s\n' "$executable" >&2; exit 1; }
done

script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
destination_directory="$(cd "$(dirname "$1")" && pwd)"
destination="$destination_directory/$(basename "$1")"
if [[ -e "$destination" || -L "$destination" ]]; then
  printf '%s\n' 'The encrypted output already exists.' >&2
  exit 1
fi
scratch_parent="${KROSHKA_BACKUP_SCRATCH_DIR:-${TMPDIR:-/tmp}}"
if [[ "$scratch_parent" != /* || ! -d "$scratch_parent" || ! -w "$scratch_parent" ]]; then
  printf '%s\n' 'The backup scratch directory must be an existing absolute writable path.' >&2
  exit 1
fi
work_directory="$(mktemp -d "$scratch_parent/kroshka-backup.XXXXXXXX")"
encrypted_file=''
cleanup() {
  if [[ -n "$encrypted_file" ]]; then rm -f -- "$encrypted_file"; fi
  rm -rf -- "$work_directory"
}
trap cleanup EXIT
encrypted_file="$(mktemp "$destination_directory/.kroshka-encrypted.XXXXXXXX")"

(
  cd "$work_directory"
  psql -XqAt --no-password --set=ON_ERROR_STOP=1 --set=book="$BOOK_ID" --set=code="$CODE_REVISION" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT current_user = 'kroshka_backup'
  AND (SELECT count(*) FROM kroshka.books)=1
  AND EXISTS (SELECT 1 FROM kroshka.books WHERE id=:'book'::uuid)
  AND NOT EXISTS (
    SELECT 1 FROM kroshka.recipes AS recipe
      JOIN kroshka.photos AS photo ON (photo.book_id,photo.id)=(recipe.book_id,recipe.photo_id)
    WHERE photo.state <> 'ready'
  )
  AND NOT EXISTS (
    SELECT 1 FROM kroshka.recipes
    WHERE ((content->>'image') IS DISTINCT FROM ('photo:' || photo_id::text)
           AND photo_id IS NOT NULL)
      OR (photo_id IS NULL AND content->>'image' LIKE 'photo:%')
  ) AS valid_target
\gset
\if :valid_target
\else
\echo 'Refused backup: expected a single selected book, backup role and consistent ready photo references.'
\quit
\endif
SELECT pg_export_snapshot() AS snapshot
\gset
\o manifest.json
SELECT json_build_object(
  'version', 1, 'bookId', id, 'revision', revision::text, 'codeRevision', :'code',
  'createdAt', transaction_timestamp(),
  'schemaVersions', (SELECT json_agg(version ORDER BY version) FROM kroshka.schema_migrations),
  'recipeCount', (SELECT count(*) FROM kroshka.recipes WHERE book_id=books.id),
  'photos', COALESCE((
    SELECT json_agg(json_build_object('id', id, 'objectKey', object_key, 'mime', mime,
      'byteSize', byte_size, 'sha256', sha256) ORDER BY id)
      FROM kroshka.photos WHERE book_id=books.id AND state='ready'
  ), '[]'::json)
) FROM kroshka.books AS books WHERE id=:'book'::uuid;
\o
\setenv KROSHKA_DUMP_SNAPSHOT :snapshot
\! pg_dump --no-password --format=custom --schema=kroshka --exclude-table-data=kroshka.sessions --exclude-table-data=kroshka.login_limits --snapshot="$KROSHKA_DUMP_SNAPSHOT" --file=database.dump && touch dump-complete
COMMIT;
SQL
  if [[ ! -s manifest.json || ! -s database.dump || ! -f dump-complete ]]; then
    printf '%s\n' 'A complete database snapshot was not produced.' >&2
    exit 1
  fi
  pg_restore --list database.dump >/dev/null
  node "$script_directory/backup-photos.js" "$work_directory"
  COPYFILE_DISABLE=1 tar -cf - manifest.json database.dump photos | age -r "$AGE_RECIPIENT" > "$encrypted_file"
)
test -s "$encrypted_file"
node -e 'require("node:fs").linkSync(process.argv[1], process.argv[2])' "$encrypted_file" "$destination"
printf '%s\n' 'Encrypted backup completed.'
