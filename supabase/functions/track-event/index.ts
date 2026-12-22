import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.51.0';
import { initRateLimiter } from '../_shared/rate-limiter.ts';
import { createTrackEventHandler } from './handler.ts';

initRateLimiter();

export default createTrackEventHandler(() => {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');
  const db = createClient(url, key, { auth: { persistSession: false } });
  return { insert: async (row) => await db.from('funnel_events').insert(row) };
});
