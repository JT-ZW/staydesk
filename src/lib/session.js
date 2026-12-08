import {supabase} from './supabase.js';

const activityInterval = 10000;

export async function sessionExpiry(touch = false) {
  const {data,error} = await supabase().rpc(touch ? 'staydesk_touch_session' : 'staydesk_session_expiry')
    .abortSignal(AbortSignal.timeout(5000));
  if (error) throw error;
  return data;
}

export function watchSession(initialExpiry, onExpired) {
  let expiry = Date.parse(initialExpiry);
  let activityTimer, expiryTimer, inFlight = false, stopped = false;
  const events = ['pointerdown','keydown','touchstart','scroll'];

  function schedule() {
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => void check(false),Math.max(0,expiry-Date.now())+250);
  }

  async function check(touch) {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      const next = await sessionExpiry(touch);
      if (stopped) return;
      if (!next) return expire();
      expiry = Date.parse(next);
      schedule();
    } catch {
      if (stopped) return;
      if (Date.now() >= expiry) expire();
      else schedule();
    } finally { inFlight = false; }
  }

  function activity(event) {
    if (!event.isTrusted || stopped || activityTimer || document.hidden) return;
    if (expiry-Date.now() <= activityInterval) {
      void check(true);
      return;
    }
    activityTimer = setTimeout(() => {
      activityTimer = undefined;
      void check(true);
    },activityInterval);
  }
  function visibility() {
    if (!document.hidden) void check(false);
  }
  function expire() {
    if (stopped) return;
    cleanup();
    onExpired();
  }
  const {data:{subscription}} = supabase().auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') setTimeout(expire,0);
  });
  function cleanup() {
    stopped = true;
    clearTimeout(activityTimer);
    clearTimeout(expiryTimer);
    for (const event of events) window.removeEventListener(event,activity,true);
    document.removeEventListener('visibilitychange',visibility);
    subscription.unsubscribe();
  }
  for (const event of events) window.addEventListener(event,activity,{capture:true,passive:true});
  document.addEventListener('visibilitychange',visibility);
  schedule();
  return cleanup;
}
