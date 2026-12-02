<script>
  import {dateKey,offset,inventory,occupancy} from '#lib/model.js';
  import {reportData} from '#lib/reports.js';
  export let properties, bookings, defaultCurrency, onAdd, onEdit, onCalendar;
  let view = 'Portfolio', from = dateKey().slice(0,7)+'-01', to = offset(31), currency = defaultCurrency;
  const money = (cents,code) => new Intl.NumberFormat('en-US',{style:'currency',currency:code}).format(cents/100);
  $: comparisons = view === 'Compare' ? properties.map(property => ({property,metrics:reportData(bookings,[property],from,to)})) : [];
  $: currencies = [...new Set([defaultCurrency,...comparisons.flatMap(({metrics}) => Object.keys(metrics?.currencies ?? {}))])];
  $: activeCurrency = currencies.includes(currency) ? currency : defaultCurrency;
</script>
<div class="heading"><div><h1>Properties</h1><p class="subtitle">Manage your inventory and compare performance across the portfolio.</p></div><button class="primary" onclick={onAdd}>Add property</button></div>
<div class="view-switch property-switch" aria-label="Properties view">
  {#each ['Portfolio','Compare'] as option}<button aria-pressed={view === option} onclick={() => view = option}>{option}</button>{/each}
</div>
{#if view === 'Portfolio'}
  <div class="card-grid property-grid">
    {#each properties as property}
      {@const spaces = inventory([property])}
      {@const reserved = occupancy(spaces,bookings,dateKey(),true)}
      <article class="panel portfolio-card">
        <header><div><h2>{property.name}</h2><p>{property.mode === 'Both' ? 'Whole unit and rooms' : property.mode}</p></div><span class:full={reserved === spaces.length}>{spaces.length-reserved} open tonight</span></header>
        <ul class="property-spaces">
          {#each spaces as space}<li><span>{space.room || 'Whole unit'}</span><span class:reserved={reserved > 0}>{occupancy([space],bookings,dateKey()) ? 'Reserved' : reserved ? 'Blocked' : 'Available'}</span></li>{/each}
        </ul>
        <footer class="actions"><button onclick={() => onCalendar(property.id)}>View calendar</button><button onclick={() => onEdit(property)}>Edit property</button></footer>
      </article>
    {:else}<p class="panel empty">Add your first property to manage availability and compare performance.</p>{/each}
  </div>
{:else}
  <div class="panel report-filters">
    <label>From<input type="date" bind:value={from}></label>
    <label>To<input type="date" bind:value={to}></label>
    <label>Currency<select value={activeCurrency} onchange={event => currency = event.currentTarget.value}>{#each currencies as code}<option value={code}>{code}</option>{/each}</select></label>
  </div>
  <section class="panel"><div class="panelhead"><div><h2>Property performance</h2><p>Booking value by check-in date. Payments and refunds by transaction date.</p></div></div>
    {#if !from || !to || to < from}<p class="empty" role="status">Choose a valid date range.</p>
    {:else}
      <div class="scroll"><table>
        <thead><tr><th scope="col">Property</th><th scope="col">Occupancy</th><th scope="col">Confirmed value</th><th scope="col">Payments received</th><th scope="col">Refunds</th><th scope="col">Outstanding</th></tr></thead>
        <tbody>{#each comparisons as {property,metrics}}
          {@const amounts = metrics?.currencies[activeCurrency]}
          <tr><th scope="row">{property.name}</th><td>{metrics?.capacity ? Math.round(100*metrics.reserved/metrics.capacity)+'%' : '—'}<small>{metrics?.reserved ?? 0} / {metrics?.capacity ?? 0} space-nights</small></td>
            {#each ['value','received','refunds','balance'] as key}<td>{money(amounts?.[key] ?? 0,activeCurrency)}</td>{/each}
          </tr>
        {:else}<tr><td colspan="6">Add properties to compare their performance.</td></tr>{/each}</tbody>
      </table></div>
    {/if}
  </section>
{/if}
