<script>
  import {supabase} from '#lib/supabase.js';
  import {runProcess} from '#lib/feedback.js';
  import {initials} from '#lib/directory.js';
  export let workspaces, active, activity, onCreate, onSwitch, onChangeStatus, invitesEnabled = false;
  let search = '', status = 'All statuses', inviteWorkspace = '', inviteEmail = '', inviteError = '';
  let inviteForm;
  function prepareInvite(id) {
    inviteWorkspace = id;
    inviteError = '';
    inviteForm?.querySelector('input')?.focus();
    inviteForm?.scrollIntoView({block:'nearest'});
  }
  const assignmentMessages = {
    assigned:'Operator assigned to the selected workspace.',
    already_assigned:'This operator already has access to the selected workspace.',
    missing:'No Supabase account was found for that email. Use Send invitation for a new operator.',
    unavailable:'This workspace is suspended or no longer exists.',
    administrator:'This email belongs to a platform administrator.',
    other_workspace:'This operator is already assigned to a different workspace.'
  };
  async function assignExisting() {
    inviteError = '';
    let result;
    await runProcess('Assigning workspace access',async () => {
      const {data,error} = await supabase().rpc('staydesk_assign_operator',{
        target_workspace:inviteWorkspace,target_email:inviteEmail.trim()
      });
      if (error) {
        inviteError = error.code === 'PGRST202'
          ? 'Operator assignment is waiting for the latest Supabase migration.'
          : 'Could not assign workspace access. Check your admin permissions and try again.';
        return false;
      }
      if (data !== 'assigned' && data !== 'already_assigned') {
        inviteError = assignmentMessages[data] ?? 'The operator could not be assigned.';
        return false;
      }
      result = assignmentMessages[data];
      inviteEmail = '';
    },{success:() => result});
  }
  async function invite(event) {
    event.preventDefault();
    if (event.submitter?.value === 'assign') return assignExisting();
    inviteError = '';
    let inviteResult;
    await runProcess('Inviting workspace operator',async () => {
      const {data,error} = await supabase().functions.invoke('invite-operator',{
        body:{workspaceId:inviteWorkspace,email:inviteEmail.trim()}
      });
      if (error) {
        const response = await error.context?.json?.().catch(() => null);
        inviteError = error.context?.status === 404 ? 'The invite function is missing from this Supabase project. You can assign an existing account without it.' : response?.message ?? 'The invitation service is unavailable. Check its deployment and try again.';
        return false;
      }
      inviteEmail = '';
      inviteResult = data.message;
    },{success:() => inviteResult,destination:'Admin'});
  }
  $: tenants = Object.entries(workspaces);
  $: enabled = tenants.filter(([,tenant]) => tenant.enabled).length;
  $: visible = tenants.filter(([id,tenant]) => (status === 'All statuses' || tenant.enabled === (status === 'Active')) &&
    [tenant.data.settings.name,tenant.data.settings.email,id].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  const timestamp = value => new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});
</script>

<div class="heading directory-heading"><div><h1>Workspace administration</h1><p class="subtitle">Manage operators, workspace access, and administrative activity.</p></div><button class="primary" onclick={onCreate}>Create workspace</button></div>
<div class="directory-stats">
  {#each [['Workspaces',tenants.length],['Active',enabled],['Suspended',tenants.length-enabled]] as [label,count]}
    <div class="panel card"><p>{label}</p><strong>{count}</strong></div>
  {/each}
</div>
{#if invitesEnabled}
  <section class="panel card invite-panel">
    <h2>Operator access</h2><p>Choose a workspace and assign an existing Supabase account or send an invitation to a new operator.</p>
    <form bind:this={inviteForm} onsubmit={invite}>
      <label>Workspace<select bind:value={inviteWorkspace} required><option value="">Choose a workspace</option>
        {#each tenants.filter(([,tenant]) => tenant.enabled) as [id,tenant]}<option value={id}>{tenant.data.settings.name}</option>{/each}
      </select></label>
      <label>Operator email<input type="email" bind:value={inviteEmail} maxlength="254" required></label>
      <div class="actions"><button class="primary" value="assign" disabled={!enabled}>Assign existing account</button><button value="invite" disabled={!enabled}>Send invitation</button></div>
    </form>
    {#if inviteError}<p class="error" role="alert">{inviteError}</p>{/if}
  </section>
{/if}
<section class="panel directory">
  <div class="panelhead directory-controls"><label>Search workspaces<input type="search" placeholder="Name, contact, or ID" bind:value={search}></label><label>Status<select bind:value={status}><option>All statuses</option><option>Active</option><option>Suspended</option></select></label></div>
  {#each visible as [id,tenant] (id)}
    <article class="directory-row admin-row">
      <div class="directory-identity"><span class="directory-avatar" aria-hidden="true">{initials(tenant.data.settings.name)}</span><div><h2>{tenant.data.settings.name}</h2><small>{tenant.data.settings.email || 'No contact email'}</small></div></div>
      <div><span class="directory-status" class:positive={tenant.enabled}>{tenant.enabled ? 'Active' : 'Suspended'}</span>{#if id === active}<small>Current workspace</small>{/if}</div>
      <div><strong>{tenant.data.properties.length} {tenant.data.properties.length === 1 ? 'property' : 'properties'}</strong>{#if tenant.createdAt}<small>Created {timestamp(tenant.createdAt)}</small>{/if}</div>
      <div class="actions">{#if invitesEnabled && tenant.enabled}<button onclick={() => prepareInvite(id)}>Manage operator access</button>{/if}
        {#if tenant.enabled && id !== active}<button onclick={() => onSwitch(id)}>Open workspace</button>{/if}
        {#if id !== active}<button onclick={() => onChangeStatus(id)}>{tenant.enabled ? 'Suspend' : 'Restore'}</button>{/if}
      </div>
    </article>
  {:else}<p class="empty">No workspaces match these filters.</p>{/each}
</section>
<section class="panel admin-activity">
  <div class="panelhead"><div><h2>Workspace activity</h2><p>{invitesEnabled ? 'Changes recorded in this Supabase project' : 'Changes recorded in this browser'}</p></div></div>
  {#each activity.slice(0,10) as event (event.id)}
    <div class="follow"><div><strong>{event.action}</strong><small>{event.workspace}</small></div><time datetime={event.at}>{timestamp(event.at)}</time></div>
  {:else}<p class="empty">Workspace changes will appear here.</p>{/each}
</section>

<style>
  .invite-panel{margin-bottom:16px}
  .invite-panel form{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;align-items:end;gap:12px}
  .invite-panel form button{margin:0;min-height:40px}
  .invite-panel .error{margin:10px 0 0}
  @media(max-width:680px){.invite-panel form{grid-template-columns:1fr}.invite-panel form button{min-height:44px}}
</style>
