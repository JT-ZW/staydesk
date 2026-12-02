import {get,writable} from 'svelte/store';

export const progress = writable('');
export const notifications = writable([]);
export const history = writable([]);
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

export function notify(message, kind = 'success') {
  if (!message) return;
  const id = String(Date.now())+'-'+(++nextId);
  updateHistory(items => [{id,message,kind,at:new Date().toISOString(),read:false},...items].slice(0,30));
  notifications.update(items => [...items.slice(-2),{id,message,kind}]);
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

export async function runProcess(label, action, {success,error,join = false} = {}) {
  const active = get(progress);
  if (active && !join) return false;
  if (!active) progress.set(label);
  try {
    if (!active) await paint();
    const result = await action();
    if (result === false) return false;
    notify(typeof success === 'function' ? success() : success);
    return true;
  } catch (cause) {
    console.error(label,cause);
    notify(error ?? 'The operation could not be completed. Please try again.','error');
    return false;
  } finally {
    if (!active) progress.set('');
  }
}
