-- One password for all family invites. Do not copy any legacy per-link hash.
CREATE TABLE family_access (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 password_hash text NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE invitations ALTER COLUMN password_hash DROP NOT NULL;
REVOKE ALL ON family_access FROM PUBLIC;
