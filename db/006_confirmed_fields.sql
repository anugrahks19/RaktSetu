
ALTER TABLE requests ADD COLUMN confirmed_fields text[] NOT NULL
DEFAULT ARRAY['bloodGroup','component','units','hospitalId','deadline']
CHECK (confirmed_fields = ARRAY['bloodGroup','component','units','hospitalId','deadline']);
