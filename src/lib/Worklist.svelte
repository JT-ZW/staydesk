<script>
  import {dateKey} from '$lib/model.js';
  export let bookings, guests, properties, onOpen;
  const today = dateKey();
  let selected = 'Arrivals';
  let showAll = false;
  const dateFor = {Arrivals:'start',Departures:'end','Follow-ups':'followup','Balances':'start'};
  const balance = booking => (Math.round(booking.total*100)-booking.payments.reduce((sum,p) => sum+Math.round(p.amount*100),0))/100;
  const currency = (amount,code) => new Intl.NumberFormat('en-US',{style:'currency',currency:code}).format(amount);
  $: confirmed = bookings.filter(b => b.status === 'Confirmed');
  $: groups = {
    Arrivals:confirmed.filter(b => b.start >= today),
    Departures:confirmed.filter(b => b.end >= today),
    'Follow-ups':bookings.filter(b => ['Enquiry','Tentative'].includes(b.status) && b.followup && b.followup <= today),
    Balances:confirmed.filter(b => balance(b) > 0)
  };
  $: visible = [...groups[selected]].sort((a,b) => a[dateFor[selected]].localeCompare(b[dateFor[selected]]));
  const descriptions = {Arrivals:'Today and upcoming',Departures:'Today and upcoming','Follow-ups':'Due today or overdue',Balances:'Confirmed stays with an unpaid balance'};
  const empty = {Arrivals:'No upcoming arrivals.',Departures:'No upcoming departures.','Follow-ups':'No follow-ups due.',Balances:'No outstanding balances.'};
  const dateLabel = date => date === today ? 'Today' : new Date(date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
</script>
<section class="panel daily-worklist">
  <div class="panelhead"><div><h2>Daily worklist</h2><p>{descriptions[selected]}</p></div></div>
  <div class="worklist-tabs view-switch" aria-label="Worklist category">
    {#each Object.entries(groups) as [name,items]}<button aria-pressed={selected === name} onclick={() => {selected = name; showAll = false;}}>{name} <span>{items.length}</span></button>{/each}
  </div>
  {#each (showAll ? visible : visible.slice(0,5)) as booking (booking.id)}
    <div class="worklist-row">
      <div><strong>{guests.find(g => g.id === booking.guest)?.name ?? 'Guest'}</strong><small>{properties.find(p => p.id === booking.property)?.name ?? 'Property'} · {booking.room || 'Whole unit'}</small></div>
      <span class="worklist-detail">{selected === 'Balances' ? currency(balance(booking),booking.currency)+' due' : dateLabel(booking[dateFor[selected]])}{#if selected === 'Follow-ups' && booking.followup < today}<small>Overdue</small>{/if}</span>
      <button onclick={() => onOpen(booking)}>Open booking</button>
    </div>
  {:else}<p class="empty">{empty[selected]}</p>{/each}
  {#if visible.length > 5}<div class="worklist-more"><button onclick={() => showAll = !showAll}>{showAll ? 'Show fewer' : 'Show all '+visible.length}</button></div>{/if}
</section>
