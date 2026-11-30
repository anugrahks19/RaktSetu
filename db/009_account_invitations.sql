CREATE TABLE account_invitations (
  digest text PRIMARY KEY,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('hospital','blood_bank','org_admin')),
  org_id uuid NOT NULL REFERENCES organizations(id),
  issued_by uuid NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL
);
CREATE INDEX account_invitations_email ON account_invitations(email);
CREATE INDEX account_invitations_org ON account_invitations(org_id);
