
ALTER TABLE invitations DROP CONSTRAINT invitations_donor_id_fkey;
ALTER TABLE invitations ADD CONSTRAINT invitations_donor_id_fkey FOREIGN KEY(donor_id) REFERENCES users(id);
