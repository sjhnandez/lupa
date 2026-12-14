-- The read-only role every data query runs as (plan 6.5, ADR 0004): SELECT on the five data
-- tables and nothing else. Queries start their transaction with SET LOCAL ROLE lupa_reader.
-- The role in the connection string owns everything and is granted lupa_reader, so it can switch.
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
