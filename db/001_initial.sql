
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE,
  city text NOT NULL, latitude double precision NOT NULL, longitude double precision NOT NULL,
  contact text, aliases text[] NOT NULL DEFAULT '{}', active boolean NOT NULL DEFAULT true,
  plan text NOT NULL DEFAULT 'starter' CHECK (plan IN ('community','starter','pro','enterprise')),
  plan_expires timestamptz, sponsorship text, outreach_enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, name text NOT NULL,
  password text NOT NULL, role text NOT NULL CHECK (role IN ('attendant','donor','hospital','blood_bank','volunteer','org_admin','platform_admin')),
  org_id uuid REFERENCES organizations(id), active boolean NOT NULL DEFAULT true,
  contact_verified boolean NOT NULL DEFAULT false, deleted_at timestamptz,
  CHECK ((role IN ('hospital','blood_bank','volunteer','org_admin')) = (org_id IS NOT NULL))
);
CREATE TABLE sessions (
  digest text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE rate_buckets (
  key text NOT NULL, bucket bigint NOT NULL, hits int NOT NULL, expires_at timestamptz NOT NULL,
  PRIMARY KEY (key,bucket)
);
CREATE TABLE requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id), org_id uuid NOT NULL REFERENCES organizations(id),
  blood_group text NOT NULL CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  component text NOT NULL CHECK (component IN ('red_cells','platelets','plasma','whole_blood','cryoprecipitate')),
  units int NOT NULL CHECK (units BETWEEN 1 AND 20),
  fulfilled_units int NOT NULL DEFAULT 0,
  deadline timestamptz NOT NULL, timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK (timezone = 'Asia/Kolkata'),
  language text NOT NULL CHECK (language IN ('en-IN','hi-IN','ml-IN')),
  source text NOT NULL CHECK (source IN ('voice','typed','forwarded','upload','demo')),
  urgency text NOT NULL CHECK (urgency IN ('unspecified','urgent','scheduled')),
  status text NOT NULL DEFAULT 'awaiting_clinical' CHECK (status IN ('awaiting_clinical','verified','checking_availability','coordinating','partial','fulfilled','cancelled','expired','rejected')),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz, verified_by uuid REFERENCES users(id), requisition text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  version int NOT NULL DEFAULT 1,
  CHECK (fulfilled_units BETWEEN 0 AND units),
  CHECK ((status = 'fulfilled') = (fulfilled_units = units)),
  CHECK (status <> 'partial' OR fulfilled_units > 0),
  CHECK ((verified_at IS NULL) = (verified_by IS NULL)),
  CHECK ((verified_at IS NULL) = (requisition IS NULL)),
  CHECK (status NOT IN ('verified','checking_availability','coordinating','partial','fulfilled') OR verified_at IS NOT NULL)
);
CREATE INDEX requests_owner ON requests(owner_id, created_at DESC);
CREATE INDEX requests_org ON requests(org_id, created_at DESC);
CREATE INDEX requests_deadline ON requests(deadline) WHERE status NOT IN ('fulfilled','cancelled','expired','rejected');
CREATE TABLE request_duplicates (
  request_id uuid NOT NULL REFERENCES requests(id), possible_match uuid NOT NULL REFERENCES requests(id),
  PRIMARY KEY (request_id, possible_match), CHECK (request_id <> possible_match)
);
CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, request_id uuid REFERENCES requests(id),
  org_id uuid REFERENCES organizations(id), actor_id uuid REFERENCES users(id),
  action text NOT NULL, detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_request ON audit_events(request_id, id DESC);
CREATE INDEX audit_org ON audit_events(org_id, id DESC);
CREATE TABLE idempotency (
  actor_id uuid NOT NULL REFERENCES users(id), key uuid NOT NULL, fingerprint text NOT NULL,
  result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor_id,key)
);
CREATE TABLE share_links (
  digest text PRIMARY KEY, request_id uuid NOT NULL REFERENCES requests(id),
  expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE INDEX share_request ON share_links(request_id);
CREATE TABLE fulfillments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES requests(id),
  actor_id uuid NOT NULL REFERENCES users(id), units int NOT NULL CHECK (units > 0),
  reference text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(request_id,reference)
);
CREATE TABLE donors (
  user_id uuid PRIMARY KEY REFERENCES users(id), blood_group text NOT NULL CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  components text[] NOT NULL CHECK (cardinality(components) BETWEEN 1 AND 5 AND components <@ ARRAY['red_cells','platelets','plasma','whole_blood','cryoprecipitate']),
  city text NOT NULL, radius int NOT NULL CHECK (radius BETWEEN 1 AND 100),
  consent boolean NOT NULL, available boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES requests(id),
  donor_id uuid NOT NULL REFERENCES donors(user_id), state text NOT NULL DEFAULT 'invited'
  CHECK (state IN ('invited','interested','accepted','declined','withdrawn','scheduled','attended','donation_confirmed','closed')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(request_id,donor_id)
);
CREATE INDEX invitations_donor ON invitations(donor_id,created_at DESC);
CREATE TABLE outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invitation_id uuid NOT NULL UNIQUE REFERENCES invitations(id),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','simulated','failed','closed')),
  attempts int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz
);
CREATE INDEX outbox_schedule ON outbox(next_at) WHERE state = 'pending';
CREATE TABLE stock (
  org_id uuid NOT NULL REFERENCES organizations(id),
  blood_group text NOT NULL CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  component text NOT NULL CHECK (component IN ('red_cells','platelets','plasma','whole_blood','cryoprecipitate')),
  units int NOT NULL CHECK (units BETWEEN 0 AND 999), observed_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES users(id),
  PRIMARY KEY (org_id,blood_group,component)
);
