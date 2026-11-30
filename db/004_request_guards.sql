
CREATE FUNCTION guard_request_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status <> OLD.status AND NOT (
      (OLD.status NOT IN ('fulfilled','cancelled','expired','rejected') AND NEW.status IN ('cancelled','expired'))
      OR (OLD.status = 'awaiting_clinical' AND NEW.status IN ('verified','rejected'))
      OR (OLD.status = 'verified' AND NEW.status IN ('checking_availability','coordinating','partial','fulfilled'))
      OR (OLD.status IN ('checking_availability','coordinating') AND NEW.status IN ('coordinating','partial','fulfilled'))
      OR (OLD.status = 'partial' AND NEW.status = 'fulfilled')
    ) THEN
      RAISE EXCEPTION 'invalid request transition' USING ERRCODE = '23514';
    END IF;
    IF OLD.verified_at IS NOT NULL AND
      ROW(NEW.org_id,NEW.blood_group,NEW.component,NEW.units,NEW.verified_at,NEW.verified_by,NEW.requisition)
      IS DISTINCT FROM ROW(OLD.org_id,OLD.blood_group,OLD.component,OLD.units,OLD.verified_at,OLD.verified_by,OLD.requisition) THEN
      RAISE EXCEPTION 'verified request fields are sealed' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.verified_by IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.verified_by IS NULL) AND NOT EXISTS (
    SELECT 1 FROM users WHERE id=NEW.verified_by AND org_id=NEW.org_id AND role='hospital' AND active
  ) THEN
    RAISE EXCEPTION 'clinical verifier is outside hospital scope' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.fulfilled_units <> OLD.fulfilled_units AND (
    NEW.fulfilled_units < OLD.fulfilled_units OR NEW.fulfilled_units <> (
      SELECT coalesce(sum(units),0) FROM fulfillments WHERE request_id=NEW.id
    )
  ) THEN
    RAISE EXCEPTION 'fulfillment count differs from outcome ledger' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER requests_guard BEFORE INSERT OR UPDATE ON requests
FOR EACH ROW EXECUTE FUNCTION guard_request_write();
