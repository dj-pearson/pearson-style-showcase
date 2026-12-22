-- Sort the 25 tools /ai-tools had before it became a CRM directory (LEAP-015,
-- the owner's decision, 2026-12-22): four stay as adjacent, 21 are hidden.
--
-- Hidden rows keep everything. To show one again, set its status to Active in
-- the AI Tools tab. The public pages list Active rows only.
--
-- Safe to re-run: only a row nobody has sorted yet is touched, so a tool the
-- owner brings back stays back.

BEGIN;

UPDATE public.ai_tools
SET crm_relevance = 'adjacent'
WHERE crm_relevance IS NULL
  AND title IN (
    'Asana AI',
    'Clay',
    'Gumloop',
    'Intercom Fin AI Agent'
  );

UPDATE public.ai_tools
SET crm_relevance = 'none', status = 'Hidden'
WHERE crm_relevance IS NULL
  AND status = 'Active'
  AND title IN (
    'Avidnote',
    'Cursor IDE',
    'DeepSeek V3 and R1',
    'Delv.AI',
    'ElevenLabs Music',
    'Figma AI',
    'FLUX.1',
    'Gatsbi',
    'Google Antigravity',
    'Julius AI',
    'Lovable',
    'Meshy AI',
    'Motion AI',
    'OpenAI Sora',
    'Pika Labs',
    'Qodo (Codium)',
    'Recraft AI',
    'Replit',
    'Runway Gen-3 Alpha',
    'Viggle AI',
    'Windsurf IDE'
  );

COMMIT;
