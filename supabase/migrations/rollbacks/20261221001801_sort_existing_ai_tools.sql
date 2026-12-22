-- Rollback of 20261221001801_sort_existing_ai_tools.sql: the hidden tools are
-- listed again and all 25 go back to unsorted.

BEGIN;

UPDATE public.ai_tools
SET crm_relevance = NULL, status = 'Active'
WHERE crm_relevance = 'none' AND status = 'Hidden'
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

UPDATE public.ai_tools
SET crm_relevance = NULL
WHERE crm_relevance = 'adjacent'
  AND title IN (
    'Asana AI',
    'Clay',
    'Gumloop',
    'Intercom Fin AI Agent'
  );

COMMIT;
