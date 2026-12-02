import {supabase} from './supabase.js';
const columns = 'id,enabled,created_at,revision,data,activity';
const table = () => supabase().from('staydesk_workspaces');
const hydrate = row => ({enabled:row.enabled,createdAt:row.created_at,revision:row.revision,data:row.data,activity:row.activity});

export async function readCloudWorkspace() {
  const [rows,admin] = await Promise.all([
    table().select(columns).order('created_at'),
    supabase().from('staydesk_admins').select('user_id').maybeSingle()
  ]);
  if (rows.error) throw rows.error;
  if (admin.error) throw admin.error;
  const workspaces = Object.fromEntries(rows.data.map(row => [row.id,hydrate(row)]));
  const active = rows.data.find(row => row.enabled)?.id ?? null;
  return {active,workspaces,isAdmin:Boolean(admin.data),
    activity:rows.data.flatMap(row => row.activity).sort((a,b) => b.at.localeCompare(a.at))};
}

export async function writeCloudWorkspace(previous,next) {
  const changes = Object.entries(next.workspaces).filter(([id,tenant]) => tenant !== previous.workspaces[id]);
  if (!changes.length) return next;
  if (changes.length !== 1) throw new Error('Expected one workspace change');
  const [[id,tenant]] = changes;
  const old = previous.workspaces[id];
  const newActivity = (next.activity ?? []).filter(event => !(previous.activity ?? []).some(oldEvent => oldEvent.id === event.id));
  const fields = {data:tenant.data};
  if (newActivity.length) fields.activity = [...newActivity,...(old?.activity ?? [])];
  if (old && old.enabled !== tenant.enabled) fields.enabled = tenant.enabled;
  const query = old
    ? table().update(fields).eq('id',id).eq('revision',old.revision)
    : table().insert({id,...fields});
  const {data,error} = await query.select(columns).maybeSingle();
  if (error) throw error;
  if (!data) throw Object.assign(new Error('The workspace changed. Reload before retrying.'),{code:'STALE_WORKSPACE'});
  return {...next,workspaces:{...next.workspaces,[id]:hydrate(data)}};
}
