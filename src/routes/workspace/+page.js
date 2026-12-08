import {browser} from '$app/env';
import {redirect} from '@sveltejs/kit';
import {configured,supabase} from '#lib/supabase.js';
import {sessionExpiry} from '#lib/session.js';

export const ssr = false;
export const prerender = true;

export async function load({depends}) {
  depends('staydesk:auth');
  if (!browser) return {};
  if (!configured) redirect(307,'/sign-in');
  const {data,error} = await supabase().auth.getUser();
  if (error || !data?.user) redirect(307,'/sign-in');
  const expiresAt = await sessionExpiry(true).catch(() => null);
  if (!expiresAt) {
    await supabase().auth.signOut({scope:'local'});
    redirect(307,'/sign-in?session=expired');
  }
  const {email,user_metadata} = data.user;
  const name = user_metadata?.full_name ?? user_metadata?.name;
  return {expiresAt,profile:{email,name:typeof name === 'string' ? name.trim() : ''}};
}
