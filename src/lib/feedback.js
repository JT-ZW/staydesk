import {get,writable} from 'svelte/store';

export const progress = writable('');
export const notifications = writable([]);
export const history = writable([]);
export const notificationNavigation = writable(null);
const destinations = new Map([
  ['Booking saved.','Bookings'], ['Booking deleted.','Bookings'],
  ['Payment recorded.','Bookings'], ['Refund recorded.','Bookings'],
  ['Property saved.','Properties'], ['Guest saved.','Guests'],
  ['Settings saved.','Settings'], ['Receipt ready.','Settings'], ['Quotation ready.','Settings'],
  ['Workspace created.','Admin'], ['Workspace opened.','Dashboard'],
  ['Workspace restored.','Admin'], ['Workspace suspended.','Admin'],
  ['Operator assigned to the selected workspace.','Admin'],
  ['This operator already has access to the selected workspace.','Admin']
]);

export function notificationDestination(item) {
  return item.kind === 'success' ? item.destination ?? destinations.get(item.message) : undefined;
}

export function openNotification(item) {
  const destination = notificationDestination(item);
  if (!destination || !get(notificationNavigation)?.(destination)) return false;
  updateHistory(items => items.map(entry => entry.id === item.id ? {...entry,read:true} : entry));
  dismiss(item.id);
  return true;
}
const historyKey = 'staydesk-notification-history';
let restored = false;
let nextId = 0;

export function restoreHistory() {
  if (restored || typeof window === 'undefined') return;
  restored = true;
  try {
    const saved = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
    if (Array.isArray(saved)) history.set(saved.slice(0,30));
  } catch {
    // Recent activity remains available in memory if storage is unavailable.
  }
}

function updateHistory(update) {
  restoreHistory();
  history.update(update);
  try { localStorage.setItem(historyKey,JSON.stringify(get(history))); } catch {}
}

export function markAllRead() {
  updateHistory(items => items.map(item => item.read ? item : {...item,read:true}));
}

export function dismiss(id) {
  notifications.update(items => items.filter(item => item.id !== id));
}

export function notify(message, kind = 'success', destination = destinations.get(message)) {
  if (!message) return;
  const id = String(Date.now())+'-'+(++nextId);
  const item = {id,message,kind,destination,at:new Date().toISOString(),read:false};
  updateHistory(items => [item,...items].slice(0,30));
  notifications.update(items => [...items.slice(-2),item]);
  if (kind !== 'error') setTimeout(() => dismiss(id),5000);
}

async function paint() {
  if (document.visibilityState === 'hidden') return;
  await new Promise(resolve => {
    const fallback = setTimeout(resolve,100);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      clearTimeout(fallback);
      resolve();
    }));
  });
}

export async function runProcess(label, action, {success,error,destination,join = false} = {}) {
  const active = get(progress);
  if (active && !join) return false;
  if (!active) progress.set(label);
  try {
    if (!active) await paint();
    const result = await action();
    if (result === false) return false;
    notify(typeof success === 'function' ? success() : success,'success',destination);
    return true;
  } catch (cause) {
    console.error(label,cause);
    notify(error ?? 'The operation could not be completed. Please try again.','error');
    return false;
  } finally {
    if (!active) progress.set('');
  }
}
