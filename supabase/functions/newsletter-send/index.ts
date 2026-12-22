import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.51.0';
import { requireAdmin } from '../_shared/require-admin.ts';
import { createSendHandler } from './handler.ts';

export default createSendHandler(() => ({
  db: createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } }
  ),
  authorize: (req, cors) => requireAdmin(req, cors, { allowServiceRole: true }),
  fetch: (input, init) => fetch(input, init),
  now: () => Date.now(),
}));
