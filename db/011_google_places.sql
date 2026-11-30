ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS external_id text UNIQUE,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;

UPDATE organizations SET verified = true WHERE external_id IS NULL;
