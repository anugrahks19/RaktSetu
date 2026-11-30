
CREATE OR REPLACE FUNCTION guard_request_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'awaiting_clinical' OR NEW.verified_at IS NOT NULL OR NEW.fulfilled_units <> 0 THEN
      RAISE EXCEPTION 'a new request must await clinical review' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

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
    ROW(NEW.owner_id,NEW.org_id,NEW.blood_group,NEW.component,NEW.units,NEW.deadline,NEW.timezone,
        NEW.language,NEW.source,NEW.confirmed_at,NEW.verified_at,NEW.verified_by,NEW.requisition)
    IS DISTINCT FROM
    ROW(OLD.owner_id,OLD.org_id,OLD.blood_group,OLD.component,OLD.units,OLD.deadline,OLD.timezone,
        OLD.language,OLD.source,OLD.confirmed_at,OLD.verified_at,OLD.verified_by,OLD.requisition) THEN
    RAISE EXCEPTION 'verified request fields are sealed' USING ERRCODE = '23514';
  END IF;

  IF OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL AND (
    OLD.status <> 'awaiting_clinical' OR NEW.status <> 'verified' OR NEW.deadline <= clock_timestamp()
    OR NEW.requisition !~ '^[a-zA-Z0-9][a-zA-Z0-9 ._/-]{3,63}$'
    OR NOT EXISTS (
      SELECT 1 FROM users u JOIN organizations o ON o.id=u.org_id
      WHERE u.id=NEW.verified_by AND u.org_id=NEW.org_id AND u.role='hospital' AND u.active AND o.active
    )
  ) THEN
    RAISE EXCEPTION 'clinical verification is invalid' USING ERRCODE = '23514';
  END IF;

  IF NEW.fulfilled_units <> OLD.fulfilled_units AND (
    NEW.fulfilled_units < OLD.fulfilled_units OR NEW.fulfilled_units <> (
      SELECT coalesce(sum(units),0) FROM fulfillments WHERE request_id=NEW.id
    )
  ) THEN
    RAISE EXCEPTION 'fulfillment count differs from outcome ledger' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION outcome_reference_key(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT upper(regexp_replace(btrim(value),'[[:space:]]+',' ','g'))
$$;

CREATE INDEX fulfillments_reference_lookup ON fulfillments(outcome_reference_key(reference));
CREATE INDEX requests_duplicate_window ON requests(org_id,blood_group,component,deadline)
WHERE status NOT IN ('fulfilled','cancelled','expired','rejected');

CREATE FUNCTION guard_outcome_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  requisition requests%ROWTYPE;
  receipt text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'outcome records are append-only' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO requisition FROM requests WHERE id=NEW.request_id FOR UPDATE;
  IF NOT FOUND OR requisition.status NOT IN ('verified','checking_availability','coordinating','partial')
    OR requisition.deadline <= clock_timestamp()
    OR NEW.units > requisition.units - requisition.fulfilled_units
    OR NEW.reference !~ '^[a-zA-Z0-9][a-zA-Z0-9 ._/-]{3,63}$'
    OR NOT EXISTS (
      SELECT 1 FROM users u JOIN organizations o ON o.id=u.org_id
      WHERE u.id=NEW.actor_id AND u.org_id=requisition.org_id AND u.active AND o.active
        AND u.role IN ('hospital','blood_bank')
    ) THEN
    RAISE EXCEPTION 'institutional outcome evidence is invalid' USING ERRCODE = '23514';
  END IF;

  receipt := outcome_reference_key(NEW.reference);
  PERFORM pg_advisory_xact_lock(hashtext('raktsetu-outcome:' || requisition.org_id || ':' || receipt));
  IF EXISTS (
    SELECT 1 FROM fulfillments f JOIN requests r ON r.id=f.request_id
    WHERE r.org_id=requisition.org_id AND outcome_reference_key(f.reference)=receipt
  ) THEN
    RAISE EXCEPTION 'institutional outcome reference already used'
      USING ERRCODE='23505', CONSTRAINT='fulfillments_org_receipt';
  END IF;
  NEW.reference := receipt;
  RETURN NEW;
END
$$;

CREATE TRIGGER fulfillments_append_guard BEFORE INSERT OR UPDATE OR DELETE ON fulfillments
FOR EACH ROW EXECUTE FUNCTION guard_outcome_append();

CREATE FUNCTION verify_outcome_total() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT fulfilled_units FROM requests WHERE id=NEW.request_id) IS DISTINCT FROM
    (SELECT coalesce(sum(units),0)::int FROM fulfillments WHERE request_id=NEW.request_id) THEN
    RAISE EXCEPTION 'outcome ledger and request totals must commit together' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER fulfillments_total_guard AFTER INSERT ON fulfillments
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_outcome_total();
