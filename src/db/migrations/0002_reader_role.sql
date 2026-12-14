-- The read-only role every data query runs as (plan 6.5, ADR 0004): SELECT on the five data
-- tables (DATA_TABLES in schema.ts) and nothing else. Queries start their transaction with
-- SET LOCAL ROLE lupa_reader. The role in the connection string owns everything and is granted
-- lupa_reader, so it can switch.
--
-- Roles belong to the cluster, not the database, so the role may already exist (a second
-- database in the same cluster). Granting it needs ADMIN on it, which its creator holds: keep one
-- owner role per cluster.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lupa_reader') THEN
    CREATE ROLE lupa_reader NOLOGIN;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO lupa_reader;
--> statement-breakpoint
GRANT SELECT ON TABLE datasets, accounts, categories, merchants, transactions TO lupa_reader;
--> statement-breakpoint
GRANT lupa_reader TO CURRENT_USER;
--> statement-breakpoint
-- PUBLIC may create temporary tables by default, and lupa_reader would inherit that. The owner
-- keeps the privilege.
DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$$;
