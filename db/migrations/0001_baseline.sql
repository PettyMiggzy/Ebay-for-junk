-- Baseline. Everything up to the first real launch is in db/schema.sql.
-- From the first real user on, put every change that schema.sql cannot do by itself here (renaming or dropping a column,
-- changing a column's type, backfilling data), as a new file 0002_what_it_does.sql, 0003_... and so on.
-- Each file runs once, inside a transaction, and must also be safe on a brand-new database (use IF EXISTS / IF NOT EXISTS).
-- Update db/schema.sql to the new shape in the same change.
select 1;
