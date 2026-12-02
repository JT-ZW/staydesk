<script>
  import {onMount} from 'svelte';
  import {supabase} from '#lib/supabase.js';
  export let workspaceId, workspaceName, demo;
  const size = 25;
  let entries = [], loading = false, more = false, error = '';
  const format = value => new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  onMount(() => { if (!demo) void load(); });

  async function load(append = false) {
    if (loading) return;
    loading = true; error = '';
    try {
      let query = supabase().from('staydesk_audit').select('id,occurred_at,actor_email,actor_id,action,subject_id')
        .eq('workspace_id',workspaceId).order('id',{ascending:false}).limit(size+1);
      if (append && entries.length) query = query.lt('id',entries.at(-1).id);
      const {data,error:failure} = await query;
      if (failure) {
        error = ['PGRST205','42P01'].includes(failure.code)
          ? 'Audit history will be available after the Supabase audit migration is applied.'
          : 'Could not load audit history. Try again.';
        return;
      }
      more = data.length > size;
      entries = [...(append ? entries : []),...data.slice(0,size)];
    } catch {
      error = 'Could not load audit history. Try again.';
    } finally { loading = false; }
  }
</script>

<div class="heading directory-heading"><div><h1>Audit log</h1><p class="subtitle">Recorded changes for {workspaceName}.</p></div>
  {#if !demo}<button disabled={loading} onclick={() => load()}>Refresh</button>{/if}
</div>
<section class="panel" aria-busy={loading}>
  {#if demo}<p class="empty">Audit history is available in connected Supabase workspaces.</p>
  {:else}
    {#if error}<p class="empty" role="alert">{error}</p>{/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Allow keyboard scrolling on narrow screens.) -->
    <div class="scroll audit-table-scroll" role="region" aria-label="Workspace audit entries" tabindex="0">
      <table>
        <caption class="sr-only">Audit activity for {workspaceName}, newest first</caption>
        <thead><tr><th scope="col">Action</th><th scope="col">Reference</th><th scope="col">Performed by</th><th scope="col">Date and time</th></tr></thead>
        <tbody>
          {#each entries as activity (activity.id)}
            <tr>
              <td><strong>{activity.action}</strong></td>
              <td>{activity.subject_id || '—'}</td>
              <td>{activity.actor_email || (activity.actor_id ? 'Workspace user' : 'System')}</td>
              <td><time datetime={activity.occurred_at}>{format(activity.occurred_at)}</time></td>
            </tr>
          {:else}
            {#if !error && !loading}<tr><td colspan="4">No activity recorded yet.</td></tr>{/if}
          {/each}
        </tbody>
      </table>
    </div>
    {#if loading}<p class="empty" role="status">Loading audit history...</p>{/if}
    {#if more}<div class="empty"><button disabled={loading} onclick={() => load(true)}>Load more</button></div>{/if}
  {/if}
</section>

<style>
  .audit-table-scroll{border-radius:inherit}
  .audit-table-scroll:focus-visible{outline-offset:-2px}
  table{min-width:560px}
  td{overflow-wrap:anywhere}
  th:last-child,time{white-space:nowrap}
  time{color:var(--muted);font-size:.85rem}
</style>
