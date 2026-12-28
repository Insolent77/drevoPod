-- Only the operator can issue a setup link. A claimed row cannot be reset by the app.
CREATE TABLE admin_access (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  setup_digest text CHECK (setup_digest ~ '^[0-9a-f]{64}$'),
  expires timestamptz NOT NULL,
  neon_id text UNIQUE REFERENCES members(neon_id),
  claimed_at timestamptz,
  CHECK ((setup_digest IS NOT NULL AND neon_id IS NULL AND claimed_at IS NULL)
      OR (setup_digest IS NULL AND neon_id IS NOT NULL AND claimed_at IS NOT NULL))
);
REVOKE ALL ON admin_access FROM PUBLIC;
ALTER TABLE admin_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_owner ON admin_access FOR SELECT USING (true);
CREATE POLICY claim_owner ON admin_access FOR UPDATE
  USING (neon_id IS NULL AND expires > now())
  WITH CHECK (neon_id IS NOT NULL AND setup_digest IS NULL);
