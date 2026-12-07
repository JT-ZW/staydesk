<script>
  import { dateKey, offset, spacesOverlap } from '#lib/model.js';
  export let properties, bookings, availabilityBookings, guests, roomFilter, onOpen, onCreate;
  export let start = dateKey();
  export let scrollLeft = 0;
  function restoreScroll(node) { node.scrollLeft = scrollLeft; }
  const at = key => new Date(key + 'T12:00:00');
  $: weekStart = at(start);
  $: dates = Array.from({length:7}, (_,i) => offset(i-(weekStart.getDay()+6)%7,weekStart));
  $: rows = properties.flatMap(property => [
    ...(property.mode !== 'Rooms' && !roomFilter ? [{property,room:''}] : []),
    ...(property.mode === 'Whole unit' ? [] : property.rooms.filter(room => !roomFilter || room === roomFilter).map(room => ({property,room})))
  ]);
  const fmt = (day,options) => at(day).toLocaleDateString('en-GB',options);
  function spans({property,room},items,days) {
    const lanes = [];
    return items.filter(b => b.property === property.id && ((b.room || '') === room || (b.status === 'Confirmed' && spacesOverlap(b.room,room))) &&
      b.start <= days[6] && b.end > days[0]).sort((a,b) => a.start.localeCompare(b.start)).map(b => {
      const first = days.findIndex(day => day >= b.start);
      const last = days.findIndex(day => day >= b.end);
      let lane = lanes.findIndex(end => end <= b.start);
      if (lane === -1) lane = lanes.length;
      lanes[lane] = b.end;
      return {b,first,last:last === -1 ? 7 : last,lane};
    });
  }
</script>
<section class="panel">
  <div class="panelhead"><div><h2>{fmt(dates[0],{day:'numeric',month:'short'})} – {fmt(dates[6],{day:'numeric',month:'short',year:'numeric'})}</h2><p>Select a date to start a booking.</p></div>
  <div class="actions"><button onclick={() => start = offset(-7,at(start))}>Previous week</button><button onclick={() => start = dateKey()}>Today</button><button onclick={() => start = offset(7,at(start))}>Next week</button></div></div>
  {#if rows.length}
    <div class="scroll" use:restoreScroll onscroll={event => scrollLeft = event.currentTarget.scrollLeft}><div class="timeline">
      <div class="timeline-row timeline-header"><div class="timeline-label">Bookable space</div>{#each dates as day}<div class:current-day={day === dateKey()}><small>{fmt(day,{weekday:'short'})}</small><strong>{Number(day.slice(8))}</strong></div>{/each}</div>
      {#each rows as row}
        {@const entries = spans(row,bookings,dates)}
        <div class="timeline-row" style:--lanes={Math.max(1,...entries.map(e => e.lane+1))}>
          <div class="timeline-label"><strong>{row.room || 'Whole unit'}</strong><small>{row.property.name}</small></div>
          {#each dates as day,i}{@const blocked = availabilityBookings.some(b => b.property === row.property.id && spacesOverlap(b.room,row.room) && b.status === 'Confirmed' && b.start <= day && day < b.end)}<button class="timeline-cell" disabled={day < dateKey() || blocked} class:current-day={day === dateKey()} style:grid-column={i+2} aria-label={(blocked ? 'Unavailable: ' : 'New booking for ')+row.property.name+', '+(row.room || 'whole unit')+', '+day} onclick={() => onCreate({property:row.property.id,room:row.room,start:day})}>+</button>{/each}
          {#each entries as {b,first,last,lane}}
            {@const guest = guests.find(g => g.id === b.guest)?.name ?? 'Guest'}
            <button class="stay-bar {b.status}" style:grid-column={(first+2)+' / '+(last+2)} style:grid-row={lane+1} title={guest+' · '+b.status} onclick={() => onOpen(b)}><strong>{guest}</strong><small>{(b.room || '') === row.room ? b.status : 'Space blocked'}</small></button>
          {/each}
        </div>
      {/each}
    </div></div>
  {:else}<p class="empty">No bookable spaces match these filters.</p>{/if}
</section>
