#!/bin/sh
# Registers the demo database in pgAdmin from the same env vars the stack
# uses for Postgres, so changing the password in .env keeps both in sync.
set -eu

PG_HOST="${PG_HOST:-postgres}"
PG_USER="${POSTGRES_USER:-demo}"
PG_DB="${POSTGRES_DB:-redisdemo}"

umask 077
printf '%s:5432:*:%s:%s\n' "$PG_HOST" "$PG_USER" "${POSTGRES_PASSWORD:-}" > /tmp/pgpass

cat > /tmp/servers.json <<EOF
{
  "Servers": {
    "1": {
      "Name": "redisdemo (redis-use-cases)",
      "Group": "Demo",
      "Host": "$PG_HOST",
      "Port": 5432,
      "MaintenanceDB": "$PG_DB",
      "Username": "$PG_USER",
      "PassFile": "/tmp/pgpass",
      "SSLMode": "prefer"
    }
  }
}
EOF

export PGADMIN_SERVER_JSON_FILE=/tmp/servers.json
export PGADMIN_REPLACE_SERVERS_ON_STARTUP=True
exec /entrypoint.sh "$@"
