-- Keep original token hashes valid. The alternate hash is filled lazily for older links.
ALTER TABLE invitations ADD COLUMN copy_hash text CHECK (copy_hash ~ '^[0-9a-f]{64}$');
CREATE UNIQUE INDEX invitation_copy_hash ON invitations(copy_hash) WHERE copy_hash IS NOT NULL;
