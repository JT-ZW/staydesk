<script>
  import {dateKey,offset} from '$lib/model.js';
  import {reportData} from '$lib/reports.js';

  export let bookings, properties, defaultCurrency;
  let from = dateKey().slice(0,7)+'-01', to = offset(31);
  let selected = null, requestedCurrency = '';
  $: report = reportData(bookings,properties.filter(p => !selected || selected.includes(p.id)),from,to);
  $: currencies = Object.keys(report?.currencies ?? {});
  $: currency = currencies.includes(requestedCurrency) ? requestedCurrency : currencies.includes(defaultCurrency) ? defaultCurrency : currencies[0] ?? defaultCurrency;
  $: row = report?.currencies[currency];
  $: maximum = Math.max(1,...(row?.trend.flatMap(period => [period.value,period.received]) ?? []));
  $: sources = [...(row?.sources ?? [])].sort((a,b) => b[1]-a[1]);
  $: rate = report?.capacity ? 100*report.reserved/report.capacity : 0;
  const money = (amount,code) => new Intl.NumberFormat('en-US',{style:'currency',currency:code}).format(amount/100);
  function toggle(id) {
    const active = selected ?? properties.map(p => p.id);
    const next = active.includes(id) ? active.filter(value => value !== id) : [...active,id];
    selected = next.length === properties.length ? null : next;
  }
  function setMonth() {
    const now = new Date();
    from = dateKey(now).slice(0,7)+'-01';
    to = dateKey(new Date(now.getFullYear(),now.getMonth()+1,0));
  }
</script>

<div class="reports">
  <div class="heading"><div><h1>Analytics &amp; reports</h1><p class="subtitle">Track booking value, cash received, and occupancy across your portfolio.</p></div></div>
  <div class="panel report-filters">
    <label>From<input type="date" bind:value={from}></label>
    <label>To<input type="date" bind:value={to}></label>
    <div class="report-filter"><span>Properties</span><details>
      <summary class="disclosure-trigger">{selected ? selected.length+' selected' : 'All properties'}</summary>
      <div class="property-picker">
        <button onclick={() => selected = null}>All properties</button>
        {#each properties as property}<label><input type="checkbox" checked={!selected || selected.includes(property.id)} onchange={() => toggle(property.id)}>{property.name}</label>{/each}
      </div>
    </details></div>
    <label>Currency<select value={currency} onchange={event => requestedCurrency = event.currentTarget.value}>{#each currencies.length ? currencies : [defaultCurrency] as code}<option value={code}>{code}</option>{/each}</select></label>
    <button onclick={setMonth}>This month</button>
  </div>
  {#if !report}
    <p class="error" role="status">Choose a valid start and end date.</p>
  {:else}
    <div class="report-summary">
      {#each [['Confirmed value',row?.value,'Confirmed stays by check-in date'],['Payments received',row?.received,'Gross payments by transaction date'],['Outstanding balance',row?.balance,'Remaining on confirmed stays in range']] as [label,value,description]}
        <article class="panel card"><p>{label}</p><strong>{money(value ?? 0,currency)}</strong><small>{description}</small></article>
      {/each}
    </div>
    <div class="report-grid">
      <section class="panel">
        <div class="panelhead"><div><h2>Financial trends</h2><p>Booking value and cash receipts · {currency}</p></div></div>
        {#if row && (row.value || row.received)}
          <div class="report-legend"><span>Confirmed value</span><span>Payments received</span></div>
          <div class="scroll"><div class="report-chart" style:--periods={row.trend.length}>
            {#each row.trend as period}
              <div class="period" aria-label={period.start+' through '+period.end}>
                <div class="period-bars">
                  <div class="trend-value" style:height={(period.value/maximum*100)+'%'}></div>
                  <div class="trend-cash" style:height={(period.received/maximum*100)+'%'}></div>
                </div>
                <strong>{period.label}</strong><small>{money(period.value,currency)}<br>{money(period.received,currency)}</small>
              </div>
            {/each}
          </div></div>
        {:else}<p class="empty">No confirmed booking value or payments in this period.</p>{/if}
      </section>
      <div class="report-side">
        <section class="panel card">
          <h2>Occupancy rate</h2>
          {#if report.capacity}
            <strong class="rate">{new Intl.NumberFormat('en',{maximumFractionDigits:1}).format(rate)}%</strong>
            <progress max={100} value={rate} aria-label="Occupancy rate"></progress>
            <small>{report.reserved} of {report.capacity} space-nights reserved</small>
          {:else}<p>No bookable inventory.</p>{/if}
        </section>
        <section class="panel card">
          <h2>Booking value by source</h2><p>Confirmed stays · {currency}</p>
          {#each sources as [source,value]}
            <div class="source"><div><strong>{source}</strong><span>{money(value,currency)}</span></div><progress max={row.value || 1} {value} aria-label={source+' share of confirmed booking value'}></progress></div>
          {:else}<p>No confirmed stays in this period.</p>{/each}
        </section>
      </div>
    </div>
    <section class="panel">
      <div class="panelhead"><h2>Currency breakdown</h2></div>
      <div class="scroll"><table><thead><tr><th>Currency</th><th>Confirmed value</th><th>Payments received</th><th>Refunds</th><th>Outstanding</th></tr></thead><tbody>
        {#each Object.entries(report.currencies) as [code,totals]}<tr><td>{code}</td>{#each [totals.value,totals.received,totals.refunds,totals.balance] as amount}<td>{money(amount,code)}</td>{/each}</tr>
        {:else}<tr><td colspan="5">No financial activity for these filters.</td></tr>{/each}
      </tbody></table></div>
    </section>
  {/if}
</div>
