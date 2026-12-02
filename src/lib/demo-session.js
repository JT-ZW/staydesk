const key = 'staydesk-demo-session';

export function hasDemoSession() {
  try { return sessionStorage.getItem(key) === 'active'; }
  catch { return false; }
}

export function startDemoSession() {
  try {
    sessionStorage.setItem(key,'active');
    return hasDemoSession();
  } catch {
    return false;
  }
}

export function endDemoSession() {
  sessionStorage.removeItem(key);
}
