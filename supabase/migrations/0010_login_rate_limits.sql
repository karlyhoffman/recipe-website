-- 0010_login_rate_limits.sql
-- Persists login rate-limit counters so they survive cold starts and are
-- shared across serverless instances (the prior in-memory Map was reset per
-- instance, making the login brute-force limit unreliable in production).
-- Writes go through service_role (lib/rate-limiter.ts), which bypasses RLS.

CREATE TABLE login_rate_limits (
  ip           text        PRIMARY KEY,
  count        integer     NOT NULL DEFAULT 1,
  window_start timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE login_rate_limits ENABLE ROW LEVEL SECURITY;
-- No policies: this table holds no public or authenticated data, so anon/
-- authenticated roles get zero access; only service_role (bypasses RLS) reads/writes it.
