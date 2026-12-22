-- Eleven sales-stack tools for /ai-tools (LEAP-015), published. The owner
-- approved the list on 2026-12-22. Each one says "Not reviewed" and its page is
-- noindexed until he reviews it.
--
-- Every description and CRM list is taken from the vendor's own page in
-- source_url, read on 2026-12-22. Nobody here has tested these products:
-- reviewed_at and capture_checks are empty, so a published row reads
-- "Not reviewed". crm_relevance is a suggestion by one rule: core when
-- the vendor page says the tool puts records into the CRM or cleans them,
-- adjacent when it does another sales job and connects to the CRM.
--
-- Safe to re-run: if any of the eleven is still in the table, by its source
-- page, nothing is inserted. So one the owner deleted stays gone and one whose
-- slug they changed is not added twice. Only if all eleven were deleted would a
-- second run bring them back.

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.ai_tools
    WHERE source_url IN (
      'https://www.fathom.ai/integrations',
      'https://www.avoma.com/integrations',
      'https://fireflies.ai/integrations/crm',
      'https://tldv.io/integrations/',
      'https://grain.com/',
      'https://www.weflow.ai/',
      'https://www.scratchpad.com/',
      'https://dedupely.com/',
      'https://www.insycle.com/',
      'https://www.momentum.io/integration',
      'https://www.apollo.io/product/integrations'
    )
  ) THEN
    RETURN;
  END IF;

INSERT INTO public.ai_tools
  (slug, title, category, description, link, status, sort_order,
   crm_relevance, integrates_with, source_url, source_checked_on)
VALUES
  ('fathom', 'Fathom', 'Meeting notes',
   'Records, transcribes and summarizes Zoom, Google Meet and Microsoft Teams calls. Syncs call summaries and highlights to CRM records.',
   'https://www.fathom.ai', 'Active', 0,
   'core', ARRAY['hubspot', 'salesforce', 'other'],
   'https://www.fathom.ai/integrations', '2026-12-22'),
  ('avoma', 'Avoma', 'Meeting notes',
   'Records and summarizes meetings and dialer calls, and pushes the notes and activities to the CRM. Also covers scheduling and call coaching.',
   'https://www.avoma.com', 'Active', 0,
   'core', ARRAY['hubspot', 'salesforce', 'pipedrive', 'zoho', 'other'],
   'https://www.avoma.com/integrations', '2026-12-22'),
  ('fireflies-ai', 'Fireflies.ai', 'Meeting notes',
   'Records, transcribes and summarizes meetings, and syncs the notes to CRM contacts and deals.',
   'https://fireflies.ai', 'Active', 0,
   'core', ARRAY['hubspot', 'salesforce', 'pipedrive', 'gohighlevel', 'zoho', 'other'],
   'https://fireflies.ai/integrations/crm', '2026-12-22'),
  ('tldv', 'tl;dv', 'Meeting notes',
   'Records and transcribes Zoom, Google Meet and Microsoft Teams meetings, and logs the recordings, AI summaries and transcripts in the CRM.',
   'https://tldv.io', 'Active', 0,
   'core', ARRAY['hubspot', 'salesforce', 'pipedrive', 'zoho'],
   'https://tldv.io/integrations/', '2026-12-22'),
  ('grain', 'Grain', 'Meeting notes',
   'Records and summarizes meetings, and syncs notes and properties to CRM contacts and deals.',
   'https://grain.com', 'Active', 0,
   'core', ARRAY['hubspot', 'salesforce'],
   'https://grain.com/', '2026-12-22'),
  ('weflow', 'Weflow', 'Activity capture',
   'Syncs emails, meetings and contacts from Outlook or Google to Salesforce, records calls, and updates Salesforce fields from them.',
   'https://www.weflow.ai', 'Active', 0,
   'core', ARRAY['salesforce'],
   'https://www.weflow.ai/', '2026-12-22'),
  ('scratchpad', 'Scratchpad', 'CRM interface',
   'A spreadsheet-style view of the pipeline that writes straight to Salesforce, with bulk edits, deal change history and notes that save to the opportunity.',
   'https://www.scratchpad.com', 'Active', 0,
   'core', ARRAY['salesforce'],
   'https://www.scratchpad.com/', '2026-12-22'),
  ('dedupely', 'Dedupely', 'Data cleanup',
   'Finds and merges duplicate CRM records, with rules for which values survive and an undo for most merges within 30 days.',
   'https://dedupely.com', 'Active', 0,
   'core', ARRAY['hubspot', 'salesforce', 'pipedrive', 'other'],
   'https://dedupely.com/', '2026-12-22'),
  ('insycle', 'Insycle', 'Data cleanup',
   'Merges duplicate CRM records, standardizes names, phone numbers, job titles and custom fields, and associates contacts with companies.',
   'https://www.insycle.com', 'Active', 0,
   'core', ARRAY['hubspot', 'salesforce', 'pipedrive'],
   'https://www.insycle.com/', '2026-12-22'),
  ('momentum', 'Momentum', 'Activity capture',
   'Takes notes and field values from sales calls and saves them to Salesforce, with updates posted to Slack. The vendor says it is now part of Salesforce.',
   'https://www.momentum.io', 'Active', 0,
   'core', ARRAY['salesforce'],
   'https://www.momentum.io/integration', '2026-12-22'),
  ('apollo-io', 'Apollo.io', 'Prospecting',
   'A prospecting database and outreach platform for sales teams that connects to the CRM.',
   'https://www.apollo.io', 'Active', 0,
   'adjacent', ARRAY['hubspot', 'salesforce', 'pipedrive', 'zoho'],
   'https://www.apollo.io/product/integrations', '2026-12-22')
ON CONFLICT (slug) DO NOTHING;
END
$$;

COMMIT;
