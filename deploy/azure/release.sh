#!/bin/sh
# Runs on the VM, called by deploy.sh: pull, back up, migrate, seed an empty database, start.
set -eu
cd "$(dirname "$0")"

# The pipeline and a person may both start a release
exec 9>.release.lock
flock -n 9 || { echo "Another release is running" >&2; exit 1; }

docker compose pull --quiet
docker compose up -d --wait db
sql() { docker compose exec -T db psql -U postgres -d ecommerce -Atc "$1"; }

# On its own line: inside the test a failed query would skip the backup instead of stopping here
has_data=$(sql "SELECT to_regclass('public.users') IS NOT NULL")
if [ "$has_data" = t ]; then
  docker compose run --rm -e BACKUP_ONCE=1 backup
fi
docker compose run --rm migrate

# The seed deletes everything first, so it only runs on a database without users. The marker stays
# behind when a seed is cut off, so the next release starts it over.
if [ -f .seeding ] || [ "$(sql 'SELECT count(*) FROM users')" = 0 ]; then
  touch .seeding
  docker compose run --rm seed
  rm .seeding
fi

docker compose up -d --wait --remove-orphans
docker image prune -af >/dev/null
docker compose ps
