<script>
  import {dateKey} from '$lib/model.js';
  import {guestDirectory,initials,formatGuestRevenue} from '$lib/directory.js';
  export let guests, bookings, onAdd, onEdit, onBook;
  const pageSize = 10;
  let search = '', type = 'All guests', page = 1;
  $: rows = guestDirectory(guests,bookings,dateKey());
  $: visible = rows.filter(row => (type === 'All guests' || row.type === type) &&
    [row.guest.name,row.guest.email,row.guest.phone].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  $: pageCount = Math.max(1,Math.ceil(visible.length/pageSize));
  $: if (page > pageCount) page = pageCount;
  $: start = (page-1)*pageSize;
  $: pageRows = visible.slice(start,start+pageSize);
  const shortDate = day => new Date(day+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
</script>

<div class="heading directory-heading"><div><h1>Guests</h1><p class="subtitle">Find guests, review their stays, and book their next visit.</p></div><button class="primary" onclick={onAdd}>Add guest</button></div>
<div class="directory-stats">
  {#each [['Guest profiles',rows.length],['Returning guests',rows.filter(row => row.completed > 0).length],['Upcoming stays',rows.reduce((sum,row) => sum+row.upcoming,0)]] as [label,count]}
    <div class="panel card"><p>{label}</p><strong>{count}</strong></div>
  {/each}
</div>
<section class="panel directory">
  <div class="panelhead directory-controls"><label>Search guests<input type="search" placeholder="Name, email, or phone" bind:value={search} oninput={() => page = 1}></label><label>Guest type<select bind:value={type} onchange={() => page = 1}><option>All guests</option><option>New</option><option>Returning</option></select></label></div>
  <div class="directory-list">
    {#each pageRows as {guest,type:guestType,completed,confirmedCount,nights,netRevenue,latest,next} (guest.id)}
      <article class="directory-row guest-directory-row">
        <div class="directory-identity"><span class="directory-avatar" aria-hidden="true">{initials(guest.name)}</span><div><h2>{guest.name}</h2><span class="directory-status" class:positive={guestType === 'Returning'}>{guestType}</span></div></div>
        <div class="directory-contact">
          {#if guest.email}<a href={'mailto:'+encodeURIComponent(guest.email).replace('%40','@')}>{guest.email}</a>{/if}
          {#if guest.phone}<a href={'tel:'+guest.phone.replace(/[^+\d]/g,'')}>{guest.phone}</a>{/if}
          {#if !guest.email && !guest.phone}<small>No contact details</small>{/if}
        </div>
        <div><strong>{confirmedCount} confirmed {confirmedCount === 1 ? 'booking' : 'bookings'}</strong><small>{nights} booked {nights === 1 ? 'night' : 'nights'} · {completed} completed</small>
          {#if next}<small>Next arrival {shortDate(next)}</small>{:else if latest}<small>Last check-out {shortDate(latest)}</small>{/if}
        </div>
        <div class="guest-revenue"><small>Net revenue received</small>
          {#each netRevenue as [code,amount]}<strong>{formatGuestRevenue(amount,code)}</strong>{:else}<span>No payments</span>{/each}
        </div>
        <div class="actions"><button onclick={() => onEdit(guest)}>View profile</button><button onclick={() => onBook(guest.id)}>Book stay</button></div>
      </article>
    {:else}<p class="empty">{rows.length ? 'No guests match these filters.' : 'Add your first guest to start tracking stays.'}</p>{/each}
  </div>
  {#if visible.length}
    <footer class="guest-pagination">
      <span role="status">Showing {start+1}–{Math.min(start+pageSize,visible.length)} of {visible.length} guests</span>
      <nav aria-label="Guest pages"><button disabled={page === 1} onclick={() => page--}>Previous</button><span>Page {page} of {pageCount}</span><button disabled={page >= pageCount} onclick={() => page++}>Next</button></nav>
    </footer>
  {/if}
</section>
