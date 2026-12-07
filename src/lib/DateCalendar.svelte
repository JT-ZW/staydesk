<script>
  import {conflict,dateKey,offset,statuses} from '#lib/model.js';
  export let selected, view, bookings, availabilityBookings, properties, guests, roomFilter, onOpen, onCreate;

  const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const at = day => new Date(day+'T12:00:00');
  const format = (day,options) => at(day).toLocaleDateString('en-GB',options);
  const fullDate = {weekday:'long',day:'numeric',month:'long',year:'numeric'};
  const shortDate = {day:'numeric',month:'short'};
  const activeOn = (items,day) => items.filter(booking => booking.start <= day && day < booking.end);

  function dateRange(day,mode) {
    const selectedDate = at(day);
    const first = mode === 'Month' ? new Date(selectedDate.getFullYear(),selectedDate.getMonth(),1) : selectedDate;
    const leading = (first.getDay()+6)%7;
    const monthDays = new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
    const length = mode === 'Month' ? Math.ceil((monthDays+leading)/7)*7 : 7;
    return Array.from({length},(_,index) => offset(index-leading,first));
  }
  $: days = dateRange(selected,view);
  $: title = view === 'Month' ? format(selected,{month:'long',year:'numeric'}) :
    format(days[0],shortDate)+' – '+format(days[6],{...shortDate,year:'numeric'});
  $: dayBookings = activeOn(bookings,selected).sort((a,b) => a.start.localeCompare(b.start));
  $: available = selected < dateKey() ? [] : properties.flatMap(property => {
    const rooms = property.mode === 'Whole unit' ? [] : property.rooms.filter(room => !roomFilter || room === roomFilter);
    if (property.mode !== 'Rooms' && !roomFilter) rooms.unshift('');
    return rooms.map(room => ({property:property.id,room,name:property.name}))
      .filter(space => !conflict(availabilityBookings,{...space,start:selected,end:offset(1,at(selected))}));
  });

  function move(direction) {
    const current = at(selected);
    selected = view === 'Month'
      ? dateKey(new Date(current.getFullYear(),current.getMonth()+direction,1))
      : offset(direction*7,current);
  }
</script>

<section class="panel date-calendar" aria-label={view+' booking calendar'}>
  <header class="panelhead">
    <h2 aria-live="polite">{title}</h2>
    <div class="actions period-controls">
      <button type="button" aria-label={'Previous '+view.toLowerCase()} onclick={() => move(-1)}>&lsaquo;</button>
      <button type="button" onclick={() => selected = dateKey()}>Today</button>
      <button type="button" aria-label={'Next '+view.toLowerCase()} onclick={() => move(1)}>&rsaquo;</button>
    </div>
  </header>
  <div class="date-grid">
    {#each weekdays as day}<span class="weekday" aria-hidden="true">{day}</span>{/each}
    {#each days as day (day)}
      {@const dayStatuses = new Set(activeOn(bookings,day).map(booking => booking.status))}
      <button type="button" class="calendar-day" class:outside-month={view === 'Month' && day.slice(0,7) !== selected.slice(0,7)}
        aria-pressed={day === selected} aria-current={day === dateKey() ? 'date' : undefined}
        aria-label={format(day,fullDate)+(dayStatuses.size ? ', '+[...dayStatuses].join(', ') : '')}
        onclick={() => selected = day}>
        <time datetime={day}>{Number(day.slice(-2))}</time>
        <span class="status-dots" aria-hidden="true">
          {#each statuses.filter(status => dayStatuses.has(status)) as status}<i class={status}></i>{/each}
        </span>
      </button>
    {/each}
  </div>
  <div class="day-agenda">
    <h3 aria-live="polite">{format(selected,fullDate)}</h3>
    <ul class="day-bookings">
      {#each dayBookings as booking (booking.id)}
        <li><button type="button" onclick={() => onOpen(booking)}>
          <span><strong>{guests.find(guest => guest.id === booking.guest)?.name ?? 'Guest'}</strong>
            <small>{properties.find(property => property.id === booking.property)?.name ?? 'Property'} &middot; {booking.room || 'Whole unit'}</small></span>
          <span class="badge {booking.status}">{booking.status}</span>
        </button></li>
      {:else}<li><p>No bookings match for this date.</p></li>{/each}
    </ul>
    {#if selected >= dateKey()}
      <h3>Available for this night</h3>
      <div class="actions available-spaces">
        {#each available as space}
          <button type="button" onclick={() => onCreate({property:space.property,room:space.room,start:selected})}>
            <span aria-hidden="true">+</span> {space.name} &middot; {space.room || 'Whole unit'}
          </button>
        {:else}<p>No available spaces match the current property and room filters.</p>{/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .date-calendar{min-width:0}
  .period-controls{flex-wrap:nowrap}
  .period-controls button{min-width:44px;min-height:44px}
  .date-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;padding:8px}
  .weekday{text-align:center;color:var(--muted);font-size:.73rem;padding-block:4px}
  .calendar-day{min-width:0;min-height:44px;padding:4px 0;flex-direction:column;gap:3px}
  .calendar-day[aria-current=date] time{font-weight:800;text-decoration:underline;text-underline-offset:3px}
  .calendar-day[aria-pressed=true]{background:var(--action-fill,#643e70);color:var(--action-text,#fff);border-color:var(--action-fill,#643e70)}
  .outside-month:not([aria-pressed=true]) time{color:var(--muted)}
  .status-dots{min-height:5px;display:flex;justify-content:center;gap:2px}
  .status-dots i{width:5px;height:5px;border-radius:50%;background:currentColor}
  .calendar-day[aria-pressed=true] .status-dots i{background:#fff}
  .day-agenda{border-top:1px solid var(--line);padding:12px;overflow-wrap:anywhere}
  .day-bookings{display:grid;gap:6px;list-style:none;padding:0;margin:8px 0 14px}
  .day-bookings button{width:100%;justify-content:space-between;text-align:left;min-height:44px}
  .day-bookings button > span:first-child{min-width:0}
  .day-bookings .badge{flex-shrink:0}
  .available-spaces{margin-top:8px}
  .available-spaces button{min-height:44px;text-align:left;max-width:100%;overflow-wrap:anywhere}
</style>
