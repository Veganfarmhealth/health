-- The two indexes were confirmed byte-for-byte equivalent in key and predicate
-- on the isolated QA database. Keep the canonical VetNow name and remove only
-- the redundant legacy index; the remaining unique index continues enforcing
-- one active appointment per customer and slot.
DO $migration$
BEGIN
  IF to_regclass('public.vetnow_customer_slot_unique') IS NULL THEN
    RAISE EXCEPTION 'Expected canonical appointment uniqueness index is missing';
  END IF;
  DROP INDEX IF EXISTS public.appointment_one_active_customer_slot;
END
$migration$;
