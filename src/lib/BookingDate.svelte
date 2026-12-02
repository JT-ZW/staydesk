<script>
  import {tick} from 'svelte';
  import {dateKey,offset} from '$lib/model.js';
  let {value, minimum, label, hint, expanded, onToggle, onSelect} = $props();
  let month = $state('');
  let trigger = $state();
  let grid = $state();
  const id = $props.id();
  const at = day => new Date(day+'T12:00:00');
  const monthKey = day => day.slice(0,7)+'-01';
  const format = (date,options) => new Intl.DateTimeFormat('en-GB',options).format(date);
  const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  let shown = $derived(month || monthKey(value && value >= minimum ? value : minimum));
  let days = $derived.by(() => {
    const first = at(shown);
    const padding = (first.getDay()+6)%7;
    return Array.from({length:42},(_,index) => offset(index-padding,first));
  });
  let canGoBack = $derived(shown > monthKey(minimum));

  function move(amount) {
    const first = at(shown);
    first.setMonth(first.getMonth()+amount);
    month = dateKey(first);
  }
  async function toggle() {
    month = monthKey(value && value >= minimum ? value : minimum);
    onToggle();
    await tick();
    if (expanded) (grid?.querySelector('[aria-pressed="true"]:not([disabled])') ?? grid?.querySelector('button:not([disabled])'))?.focus();
  }
  function close() {
    onToggle();
    trigger?.focus();
  }
  function select(day) {
    onSelect(day);
    close();
  }
  async function moveFocus(event,day) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    const step = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
    if (!step) return;
    event.preventDefault();
    const target = offset(step,at(day));
    if (target < minimum) return;
    month = monthKey(target);
    await tick();
    grid?.querySelector('[data-day="'+target+'"]')?.focus();
  }
</script>

<div class="booking-date">
  <span id={id+'-label'} class="date-field-label">{label}</span>
  <button type="button" class="date-trigger" bind:this={trigger} aria-labelledby={id+'-label '+id+'-value'} aria-expanded={expanded} aria-controls={expanded ? id+'-calendar' : undefined} onclick={toggle}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>
    <span id={id+'-value'}>{value ? format(at(value),{day:'numeric',month:'short',year:'numeric'}) : 'Choose date'}</span>
  </button>
  <small>{hint}</small>
</div>
{#if expanded}
  <div class="booking-date-panel" id={id+'-calendar'} role="group" aria-label={label+' calendar'}>
    <div class="date-picker-head">
      <button type="button" class="date-nav" aria-label="Previous month" disabled={!canGoBack} onclick={() => move(-1)}><span aria-hidden="true">‹</span></button>
      <strong aria-live="polite">{format(at(shown),{month:'long',year:'numeric'})}</strong>
      <button type="button" class="date-nav" aria-label="Next month" onclick={() => move(1)}><span aria-hidden="true">›</span></button>
    </div>
    <div class="date-picker-grid" bind:this={grid}>
      {#each weekdays as weekday}<span class="day-name">{weekday}</span>{/each}
      {#each days as day}
        <button type="button" class="date-day" class:adjacent={monthKey(day) !== shown} class:today-date={day === dateKey()} disabled={day < minimum}
          data-day={day} aria-pressed={day === value} aria-current={day === dateKey() ? 'date' : undefined}
          aria-label={format(at(day),{weekday:'long',day:'numeric',month:'long',year:'numeric'})}
          onkeydown={event => moveFocus(event,day)} onclick={() => select(day)}>{Number(day.slice(8))}</button>
      {/each}
    </div>
  </div>
{/if}
