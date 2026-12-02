import * as publicEnv from '$env/static/public';
const env = {...publicEnv};
import {createClient} from '@supabase/supabase-js';
import {browser} from '$app/environment';

const url = env.PUBLIC_SUPABASE_URL;
const key = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(url && key);
let client;

export function supabase() {
  if (!browser || !configured) throw new Error('Supabase is not configured');
  return client ??= createClient(url,key,{auth:{flowType:'pkce'}});
}
