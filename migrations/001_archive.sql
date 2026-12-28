CREATE TABLE invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL CHECK(length(label) between 2 and 120),
 token_hash text NOT NULL UNIQUE, password_hash text NOT NULL, issued timestamptz NOT NULL DEFAULT now(),
 expires timestamptz, revoked timestamptz, CHECK(expires IS NULL OR expires>issued)
);
CREATE TABLE members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
 role text NOT NULL CHECK(role IN ('admin','guest')), neon_id text UNIQUE, invite uuid UNIQUE REFERENCES invitations(id),
 CHECK ((role='admin' AND neon_id IS NOT NULL AND invite IS NULL) OR (role='guest' AND neon_id IS NULL AND invite IS NOT NULL))
);
CREATE TABLE sessions (
 digest text PRIMARY KEY, member uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 expires timestamptz NOT NULL, last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX session_member ON sessions(member);
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE visits(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 invite uuid REFERENCES invitations(id), member uuid REFERENCES members(id),
 moment timestamptz NOT NULL DEFAULT now(), action text NOT NULL CHECK(action IN ('open','login','visit','comment')),
 CHECK(invite IS NOT NULL OR member IS NOT NULL)
);
CREATE INDEX visit_member ON visits(member,moment DESC);
CREATE INDEX visit_invite ON visits(invite,action,moment DESC);
CREATE TABLE limits (key text PRIMARY KEY, hits integer NOT NULL, until_at timestamptz NOT NULL);
CREATE INDEX limit_expiry ON limits(until_at);
CREATE TABLE people (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(name) BETWEEN 1 AND 140),
 born int CHECK(born BETWEEN 1 AND 2200), died int CHECK(died BETWEEN 1 AND 2200),
 bio text NOT NULL DEFAULT '' CHECK(length(bio)<=5000), portrait uuid, CHECK(died>=born)
);
CREATE TABLE ties (
 a uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
 b uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('parent','partner')), PRIMARY KEY(a,b,kind),
 CHECK(a<>b), CHECK(kind='parent' OR a<b)
);
CREATE INDEX tie_child ON ties(b);
CREATE TABLE photos(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 story text NOT NULL DEFAULT '' CHECK(length(story)<=5000), place text NOT NULL DEFAULT '' CHECK(length(place)<=140),
 year int CHECK(year BETWEEN 1 AND 2200), taken date, tags text[] NOT NULL DEFAULT '{}' CHECK(cardinality(tags)<=20),
 created timestamptz NOT NULL DEFAULT now(), object_key uuid UNIQUE NOT NULL, storage text NOT NULL CHECK(storage IN ('pg','s3')),
 width integer NOT NULL CHECK(width>0), height integer NOT NULL CHECK(height>0),
 CHECK(taken IS NULL OR (year IS NOT NULL AND extract(year FROM taken)=year))
);
ALTER TABLE people ADD CONSTRAINT people_portrait FOREIGN KEY(portrait) REFERENCES photos ON DELETE SET NULL;
CREATE INDEX photos_year ON photos(year);
CREATE INDEX photos_recent ON photos(created DESC,id);
CREATE INDEX photos_tags ON photos USING gin(tags);
CREATE TABLE objects(
 object_key uuid PRIMARY KEY REFERENCES photos(object_key) ON DELETE CASCADE,
 preview bytea NOT NULL, original bytea
);
CREATE TABLE photo_people (
 photo_id uuid REFERENCES photos(id) ON DELETE CASCADE, person_id uuid REFERENCES people(id) ON DELETE CASCADE,
 PRIMARY KEY(photo_id,person_id)
);
CREATE INDEX by_person ON photo_people(person_id,photo_id);
CREATE TABLE comments (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, photo_id uuid NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
 author uuid NOT NULL REFERENCES members(id), body text NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 1200),
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX photo_thread ON comments(photo_id,id DESC);
CREATE INDEX author_activity ON comments(author,id DESC);
REVOKE ALL ON ALL TABLES IN SCHEMA drevo FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA drevo FROM PUBLIC;
