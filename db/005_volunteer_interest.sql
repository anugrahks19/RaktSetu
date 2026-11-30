
CREATE TABLE volunteer_interest (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  city text NOT NULL REFERENCES service_cities(name),
  updated_at timestamptz NOT NULL DEFAULT now()
);
