import {PUBLIC_SUPABASE_URL as url,PUBLIC_SUPABASE_PUBLISHABLE_KEY as key} from '$app/env/public';
import {createClient} from '@supabase/supabase-js';
import {browser} from '$app/env';

export const configured = Boolean(url && key);
let client;

export function supabase() {
  if (!browser || !configured) throw new Error('Supabase is not configured');
  return client ??= createClient(url,key,{auth:{flowType:'pkce'}});
}
