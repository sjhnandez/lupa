-- Trigram search over merchants.search_text (plan 6.3). pg_trgm is a trusted extension, so the
-- database owner can create it on Neon without superuser rights.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
