# Postgres with the schema + seed script baked in, so the stack has no bind mounts.
FROM postgres:18-alpine
COPY --chmod=755 init/ /docker-entrypoint-initdb.d/
