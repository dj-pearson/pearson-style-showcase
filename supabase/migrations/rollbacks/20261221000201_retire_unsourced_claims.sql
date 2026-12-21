-- Rollback for 20261221000201_retire_unsourced_claims.sql
--
-- Puts back exactly the values that migration recorded in
-- public.claims_cleanup_20261221, then drops the table. A column that no longer
-- holds what the migration wrote was edited since, so it is left as it is and
-- named in a NOTICE. updated_at is not restored.
--
-- Safe to re-run: with the table gone there is nothing to do.

BEGIN;

DO $rollback$
DECLARE
  entry RECORD;
  restored INTEGER;
BEGIN
  IF to_regclass('public.claims_cleanup_20261221') IS NULL THEN
    RAISE NOTICE 'claims_cleanup_20261221 not found, nothing to roll back';
    RETURN;
  END IF;

  FOR entry IN
    SELECT * FROM public.claims_cleanup_20261221 ORDER BY table_name, label, column_name
  LOOP
    -- jsonb_populate_record turns the stored JSON back into the column's own
    -- type (text, boolean or text[]).
    EXECUTE format(
      'UPDATE public.%1$I t
          SET %2$I = (jsonb_populate_record(NULL::public.%1$I, jsonb_build_object(%2$L, $1))).%2$I
        WHERE t.id = $2
          AND COALESCE(to_jsonb(t.%2$I), ''null''::jsonb) = $3',
      entry.table_name, entry.column_name
    ) USING entry.old_value, entry.row_id, entry.new_value;
    GET DIAGNOSTICS restored = ROW_COUNT;

    IF restored = 0 THEN
      RAISE NOTICE 'left alone, changed since the migration: %.% (%)',
        entry.table_name, entry.column_name, entry.label;
    END IF;
  END LOOP;
END
$rollback$;

DROP TABLE IF EXISTS public.claims_cleanup_20261221;

COMMIT;
