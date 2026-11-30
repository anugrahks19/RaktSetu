CREATE TABLE requester_codes (
  device_digest text PRIMARY KEY,
  code_digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 5 CHECK (attempts BETWEEN 0 AND 5)
);
CREATE INDEX requester_codes_expiry ON requester_codes(expires_at);
