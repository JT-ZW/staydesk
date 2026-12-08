<script>
  import {onMount} from 'svelte';
  import {supabase} from '#lib/supabase.js';
  export let workspaceId, workspaceName, calendarReturn = '';

  const detectedZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = [...new Set([detectedZone,'UTC',...(Intl.supportedValuesOf?.('timeZone') ?? [])])].sort();
  const statuses = {synced:'Synced',pending:'Sync pending',reconnect:'Reconnect Google Calendar',access_removed:'Workspace access ended'};
  const connectionErrors = {
    failed:'The Calendar connection request could not be completed. Start a new connection attempt.',
    'consent-denied':'Google Calendar access was declined. Connect again and approve Calendar access.',
    'authorization-expired':'Google rejected the authorization code. Start a fresh connection and complete the Google approval in the same attempt.',
    'token-exchange':'Google could not exchange the login approval for Calendar access. Ask your Staydesk administrator to check the Google OAuth configuration.',
    'calendar-permission':'Google did not grant ongoing Calendar access. Connect again and approve the requested Calendar permission.',
    'calendar-account':'This Google account could not open the existing Staydesk calendar. Reconnect with the account that owns it.',
    'api-disabled':'Enable the Google Calendar API in the Google Cloud project that owns the Staydesk OAuth client, then try again.',
    'calendar-create':'Google could not create the Staydesk Bookings calendar for this account.',
    'connection-storage':'Staydesk could not save the Calendar connection. Try again or ask your administrator to check the Calendar function.'
  };
  let timezone = detectedZone;
  let connection = null, busy = false, loaded = false, error = '';
  let message = calendarReturn === 'connected' ? 'Google Calendar connected. The first sync is pending.' : '';
  $: sameWorkspace = connection?.workspace_id === workspaceId;

  async function request(action) {
    const {data,error:failure} = await supabase().functions.invoke('google-calendar',{
      body:{action,workspaceId,timezone}
    });
    if (failure) {
      const details = await failure.context?.json?.().catch(() => null);
      throw new Error(details?.message ?? (failure.context?.status === 404
        ? 'The Google Calendar function is not deployed in this Supabase project.' :
        'Could not reach the Google Calendar integration. Check that its Supabase function is deployed and this app URL is allowed.'));
    }
    return data;
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const data = await request(action);
      if (action === 'connect') { window.location.assign(data.url); return; }
      if (action === 'preferences') {
        message = 'Calendar preferences saved.';
        connection = {...connection,timezone,status:'pending'};
      } else {
        connection = data.connection;
        timezone = connection?.timezone ?? detectedZone;
      }
      if (action === 'disconnect') message = 'Calendar disconnected.';
      loaded = true;
    } catch (failure) { error = failure.message; }
    finally { busy = false; }
  }
  onMount(() => { void run('status'); });
</script>

<div class="google-calendar">
  {#if connectionErrors[calendarReturn]}<p class="error" role="alert">{connectionErrors[calendarReturn]}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if message}<p role="status">{message}</p>{/if}
  {#if busy && !loaded}<p role="status">Checking Calendar connection…</p>{/if}
  {#if connection}
    <p><strong>{statuses[connection.status]}</strong>{#if connection.synced_at}<small>Last synced {new Date(connection.synced_at).toLocaleString()}</small>{/if}</p>
    {#if !sameWorkspace}<p>Your calendar is connected to a different workspace.</p>{/if}
  {/if}
  {#if loaded && (!connection || (sameWorkspace && connection.status !== 'access_removed'))}
    <p>Confirmed bookings for <strong>{workspaceName}</strong> sync to your dedicated Staydesk Bookings calendar.</p>
    <div class="fields">
      <label>Property time zone<select bind:value={timezone}>{#each zones as zone}<option>{zone}</option>{/each}</select></label>
      <div><strong>Check-in reminder</strong><p>24 hours before check-in</p></div>
    </div>
  {/if}
  <div class="actions">
    {#if loaded && (!connection || (sameWorkspace && connection.status === 'reconnect'))}
      <button class="primary" type="button" disabled={busy} onclick={() => run('connect')}>{connection ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}</button>
    {:else if sameWorkspace && ['pending','synced'].includes(connection?.status)}
      <button class="primary" type="button" disabled={busy} onclick={() => run('preferences')}>Save calendar preferences</button>
    {/if}
    <button type="button" disabled={busy} onclick={() => run('status')}>Refresh status</button>
    {#if connection}<button type="button" disabled={busy} onclick={() => {
      if (window.confirm('Stop syncing to Google Calendar? Existing events will remain on that calendar.')) void run('disconnect');
    }}>Disconnect</button>{/if}
  </div>
</div>

<style>
  .google-calendar{display:grid;gap:12px}
  select{width:100%;min-width:0}
</style>
