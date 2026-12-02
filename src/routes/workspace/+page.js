import {browser} from '$app/environment';
import {redirect} from '@sveltejs/kit';
import {hasDemoSession} from '$lib/demo-session.js';
import {configured,supabase} from '$lib/supabase.js';

export const ssr = false;
export const prerender = true;

export async function load({depends}) {
  depends('staydesk:auth');
  if (!browser) return {demo:false};
  if (hasDemoSession()) return {demo:true};
  if (!configured) redirect(307,'/sign-in');
  const {data,error} = await supabase().auth.getUser();
  if (error || !data?.user) redirect(307,'/sign-in');
  const {email,user_metadata} = data.user;
  const name = user_metadata?.full_name ?? user_metadata?.name;
  return {demo:false,profile:{email,name:typeof name === 'string' ? name.trim() : ''}};
}
