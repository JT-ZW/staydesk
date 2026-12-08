<script>
  import {workspaceSettings, documentNumber} from '#lib/settings.js';
  import GuestDocument from '#lib/GuestDocument.svelte';
  import GoogleCalendar from '#lib/GoogleCalendar.svelte';
  import {dateKey,offset} from '#lib/model.js';
  export let settings, documents, onSave, onPreview, workspaceId, calendarReturn = '';

  const sections = [['Business profile','Contact details and guest-facing identity'],['Booking defaults','Stay times, booking status, and sources'],['Currencies','Accepted currencies and booking default'],['Guest documents','Branding, numbering, and issued documents'],['Google Calendar','Sync confirmed bookings and check-in reminders']];
  const currencyCodes = new Set(Intl.supportedValuesOf('currency'));
  let section = calendarReturn ? 'Google Calendar' : sections[0][0], draft = workspaceSettings(settings);
  let currencyInput = '', sourceInput = '', error = '', feedback = '', previewType = 'Quotation';
  $: currencies = draft.currencies.split(',');
  $: dirty = JSON.stringify(draft) !== JSON.stringify(workspaceSettings(settings));

  $: examplePayment = previewType === 'Receipt' ? {type:'Deposit',amount:120,date:dateKey()} : null;
  $: example = {
    settings:draft,type:previewType,number:documentNumber(draft,previewType,documents.length),
    issued:dateKey(),expires:previewType === 'Quotation' && draft.validDays > 0 ? offset(draft.validDays) : '',
    guest:{name:'Alex Morgan'},property:'Garden House',payment:examplePayment,
    booking:{start:offset(7),end:offset(10),room:'Garden Suite',total:360,currency:currencies[0],payments:examplePayment ? [examplePayment] : []}
  };
  function select(name) { section = name; error = ''; feedback = ''; }
  function addCurrency() {
    const code = currencyInput.trim().toUpperCase();
    if (!currencyCodes.has(code)) { error = 'Enter a supported three-letter currency code, such as USD or ZAR.'; return; }
    draft.currencies = [...new Set([...currencies,code])].join(',');
    currencyInput = ''; error = '';
  }
  function removeCurrency(code) {
    if (currencies.length === 1) return;
    draft.currencies = currencies.filter(value => value !== code).join(',');
  }
  function addSource() {
    const source = sourceInput.trim();
    if (!source) return;
    if (!draft.sources.some(value => value.toLowerCase() === source.toLowerCase())) draft.sources = [...draft.sources,source];
    sourceInput = '';
  }
  function removeSource(source) {
    draft.sources = draft.sources.filter(value => value !== source);
    if (draft.defaultSource === source) draft.defaultSource = draft.sources[0];
  }
  async function save() {
    if (!draft.name?.trim()) { select('Business profile'); error = 'Enter a business name.'; return; }
    if (draft.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) { select('Business profile'); error = 'Enter a valid contact email.'; return; }
    if (!Number.isInteger(draft.stayNights) || draft.stayNights < 1 || draft.stayNights > 365 ||
        !Number.isInteger(draft.followupDays) || draft.followupDays < 0 || draft.followupDays > 365 ||
        !/^\d{2}:\d{2}$/.test(draft.checkIn) || !/^\d{2}:\d{2}$/.test(draft.checkOut)) {
      select('Booking defaults'); error = 'Enter both stay times and whole numbers within the limits shown.'; return;
    }
    if ((draft.logo && !/^https?:\/\/[^\s]+$/i.test(draft.logo)) ||
        [draft.quotePrefix,draft.receiptPrefix].some(prefix => !/^[a-z0-9]{0,10}$/i.test(prefix)) ||
        !Number.isInteger(draft.validDays) || draft.validDays < 0 || draft.validDays > 365) {
      select('Guest documents'); error = 'Use an HTTP or HTTPS logo URL, up to ten letters or digits per prefix, and 0–365 validity days.'; return;
    }
    draft = {...draft,name:draft.name.trim(),quotePrefix:draft.quotePrefix.toUpperCase(),receiptPrefix:draft.receiptPrefix.toUpperCase()};
    error = ''; feedback = '';
    if (!await onSave(draft)) error = 'Settings could not be saved. Your edits are still here.';
  }
  function reset() { draft = workspaceSettings(settings); error = ''; feedback = ''; }
</script>

<h1>Settings</h1>
<p class="subtitle">Manage the defaults your team uses for bookings and guest communications.</p>
<div class="settings-layout">
  <nav class="panel settings-nav" aria-label="Settings sections">
    {#each sections as [name,description]}
      <button type="button" aria-current={section === name ? 'true' : undefined} class:active={section === name} onclick={() => select(name)}><strong>{name}</strong><small>{description}</small></button>
    {/each}
  </nav>
  <div class="settings-body">
    <section class="panel">
      <div class="panelhead"><div><h2>{section}</h2><p>{sections.find(([name]) => name === section)[1]}</p></div></div>
      <div class="settings-fields">
        {#if section === 'Google Calendar'}
          <GoogleCalendar {workspaceId} workspaceName={settings.name} {calendarReturn} />
        {:else if section === 'Business profile'}
          <div class="fields">
            <label>Business name<input required maxlength="100" bind:value={draft.name}></label>
            <label>Guest contact email<input type="email" bind:value={draft.email} placeholder="reservations@example.com"></label>
            <label>Guest contact phone<input type="tel" bind:value={draft.phone}></label>
            <label>Business address<input bind:value={draft.address}></label>
          </div>
          <p class="field-note">Contact details appear on new quotations and receipts.</p>
        {:else if section === 'Booking defaults'}
          <div class="fields">
            <label>Check-in time<input type="time" required bind:value={draft.checkIn}></label>
            <label>Check-out time<input type="time" required bind:value={draft.checkOut}></label>
            <label>Default stay length<input type="number" min="1" max="365" bind:value={draft.stayNights}><small>1–365 nights</small></label>
            <label>Follow-up after<input type="number" min="0" max="365" bind:value={draft.followupDays}><small>0–365 days. Use 0 to leave the date blank.</small></label>
            <label>Default booking status<select bind:value={draft.defaultStatus}><option>Enquiry</option><option>Tentative</option><option>Confirmed</option></select></label>
            <label>Default booking source<select bind:value={draft.defaultSource}>{#each draft.sources as source}<option>{source}</option>{/each}</select></label>
          </div>
          <h3>Booking sources</h3><p class="field-note">Sources appear in the booking form and in Reports.</p>
          <div class="setting-tags">{#each draft.sources as source}<button disabled={draft.sources.length === 1} aria-label={'Remove booking source '+source} onclick={() => removeSource(source)}>{source} ×</button>{/each}</div>
          <form class="settings-add" onsubmit={event => {event.preventDefault();addSource();}}><label>New source<input maxlength="40" bind:value={sourceInput} placeholder="e.g. Booking.com"></label><button>Add source</button></form>
        {:else if section === 'Currencies'}
          <label class="settings-select">Default currency<select value={currencies[0]} onchange={event => {
            const code = event.currentTarget.value;
            draft.currencies = [code,...currencies.filter(value => value !== code)].join(',');
          }}>{#each currencies as code}<option>{code}</option>{/each}</select></label>
          <h3>Accepted currencies</h3><p class="field-note">New bookings start in the default currency. Reports total each currency separately.</p>
          <div class="setting-tags">{#each currencies as code}<button disabled={currencies.length === 1} aria-label={'Remove currency '+code} onclick={() => removeCurrency(code)}>{code} ×</button>{/each}</div>
          <form class="settings-add" onsubmit={event => {event.preventDefault();addCurrency();}}><label>Currency code<input maxlength="3" bind:value={currencyInput} placeholder="ZAR"></label><button>Add currency</button></form>
        {:else}
          <div class="settings-document-grid">
            <div class="fields">
              <label>Logo image URL<input type="url" bind:value={draft.logo}></label>
              <label>Accent color<input type="color" bind:value={draft.color}></label>
              <label>Template<select bind:value={draft.template}><option>Classic</option><option>Modern</option></select></label>
              <label>Quotation valid for<input type="number" min="0" max="365" bind:value={draft.validDays}><small>0–365 days. Use 0 to omit the expiry date.</small></label>
              <label>Quotation prefix<input maxlength="10" bind:value={draft.quotePrefix} placeholder="QTN"></label>
              <label>Receipt prefix<input maxlength="10" bind:value={draft.receiptPrefix} placeholder="RCP"></label>
              <label class="wide-field">Terms and footer<textarea rows="3" bind:value={draft.terms}></textarea></label>
            </div>
            <div>
              <label>Preview<select bind:value={previewType}><option>Quotation</option><option>Receipt</option></select></label>
              <div class="document-sample"><GuestDocument doc={example} compact /></div>
            </div>
          </div>
        {/if}
        {#if error}<p class="error" role="alert">{error}</p>{/if}
      </div>
      {#if section !== 'Google Calendar'}<div class="settings-footer">
        <span role="status">{dirty ? 'Unsaved changes' : feedback}</span>
        <div class="actions"><button disabled={!dirty} onclick={reset}>Discard changes</button><button class="primary" disabled={!dirty} onclick={save}>Save settings</button></div>
      </div>{/if}
    </section>
    {#if section === 'Guest documents'}
      <section class="panel">
        <div class="panelhead"><h2>Issued documents</h2></div>
        {#each [...documents].reverse() as doc}
          <div class="follow"><div><strong>{doc.type} {doc.number}</strong><small>{doc.guest.name} · {doc.issued}</small></div><button onclick={() => onPreview(doc)}>Open</button></div>
        {:else}<p class="empty">No issued documents yet.</p>{/each}
      </section>
    {/if}
  </div>
</div>
