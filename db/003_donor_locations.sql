
CREATE TABLE service_cities (
  name text PRIMARY KEY, latitude double precision NOT NULL, longitude double precision NOT NULL
);
INSERT INTO service_cities VALUES
  ('Kochi',9.97,76.28),('Bengaluru',12.97,77.59),('Mumbai',19.08,72.88),
  ('New Delhi',28.61,77.21),('Thiruvananthapuram',8.52,76.94);
ALTER TABLE donors ADD FOREIGN KEY(city) REFERENCES service_cities(name);
