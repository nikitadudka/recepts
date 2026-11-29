#!/bin/sh
set -eu

compose_file="$(dirname "$0")/compose.yaml"
port="${KROSHKA_TEST_PG_PORT:-55432}"

docker_endpoint="$(docker context inspect --format '{{.Endpoints.docker.Host}}')"
case "$docker_endpoint:${DOCKER_HOST:-unix://}" in
  unix://*:unix://*) ;;
  *) printf '%s\n' 'The PostgreSQL fixture requires a local Docker socket.' >&2; exit 1 ;;
esac

compose() {
  docker compose --env-file /dev/null -p kroshka-kr-cloud-003 -f "$compose_file" "$@"
}

running_container="$(compose ps --status running -q postgres)"
if [ -n "$running_container" ]; then
  if [ "$(compose port postgres 5432)" != "127.0.0.1:$port" ]; then
    printf '%s\n' 'Stop the test PostgreSQL container before changing its port.' >&2
    exit 1
  fi
else
  node --input-type=module - "$port" <<'JS'
import { createServer } from 'node:net';

const port = Number(process.argv[2]);
if (!/^\d+$/.test(process.argv[2]) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('KROSHKA_TEST_PG_PORT must be an integer between 1 and 65535.');
  process.exit(1);
}

const server = createServer();
server.on('error', (error) => {
  console.error(`Cannot bind test PostgreSQL to 127.0.0.1:${port} (${error.code}).`);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => server.close());
JS
fi

compose up -d --wait postgres
