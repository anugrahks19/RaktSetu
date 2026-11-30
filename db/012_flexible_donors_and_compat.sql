-- Allow donors in any Indian city and add optional donor coordinates
ALTER TABLE donors DROP CONSTRAINT IF EXISTS donors_city_fkey;
ALTER TABLE donors
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

INSERT INTO service_cities(name, latitude, longitude) VALUES
  ('Chennai', 13.0827, 80.2707),
  ('Hyderabad', 17.3850, 78.4867),
  ('Pune', 18.5204, 73.8567),
  ('Kolkata', 22.5726, 88.3639),
  ('Ahmedabad', 23.0225, 72.5714),
  ('Jaipur', 26.9124, 75.7873),
  ('Lucknow', 26.8467, 80.9462),
  ('Surat', 21.1702, 72.8311),
  ('Nagpur', 21.1458, 79.0882),
  ('Indore', 22.7196, 75.8577),
  ('Bhopal', 23.2599, 77.4126),
  ('Patna', 25.5941, 85.1376),
  ('Chandigarh', 30.7333, 76.7794),
  ('Coimbatore', 11.0168, 76.9558),
  ('Madurai', 9.9252, 78.1198),
  ('Visakhapatnam', 17.6868, 83.2185),
  ('Ernakulam', 9.9816, 76.2999),
  ('Aluva', 10.1004, 76.3570),
  ('Kozhikode', 11.2588, 75.7804),
  ('Thrissur', 10.5276, 76.2144),
  ('Guwahati', 26.1445, 91.7362),
  ('Bhubaneswar', 20.2961, 85.8245),
  ('Vadodara', 22.3072, 73.1812),
  ('Varanasi', 25.3176, 82.9739),
  ('Noida', 28.5355, 77.3910)
ON CONFLICT (name) DO NOTHING;

-- Clinical ABO/Rh donor-to-recipient compatibility per component
CREATE OR REPLACE FUNCTION blood_compatible(donor_group text, recipient_group text, comp text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE
    WHEN donor_group = recipient_group THEN true
    WHEN comp IN ('red_cells', 'whole_blood') THEN CASE donor_group
      WHEN 'O-'  THEN true
      WHEN 'O+'  THEN recipient_group IN ('O+','A+','B+','AB+')
      WHEN 'A-'  THEN recipient_group IN ('A-','A+','AB-','AB+')
      WHEN 'A+'  THEN recipient_group IN ('A+','AB+')
      WHEN 'B-'  THEN recipient_group IN ('B-','B+','AB-','AB+')
      WHEN 'B+'  THEN recipient_group IN ('B+','AB+')
      WHEN 'AB-' THEN recipient_group IN ('AB-','AB+')
      ELSE false
    END
    WHEN comp IN ('plasma', 'cryoprecipitate') THEN CASE
      WHEN donor_group IN ('AB+','AB-') THEN true
      WHEN donor_group IN ('A+','A-')   THEN recipient_group IN ('A+','A-','O+','O-')
      WHEN donor_group IN ('B+','B-')   THEN recipient_group IN ('B+','B-','O+','O-')
      ELSE recipient_group IN ('O+','O-')
    END
    ELSE false
  END
$$;
