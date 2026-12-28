#!/bin/sh
# Runs the coach migrations against a throwaway Postgres and tries to break it: every
# way someone might read a diary that is not shared with them. Needs the
# Postgres server binaries and never touches Supabase.
#   PGBIN=/usr/lib/postgresql/16/bin sh tools/db/coaches.test.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
bin=${PGBIN:-$(pg_config --bindir)}
tmp=$(mktemp -d)
trap '"$bin/pg_ctl" -D "$tmp/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
"$bin/initdb" -D "$tmp/db" -U postgres -A trust >/dev/null
"$bin/pg_ctl" -D "$tmp/db" -o "-k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
run() { "$bin/psql" -h "$tmp" -U postgres -v ON_ERROR_STOP=1 -q -f "$1"; }
run "$here/coaches.test.setup.sql"
run "$here/coaches.sql"
run "$here/coaches_accept.sql"
run "$here/coaches_settings.sql"
run "$here/coaches.test.sql"
echo "coaches: all checks passed"
