import {createClient} from 'npm:@supabase/supabase-js@2';
import {calendarEvent,desiredBookings} from './events.js';

const env = name => Deno.env.get(name);
const project = env('SUPABASE_URL');
const callback = env('GOOGLE_CALENDAR_REDIRECT_URL');
const app = env('STAYDESK_CALENDAR_RETURN_URL');
const appOrigin = app ? new URL(app).origin : '';
const localOrigin = env('STAYDESK_CALENDAR_LOCAL_ORIGIN') ?? '';
const allowedOrigins = new Set([appOrigin,localOrigin].filter(Boolean));
const scope = 'https://www.googleapis.com/auth/calendar.app.created';
const db = createClient(project,env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const connections = () => db.from('staydesk_calendar_connections');
const oauth = () => db.from('staydesk_calendar_oauth');
const cors = origin => ({
  ...(allowedOrigins.has(origin) ? {'Access-Control-Allow-Origin':origin} : {}),
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Vary':'Origin',
  'Cache-Control':'no-store'
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bytes = new TextEncoder();
const base64url = value => btoa(String.fromCharCode(...value)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.encode(value))));
const result = ({data,error}) => { if (error) throw error; return data; };

async function tokenCipher(token, decrypt = false) {
  const key = await crypto.subtle.importKey('raw',Uint8Array.from(atob(env('GOOGLE_CALENDAR_TOKEN_KEY')),character => character.charCodeAt(0)), 'AES-GCM',false,['encrypt','decrypt']);
  if (decrypt) {
    const [iv,value] = token.split('.').map(part => Uint8Array.from(atob(part),character => character.charCodeAt(0)));
    return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,value));
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const value = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes.encode(token));
  return btoa(String.fromCharCode(...iv))+'.'+btoa(String.fromCharCode(...new Uint8Array(value)));
}

async function googleToken(fields) {
  const response = await fetch('https://oauth2.googleapis.com/token',{
    method:'POST',signal:AbortSignal.timeout(8000),
    body:new URLSearchParams({client_id:env('GOOGLE_CALENDAR_CLIENT_ID'),client_secret:env('GOOGLE_CALENDAR_CLIENT_SECRET'),...fields})
  });
  const body = await response.json();
  if (!response.ok || !body.access_token) throw Object.assign(new Error('Google token exchange failed'),{
    reconnect:body.error === 'invalid_grant',
    calendarReason:body.error === 'invalid_grant' ? 'authorization-expired' : 'token-exchange'
  });
  return body;
}
async function google(path, token, method = 'GET', body) {
  return fetch('https://www.googleapis.com/calendar/v3'+path,{
    method,signal:AbortSignal.timeout(6000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:body === undefined ? undefined : JSON.stringify(body)
  });
}
async function workspaceAccess(user, workspace) {
  const [row,admin,member] = await Promise.all([
    db.from('staydesk_workspaces').select('enabled,revision,data').eq('id',workspace).maybeSingle(),
    db.from('staydesk_admins').select('user_id').eq('user_id',user).maybeSingle(),
    db.from('staydesk_members').select('user_id').eq('user_id',user).eq('workspace_id',workspace).maybeSingle()
  ]);
  const accessible = Boolean(result(admin) || result(member));
  const record = result(row);
  return accessible && record?.enabled ? record : null;
}

function returnToApp(status, origin = appOrigin) {
  const url = new URL(new URL(app).pathname,allowedOrigins.has(origin) ? origin : appOrigin);
  url.searchParams.set('calendar',status);
  return new Response(null,{status:303,headers:{Location:url.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
async function completeAuthorization(url) {
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!state || state.length !== 43) return returnToApp('failed');
  const pending = result(await oauth().delete().eq('state',await digest(state))
    .gt('expires_at',new Date().toISOString()).select().maybeSingle());
  if (!pending) return returnToApp('failed');
  let stage = 'workspace-check';
  try {
    if (url.searchParams.get('error') === 'access_denied') return returnToApp('consent-denied',pending.return_origin);
    return await connectCalendar(pending,code,value => {stage = value;});
  } catch (error) {
    const reason = error.calendarReason ?? ({
      'token-request':'token-exchange', 'calendar-request':'calendar-create'
    }[stage] ?? 'connection-storage');
    const code = typeof error.code === 'string' && /^[A-Z0-9]{5,9}$/.test(error.code) ? error.code : '';
    const type = error instanceof Error ? error.constructor.name : 'DatabaseError';
    console.error('Google Calendar authorization failed:',stage,reason,type,code);
    return returnToApp(reason,pending.return_origin);
  }
}

async function connectCalendar(pending, code, setStage) {
  const done = status => returnToApp(status,pending.return_origin);
  if (!code || !await workspaceAccess(pending.user_id,pending.workspace_id)) return done('failed');
  const existing = result(await connections().select('*').eq('user_id',pending.user_id).maybeSingle());
  if (existing && (existing.workspace_id !== pending.workspace_id || existing.status !== 'reconnect')) return done('failed');
  setStage('token-request');
  const token = await googleToken({grant_type:'authorization_code',code,redirect_uri:callback,code_verifier:pending.verifier});
  if (!token.refresh_token || !token.scope?.split(' ').includes(scope)) return done('calendar-permission');
  let calendarId = existing?.calendar_id;
  setStage('calendar-request');
  if (calendarId) {
    const calendar = await google('/calendars/'+encodeURIComponent(calendarId),token.access_token);
    if (!calendar.ok) return done('calendar-account');
  } else {
    const calendar = await google('/calendars',token.access_token,'POST',{summary:'Staydesk Bookings',timeZone:pending.timezone});
    if (!calendar.ok) {
      const failure = await calendar.json().catch(() => null);
      const disabled = failure?.error?.errors?.some(item => item.reason === 'accessNotConfigured')
        || failure?.error?.details?.some(item => item.reason === 'SERVICE_DISABLED');
      return done(disabled ? 'api-disabled' : 'calendar-create');
    }
    calendarId = (await calendar.json()).id;
    if (!calendarId) return done('failed');
  }
  setStage('token-encryption');
  const settings = {
    encrypted_token:await tokenCipher(token.refresh_token),timezone:pending.timezone,
    reminder_minutes:pending.reminder_minutes,status:'pending',synced_revision:null,next_sync:new Date().toISOString()
  };
  setStage('connection-write');
  if (existing) {
    const updated = result(await connections().update(settings).eq('user_id',pending.user_id).eq('status','reconnect').select('user_id').maybeSingle());
    if (!updated) return done('failed');
  } else {
    result(await connections().insert({...settings,user_id:pending.user_id,workspace_id:pending.workspace_id,calendar_id:calendarId}));
  }
  return done('connected');
}

async function sync(connection) {
  const write = async settings => {
    const row = result(await connections().update(settings).eq('user_id',connection.user_id)
      .eq('lease_id',connection.lease_id).select('user_id').maybeSingle());
    if (!row) throw new Error('Calendar sync lease ended');
  };
  const finish = (fields,delay) => write({...fields,lease_id:null,lease_until:null,next_sync:new Date(Date.now()+delay).toISOString()});
  try {
    const workspace = await workspaceAccess(connection.user_id,connection.workspace_id);
    if (!workspace) return await finish({status:'access_removed'},0);
    if (connection.synced_revision === workspace.revision) return await finish({status:'synced'},60000);
    const token = await googleToken({grant_type:'refresh_token',refresh_token:await tokenCipher(connection.encrypted_token,true)});
    const calendarPath = '/calendars/'+encodeURIComponent(connection.calendar_id);
    const calendar = await google(calendarPath,token.access_token);
    if (calendar.status === 404 || calendar.status === 410) return await finish({status:'reconnect'},0);
    if (!calendar.ok) throw new Error('Could not open Google calendar');
    const events = new Map(Object.entries(connection.events));
    const checkpoint = () => write({events:Object.fromEntries(events)});
    const eventPath = calendarPath+'/events';
    const dayParts = Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:connection.timezone,
      year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(part => [part.type,part.value]));
    const today = [dayParts.year,dayParts.month,dayParts.day].join('-');
    const desired = new Map(desiredBookings(workspace.data.bookings,new Set(events.keys()),today).map(booking => [booking.id,booking]));
    const deadline = Date.now()+20000;
    for (const [bookingId,event] of events) {
      if (desired.has(bookingId)) continue;
      if (Date.now() >= deadline) return await finish({status:'pending'},0);
      const deleted = await google(eventPath+'/'+event.id,token.access_token,'DELETE');
      if (!deleted.ok && ![404,410].includes(deleted.status)) throw new Error('Could not remove event');
      events.delete(bookingId);
      await checkpoint();
    }
    for (const [bookingId,booking] of desired) {
      const payload = calendarEvent(booking,workspace.data,connection,app);
      const version = await digest(JSON.stringify(payload));
      let event = events.get(bookingId);
      if (event?.version === version) continue;
      if (Date.now() >= deadline) return await finish({status:'pending'},0);
      if (!event) {
        event = {id:crypto.randomUUID().replaceAll('-','')};
        events.set(bookingId,event);
        await checkpoint();
      }
      let response = event.version ? await google(eventPath+'/'+event.id,token.access_token,'PATCH',payload)
        : await google(eventPath,token.access_token,'POST',{...payload,id:event.id});
      if (response.status === 409) response = await google(eventPath+'/'+event.id,token.access_token,'PATCH',payload);
      if ([404,410].includes(response.status)) {
        events.delete(bookingId);
        await checkpoint();
        return await finish({status:'pending'},0);
      }
      if (!response.ok) throw new Error('Could not save event');
      events.set(bookingId,{id:event.id,version});
      await checkpoint();
    }
    await finish({status:'synced',synced_at:new Date().toISOString(),synced_revision:workspace.revision},60000);
  } catch (error) {
    if (error.reconnect) await finish({status:'reconnect'},0);
    else {
      console.error('Google Calendar sync failed');
      await finish({status:'pending'},300000);
    }
  }
}

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  const headers = cors(origin);
  const reply = (status,body) => Response.json(body,{status,headers});
  if (origin && !allowedOrigins.has(origin)) return reply(403,{message:'This site is not allowed to use Google Calendar.'});
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
  const url = new URL(request.url);
  if (!app || !callback || !env('GOOGLE_CALENDAR_CLIENT_ID') || !env('GOOGLE_CALENDAR_CLIENT_SECRET') || !env('GOOGLE_CALENDAR_TOKEN_KEY')) {
    return reply(503,{message:'Google Calendar has not been configured.'});
  }
  try {
    if (request.method === 'GET' && url.searchParams.has('state')) return await completeAuthorization(url);
    if (request.method !== 'POST') return reply(405,{message:'Method not allowed.'});
    const workerSecret = env('GOOGLE_CALENDAR_WORKER_SECRET');
    if (workerSecret && request.headers.get('x-calendar-worker') === workerSecret) {
      const batch = await Promise.all(Array.from({length:4},async () => {
        const [connection] = result(await db.rpc('staydesk_claim_calendar_sync'));
        if (connection) await sync(connection);
        return Boolean(connection);
      }));
      return reply(200,{processed:batch.filter(Boolean).length});
    }
    const jwt = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!jwt) return reply(401,{message:'Sign in to manage Google Calendar.'});
    const identity = await db.auth.getUser(jwt);
    if (identity.error || !identity.data.user) return reply(401,{message:'Sign in to manage Google Calendar.'});
    const operator = createClient(project,env('SUPABASE_SERVICE_ROLE_KEY'),{
      global:{headers:{Authorization:'Bearer '+jwt}},auth:{persistSession:false,autoRefreshToken:false}
    });
    const session = await operator.rpc('staydesk_session_expiry');
    if (session.error || !session.data) return reply(401,{message:'Sign in again to manage Google Calendar.'});
    const user = identity.data.user.id;
    const payload = await request.json();
    const existing = result(await connections().select('workspace_id,status,timezone,reminder_minutes,synced_at,synced_revision,lease_until')
      .eq('user_id',user).maybeSingle());
    if (payload.action === 'status') {
      const workspace = existing && await workspaceAccess(user,existing.workspace_id);
      const {lease_until:_lease,synced_revision:revision,...publicStatus} = existing ?? {};
      return reply(200,{connection:existing ? {...publicStatus,status:!workspace ? 'access_removed' :
        existing.status === 'synced' && revision !== workspace.revision ? 'pending' : existing.status} : null});
    }
    if (payload.action === 'disconnect') {
      if (existing) {
        const removed = result(await connections().delete().eq('user_id',user)
          .or('lease_id.is.null,lease_until.lt.'+new Date().toISOString()).select('user_id').maybeSingle());
        if (!removed) return reply(409,{message:'Try disconnecting after the current sync finishes.'});
      }
      result(await oauth().delete().eq('user_id',user));
      return reply(200,{connection:null});
    }
    const {workspaceId,timezone} = payload;
    if (typeof workspaceId !== 'string' || !uuid.test(workspaceId) || !await workspaceAccess(user,workspaceId)) {
      return reply(403,{message:'Select an active workspace you can access.'});
    }
    if (typeof timezone !== 'string') {
      return reply(400,{message:'Choose a valid time zone.'});
    }
    try { new Intl.DateTimeFormat('en',{timeZone:timezone}); }
    catch { return reply(400,{message:'Choose a valid time zone.'}); }
    if (payload.action === 'preferences') {
      const updated = result(await connections().update({timezone,reminder_minutes:1440,
        status:'pending',synced_revision:null,next_sync:new Date().toISOString()}).eq('user_id',user)
        .eq('workspace_id',workspaceId).in('status',['pending','synced']).is('lease_id',null).select('user_id').maybeSingle());
      return updated ? reply(200,{saved:true}) : reply(409,{message:'Could not save preferences. Try again after the current sync finishes.'});
    }
    if (payload.action !== 'connect') return reply(400,{message:'Unknown calendar action.'});
    if (existing && (existing.workspace_id !== workspaceId || existing.status !== 'reconnect')) {
      return reply(409,{message:'Disconnect the existing calendar before connecting a different one.'});
    }
    const state = random();
    const verifier = random();
    result(await oauth().upsert({state:await digest(state),verifier,user_id:user,workspace_id:workspaceId,
      timezone,reminder_minutes:1440,return_origin:origin ?? appOrigin,
      expires_at:new Date(Date.now()+600000).toISOString()},{onConflict:'user_id'}));
    const consent = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    consent.search = new URLSearchParams({
      client_id:env('GOOGLE_CALENDAR_CLIENT_ID'),redirect_uri:callback,response_type:'code',scope,state,
      access_type:'offline',prompt:'consent select_account',code_challenge:await digest(verifier),code_challenge_method:'S256'
    }).toString();
    return reply(200,{url:consent.href});
  } catch {
    console.error('Google Calendar integration request failed');
    if (request.method === 'GET') return returnToApp('failed');
    return reply(502,{message:'Google Calendar could not complete the request. Try again.'});
  }
});
