<script>
  import { onMount, tick } from 'svelte';
  import { database, load, saveDatabase, seed, statuses, dateKey, offset, conflict, conflictingStays, changesBookingAllocation, bookingAlternatives, hasPastStayChange, inventory, occupancy } from '#lib/model.js';
  import {supabase} from '#lib/supabase.js';
  import {readCloudWorkspace,writeCloudWorkspace} from '#lib/cloud-workspace.js';
  import Brand from '#lib/Brand.svelte';
  import BookingGuest from '#lib/BookingGuest.svelte';
  import BookingDate from '#lib/BookingDate.svelte';
  import HeaderTools from '#lib/HeaderTools.svelte';
  import Timeline from '#lib/Timeline.svelte';
  import {notify,runProcess} from '#lib/feedback.js';
  import {goto} from '$app/navigation';
  import {endDemoSession} from '#lib/demo-session.js';
  import Reports from '#lib/Reports.svelte';
  import Settings from '#lib/Settings.svelte';
  import {workspaceSettings,bookingDefaults,documentNumber,documentFilename} from '#lib/settings.js';
  import Properties from '#lib/Properties.svelte';
  import Worklist from '#lib/Worklist.svelte';
  import Guests from '#lib/Guests.svelte';
  import Audit from '#lib/Audit.svelte';
  import Admin from '#lib/Admin.svelte';
  import {initials,guestDirectory,formatGuestRevenue} from '#lib/directory.js';
  import GuestDocument from '#lib/GuestDocument.svelte';


  let routeData;
  export {routeData as data};
  let ready = false;
  const emptyWorkspace = {settings:{name:'Workspace',currencies:'USD'},bookings:[],guests:[],properties:[],documents:[]};
  const navigation = [['Dashboard','◫'],['Bookings','≡'],['Calendar','▦'],['Properties','⌂'],['Guests','♙'],['Reports','▥'],['Settings','⚙'],['Audit','≡'],['Admin','◇']];
  let page = 'Dashboard', editor = '', error = '', draft = {}, documentPreview = null;
  let openDate = '', dismissedConflict = '';
  let newGuest = null, initialEditorState = '';
  let calendarStart = dateKey();
  let calendarScroll = 0, menuOpen = false, mainContent;
  const filterMemory = {};
  let propertyFilter = '', statusFilter = '';
  let calendarView = 'Timeline', bookingSearch = '', month = new Date(), roomFilter = '';
  let data, workspace, bookings, arrivals, filtered, days, selectedProperty;
  let spaces, forecast, occupiedToday, occupancyRate;
  $: spaces = inventory(data.properties);
  $: forecast = Array.from({length:7}, (_,i) => {
    const day = offset(i);
    return {day,booked:occupancy(spaces,bookings,day,true)};
  });
  $: occupiedToday = forecast[0].booked;
  $: occupancyRate = spaces.length ? Math.round(100 * occupiedToday / spaces.length) : 0;
  onMount(() => {
    async function initialize() {
      ready = await runProcess('Loading workspace',async () => {
        if (routeData.demo) load();
        else database.set(await readCloudWorkspace());
      },{join:true,error:'Could not load the workspace. Check the connection and database setup.'});
      if (ready && !routeData.demo && !$database.active && $database.isAdmin) page = 'Admin';
    }
    void initialize();
  });
  $: workspace = $database.workspaces[$database.active];
  $: data = workspace?.data ?? emptyWorkspace;
  $: preferences = workspaceSettings(data.settings);
  $: bookings = data.bookings;
  $: guestProfile = editor === 'guest' ? guestDirectory(data.guests.filter(g => g.id === draft.id),bookings,dateKey())[0] : null;
  $: arrivals = bookings.filter(b => b.status === 'Confirmed' && b.start >= dateKey()).sort((a,b) => a.start.localeCompare(b.start));
  $: filtered = bookings.filter(b => (!propertyFilter || b.property === propertyFilter) && (!statusFilter || b.status === statusFilter) && (!roomFilter || !b.room || b.room === roomFilter) && (!bookingSearch.trim() || [guestName(b.guest,data.guests),propertyName(b.property,data.properties),b.room,b.source].some(value => value?.toLowerCase().includes(bookingSearch.trim().toLowerCase()))));
  $: savedBooking = editor === 'booking' ? bookings.find(b => b.id === draft.id) : null;
  $: stayNights = draft.start && draft.end ? Math.max(0,(Date.parse(draft.end)-Date.parse(draft.start))/86400000) : 0;
  $: selectedProperty = data.properties.find(p => p.id === draft.property);
  $: overlaps = editor === 'booking' ? conflictingStays(bookings,draft) : [];
  $: availabilityConflict = overlaps.length > 0 && changesBookingAllocation(draft,savedBooking);
  $: alternatives = availabilityConflict ? bookingAlternatives(bookings,draft) : [];
  $: conflictKey = availabilityConflict ? [draft.property,draft.start,draft.end].join('|') : '';
  $: if (!conflictKey) dismissedConflict = '';
  $: alternateProperties = availabilityConflict ? availableProperties(data.properties,bookings,draft) : [];
  $: editorDirty = Boolean(editor && editorState(draft,newGuest) !== initialEditorState);
  $: days = calendarDays(month);

  const id = () => crypto.randomUUID();
  const money = (value, currency = 'USD') => new Intl.NumberFormat('en-US',{style:'currency',currency}).format(value);
  const guestName = (guest, list) => list.find(g => g.id === guest)?.name ?? 'Guest';
  const propertyName = (property, list) => list.find(p => p.id === property)?.name ?? 'Property';
  const paid = b => b.payments.reduce((sum,p) => sum+Math.round(p.amount*100),0)/100;
  const shortDate = v => new Date(v+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  function calendarDays(value) {
    const first = new Date(value.getFullYear(),value.getMonth(),1);
    return Array.from({length:42},(_,i) => offset(i-((first.getDay()+6)%7),first));
  }
  function persist(update) { return saveDatabase(update,routeData.demo ? undefined : writeCloudWorkspace); }
  async function mutate(key, value) {
    await persist(db => ({...db,workspaces:{...db.workspaces,[db.active]:{...workspace,data:{...data,[key]:value}}}}));
  }
  function availableProperties(properties, items, candidate) {
    return properties.filter(property => property.id !== candidate.property &&
      (property.mode !== 'Rooms' || property.rooms.length) &&
      !conflict(items,{...candidate,property:property.id}))
      .map(property => ({property,room:property.mode !== 'Whole unit' && property.rooms.includes(candidate.room)
        ? candidate.room : property.mode === 'Rooms' ? property.rooms[0] : ''}));
  }
  function useAvailabilityAlternative(changes) {
    draft = {...draft,...changes};
    error = '';
    openDate = '';
  }
  function dismissConflict(event) {
    event?.preventDefault();
    dismissedConflict = conflictKey;
  }
  function showModal(node) {
    const opener = document.activeElement;
    node.showModal();
    return {destroy() {
      node.close();
      if (opener?.isConnected) opener.focus({preventScroll:true});
    }};
  }
  function editorState(values, guest) {
    return JSON.stringify([values,guest]);
  }
  function mayDiscard() {
    return !editorDirty || window.confirm('Discard your unsaved changes?');
  }
  function closeEditor(event) {
    event?.preventDefault();
    if (!mayDiscard()) return false;
    editor = '';
    return true;
  }
  function signOut() {
    return runProcess('Signing out',async () => {
        if (routeData.demo) endDemoSession();
        else {
          const {error} = await supabase().auth.signOut({scope:'local'});
          if (error) throw error;
        }
        database.set({active:null,workspaces:{}});
        await goto('/sign-in',{replace:true});
    });
  }
  function beforeUnload(event) {
    if (!editorDirty) return;
    event.preventDefault();
    event.returnValue = '';
  }
  async function navigateFromMenu(next) {
    const wasOpen = menuOpen;
    menuOpen = false;
    navigate(next);
    if (wasOpen) {
      await tick();
      mainContent?.focus();
    }
  }
  function navigate(next) {
    if (next === page) return;
    filterMemory[page] = {bookingSearch,propertyFilter,roomFilter,statusFilter};
    ({bookingSearch = '',propertyFilter = '',roomFilter = '',statusFilter = ''} = filterMemory[next] ?? {});
    page = next;
  }
  function open(kind, item = {}) {
    if (editor && !mayDiscard()) return;
    error = ''; editor = kind; openDate = '';
    newGuest = kind === 'booking' && !data.guests.length ? {name:'',email:'',phone:''} : null;
    draft = kind === 'booking'
      ? {id:id(),guest:'',property:data.properties[0]?.id ?? '',room:'',...bookingDefaults(preferences,item),total:0,guestCount:1,payments:[],...item,paymentType:'None',paymentAmount:0,paymentDate:dateKey()}
      : {...item, id:item.id ?? id(), ...(kind === 'property' ? {roomText:item.rooms?.join(', ') ?? '',mode:item.mode ?? 'Both'} : {})};
    initialEditorState = editorState(draft,newGuest);
  }
  function upsert(list, item) { return list.some(x => x.id === item.id) ? list.map(x => x.id === item.id ? item : x) : [...list,item]; }
  async function submitEditor(event) {
    event.preventDefault();
    const operations = {
      booking:['Saving booking',saveBooking],
      property:['Saving property',saveProperty],
      payment:[draft.type === 'Refund' ? 'Recording refund' : 'Recording payment',savePayment],
      workspace:['Creating workspace',createWorkspace],
      guest:['Saving guest',saveGuest]
    };
    const [label,action] = operations[editor];
    error = '';
    const complete = await runProcess(label,async () => {
      try {
        await action();
      } catch (failure) {
        if (failure.code === '23P01') error = 'This property already has a confirmed booking for those dates.';
        else if (failure.code === 'STALE_WORKSPACE') error = failure.message;
        else throw failure;
      }
      if (error) {
        notify(error,'error');
        return false;
      }
    });
    if (!complete && !error && editor) error = 'The changes could not be saved. Please try again.';
  }
  function selectCheckIn(start) {
    const end = !savedBooking || draft.end <= start
      ? offset(stayNights || preferences.stayNights,new Date(start+'T12:00:00'))
      : draft.end;
    draft = {...draft,start,end};
    error = '';
  }
  async function saveBooking() {
    const {paymentType,paymentAmount,paymentDate,...b} = draft;
    if (!Number.isSafeInteger(b.guestCount) || b.guestCount < 1) return error = 'Enter a total of at least one guest.';
    const original = bookings.find(item => item.id === b.id);
    if (hasPastStayChange(b,original)) return error = 'New stay dates must be today or later.';
    if (newGuest && !newGuest.name.trim()) return error = 'Enter the guest name.';
    if ((!newGuest && !data.guests.some(g => g.id === b.guest)) || !selectedProperty || !b.start || !b.end || b.end <= b.start) return error = 'Choose a guest, property, and check-out after check-in.';
    if ((!b.room && selectedProperty.mode === 'Rooms') || (b.room && (selectedProperty.mode === 'Whole unit' || !selectedProperty.rooms.includes(b.room)))) return error = 'Choose a bookable space.';
    if (changesBookingAllocation(b,original) && conflict(bookings,b)) return error = 'This property already has a confirmed booking for those dates.';
    if (original?.payments.length && original.currency !== b.currency) return error = 'A booking with payments must keep its currency.';
    if (b.total < paid(b)) return error = 'The total must cover payments already recorded.';
    if (b.status === 'Confirmed' && paymentType !== 'None') {
      const balance = Math.round((b.total-paid(b))*100)/100;
      const amount = paymentType === 'Full payment' ? balance : paymentAmount;
      if (!paymentDate || !(amount > 0 && amount <= balance) || (paymentType === 'Deposit' && amount === balance)) return error = 'Enter a deposit below the outstanding balance, or select Full payment.';
      b.payments = [...b.payments,{id:id(),amount,date:paymentDate,type:paymentType}];
    }
    if (newGuest) {
      const guest = {...newGuest,id:id(),name:newGuest.name.trim()};
      b.guest = guest.id;
      await persist(db => {
        const tenant = db.workspaces[db.active];
        return {...db,workspaces:{...db.workspaces,[db.active]:{...tenant,data:{
          ...tenant.data,guests:[...tenant.data.guests,guest],bookings:upsert(tenant.data.bookings,b)
        }}}};
      });
    } else await mutate('bookings',upsert(bookings,b));
    editor = ''; notify('Booking saved.');
  }
  async function saveProperty() {
    const {roomText,...property} = draft;
    property.rooms = [...new Set(roomText.split(',').map(s => s.trim()).filter(Boolean))];
    if (property.mode !== 'Whole unit' && !property.rooms.length) return error = 'Add at least one room, or choose Whole unit.';
    if (bookings.some(b => b.property === property.id && b.status !== 'Cancelled' && (b.room ? property.mode === 'Whole unit' || !property.rooms.includes(b.room) : property.mode === 'Rooms'))) return error = 'Update existing bookings before removing a bookable space.';
    await mutate('properties',upsert(data.properties,property)); editor = ''; notify('Property saved.');
  }
  async function savePayment() {
    const booking = bookings.find(item => item.id === draft.id);
    const refund = draft.type === 'Refund';
    const limit = booking && (refund ? paid(booking) : Math.round((booking.total-paid(booking))*100)/100);
    if (!booking || !draft.date || !Number.isFinite(draft.amount) || draft.amount <= 0 || draft.amount > limit) {
      return error = refund ? 'Enter a refund amount up to the net amount paid.' : 'Enter a payment amount up to the outstanding balance.';
    }
    if (!refund && booking.status === 'Cancelled') return error = 'Payments cannot be recorded on a cancelled booking.';
    const transaction = {id:id(),amount:refund ? -draft.amount : draft.amount,date:draft.date,type:draft.type};
    await mutate('bookings',upsert(bookings,{...booking,payments:[...booking.payments,transaction]}));
    editor = '';
    notify(refund ? 'Refund recorded.' : 'Payment recorded.');
  }
  async function issue(booking, payment) {
    const type = payment ? 'Receipt' : 'Quotation';
    const existing = payment && data.documents.find(doc => doc.paymentId === payment.id);
    if (existing) { documentPreview = existing; return; }
    const doc = {number:documentNumber(preferences,type,data.documents.length),paymentId:payment?.id,type,issued:dateKey(),expires:!payment && preferences.validDays ? offset(preferences.validDays) : '',settings:{...preferences},
      booking:{...booking},payment,guest:{...data.guests.find(g => g.id === booking.guest)},property:propertyName(booking.property,data.properties)};
    await mutate('documents',[...data.documents,doc]); documentPreview = doc;
  }
  function activityRecord(action, name) {
    return {id:id(),action,workspace:name,at:new Date().toISOString()};
  }
  async function createWorkspace() {
    const name = draft.name.trim();
    if (!name) return error = 'Enter a workspace name.';
    const key = id(), clean = seed();
    const event = activityRecord('Workspace created',name);
    const tenant = {enabled:true,createdAt:event.at,data:{
      ...clean,bookings:[],guests:[],properties:[],
      settings:{...clean.settings,name,email:draft.email?.trim() ?? ''}
    }};
    await persist(db => ({...db,workspaces:{...db.workspaces,[key]:tenant},activity:[event,...(db.activity ?? [])]}));
    editor = ''; notify('Workspace created.');
  }
  function changeWorkspaceStatus(key) {
    const tenant = $database.workspaces[key];
    if (!tenant || key === $database.active) return;
    const name = tenant.data.settings.name;
    if (tenant.enabled && !window.confirm('Suspend '+name+'? It will be unavailable to open until restored.')) return;
    const event = activityRecord(tenant.enabled ? 'Workspace suspended' : 'Workspace restored',name);
    void runProcess(tenant.enabled ? 'Suspending workspace' : 'Restoring workspace',async () => {
      await persist(db => ({...db,workspaces:{...db.workspaces,[key]:{...tenant,enabled:!tenant.enabled}},activity:[event,...(db.activity ?? [])]}));
    },{success:event.action+'.'});
  }
  async function selectWorkspace(key) {
    if (!$database.workspaces[key]?.enabled || key === $database.active) return;
    await persist(db => ({...db,active:key}));
    navigate('Dashboard');
    for (const name of Object.keys(filterMemory)) delete filterMemory[name];
    calendarStart = dateKey(); month = new Date(); calendarScroll = 0;
  }
  async function saveGuest() {
    const name = draft.name.trim();
    if (!name) return error = 'Enter the guest name.';
    await mutate('guests',upsert(data.guests,{...draft,name}));
    editor = ''; notify('Guest saved.');
  }
</script>

<svelte:window onbeforeunload={beforeUnload} />
<svelte:head><title>{documentPreview ? documentFilename(documentPreview) : 'Staydesk | Accommodation operations'}</title><meta name="description" content="Manage accommodation bookings, guests, and payments." /></svelte:head>

<div class="shell">
  <aside>
    <div class="shell-brand"><Brand /></div>
    <div class="portfolio"><small>Current workspace</small><strong>{data.settings.name}</strong></div>
    <nav id="main-navigation" class:menu-open={menuOpen} aria-label="Main navigation">
      {#each navigation.filter(([name]) => name === 'Admin' ? (routeData.demo || $database.isAdmin) : ready && Boolean(workspace)) as [name,icon]}
        <button class:active={page === name} aria-current={page === name ? 'page' : undefined} onclick={() => navigateFromMenu(name)}><span aria-hidden="true">{icon}</span>{name}</button>
      {/each}

    </nav>
    <div class="sidefoot"><b>{initials(data.settings.name)}</b><span>{data.settings.name}<small>{routeData.demo ? 'Demo workspace' : 'Connected workspace'}</small></span></div>
  </aside>
  <main tabindex="-1" bind:this={mainContent}>
    <header class="top">
      <button class="mobile-menu" aria-expanded={menuOpen} aria-controls="mobile-navigation" onclick={() => menuOpen = !menuOpen}>{menuOpen ? 'Close menu' : 'Menu'}</button>
      <span><span class="mobile-brand"><Brand /></span><strong>{page === 'Admin' ? 'Platform' : data.settings.name}</strong> <i>/</i> {page}</span>
      <div class="top-actions">
        {#if ready && Object.values($database.workspaces).filter(tenant => tenant.enabled).length > 1}
          <label><span class="sr-only">Switch workspace</span><select value={$database.active ?? ''} onchange={event => {const key = event.currentTarget.value;runProcess('Opening workspace',() => selectWorkspace(key));}}>
            {#each Object.entries($database.workspaces).filter(([,tenant]) => tenant.enabled) as [key,tenant]}<option value={key}>{tenant.data.settings.name}</option>{/each}
          </select></label>
        {/if}
        {#if ready && workspace && page !== 'Admin'}<button class="primary header-booking" onclick={() => open('booking')}><span aria-hidden="true">＋</span><span>New booking</span></button>{/if}
        <HeaderTools showNotifications profile={{
          ...routeData.profile, demo:routeData.demo,
          name:routeData.demo ? 'Demo account' : routeData.profile?.name,
          role:routeData.demo ? 'Demo user' : !ready ? 'Loading…' : $database.isAdmin ? 'Platform administrator' : 'Operator',
          workspace:workspace && ready ? data.settings.name : 'No active workspace'
        }} onSignOut={signOut} />
      </div>
      <nav id="mobile-navigation" aria-label="Mobile navigation" hidden={!menuOpen}>
        {#each navigation.filter(([name]) => name === 'Admin' ? (routeData.demo || $database.isAdmin) : ready && Boolean(workspace)) as [name,icon]}
          <button class:active={page === name} aria-current={page === name ? 'page' : undefined} onclick={() => navigateFromMenu(name)}><span aria-hidden="true">{icon}</span>{name}</button>
        {/each}
      </nav>
    </header>
    <section class="content">
      {#if !ready}
        <h1>Workspace</h1><p>Loading workspace data. If loading fails, refresh to retry.</p>
      {:else if !workspace && !$database.isAdmin}
        <h1>No workspace assigned</h1><p>Ask your Staydesk administrator to add your account to a workspace.</p>
      {:else if page === 'Dashboard'}
        <div class="welcome"><div><h1>Booking dashboard</h1><p>See what’s coming up across your properties.</p></div><div class="today">{new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})}</div></div>
        <div class="metrics">
          {#each [['Upcoming arrivals',arrivals.length,'Confirmed stays','↘'],['Open enquiries',bookings.filter(b=>b.status==='Enquiry').length,'Awaiting confirmation','◌'],['Tentative bookings',bookings.filter(b=>b.status==='Tentative').length,'Does not block availability','◷'],['Properties',data.properties.length,'In your portfolio','⌂']] as [label,value,detail,icon]}
            <article><span class="metric-icon">{icon}</span><p>{label}</p><strong>{value}</strong><small>{detail}</small></article>
          {/each}
        </div>
        <Worklist {bookings} guests={data.guests} properties={data.properties} onOpen={b => open('booking',b)} />
        <div class="dashboard-grid analytics">
          <section class="panel"><div class="panelhead"><div><h2>Occupancy outlook</h2><p>Spaces blocked by confirmed stays over the next seven nights</p></div><button onclick={() => navigate('Calendar')}>Open calendar</button></div>
            <div class="forecast">{#each forecast as {day,booked}}<div class="forecast-day">
              <strong>{booked}<small> / {spaces.length}</small></strong>
              <div class="forecast-track" aria-hidden="true"><div style:height={(spaces.length ? 100*booked/spaces.length : 0)+'%'}></div></div>
              <small>{new Date(day+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short'})}</small>
            </div>{/each}</div>
          </section>
          <section class="panel occupancy-panel"><div class="panelhead"><div><h2>Availability tonight</h2><p>{shortDate(dateKey())}</p></div></div>
            <div class="occupancy-ring" style:--occupied={occupancyRate+'%'}><div><strong>{spaces.length ? occupancyRate+'%' : '—'}</strong><small>Reserved</small></div></div>
            <div class="occupancy-key"><span><b class="reserved-dot"></b>{occupiedToday} blocked</span><span><b></b>{spaces.length-occupiedToday} available</span></div>
          </section>
        </div>
      {:else if page === 'Bookings' || page === 'Calendar'}
        <h1>{page === 'Calendar' ? 'Booking calendar' : page}</h1><p class="subtitle">{page === 'Calendar' ? 'Check stay dates across your properties.' : 'Manage enquiries, reservations, payments, and documents.'}</p>
        <div class="toolbar">
          <label>Search<input type="search" placeholder="Guest, property, or room" bind:value={bookingSearch}></label>
          <label>Property<select bind:value={propertyFilter} onchange={() => roomFilter = ''}><option value="">All properties</option>{#each data.properties as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
          {#if propertyFilter}<label>Room<select bind:value={roomFilter}><option value="">All spaces</option>{#each data.properties.find(p=>p.id===propertyFilter)?.rooms ?? [] as room}<option>{room}</option>{/each}</select></label>{/if}<label>Status<select bind:value={statusFilter}><option value="">All statuses</option>{#each statuses as status}<option>{status}</option>{/each}</select></label>
          <button onclick={() => navigate(page === 'Calendar' ? 'Bookings' : 'Calendar')}>{page === 'Calendar' ? 'List view' : 'Calendar view'}</button>
        </div>
        {#if page === 'Calendar'}
          <div class="calendar-tools"><div class="view-switch" aria-label="Calendar view">{#each ['Timeline','Month'] as view}<button aria-pressed={calendarView === view} onclick={() => calendarView = view}>{view}</button>{/each}</div><div class="legend">{#each statuses as status}<span class="badge {status}">{status}</span>{/each}</div></div>
          {#if calendarView === 'Timeline'}
            <Timeline bind:start={calendarStart} bind:scrollLeft={calendarScroll} properties={data.properties.filter(p => !propertyFilter || p.id === propertyFilter)} availabilityBookings={bookings} bookings={filtered.filter(b => statusFilter || b.status !== 'Cancelled')} guests={data.guests} {roomFilter} onOpen={b => open('booking',b)} onCreate={values => open('booking',values)} />
          {:else}
          <section class="panel"><div class="panelhead"><h2>{month.toLocaleDateString('en-GB',{month:'long',year:'numeric'})}</h2><div class="actions"><button onclick={() => month = new Date(month.getFullYear(),month.getMonth()-1,1)}>Previous</button><button onclick={() => month = new Date()}>Today</button><button onclick={() => month = new Date(month.getFullYear(),month.getMonth()+1,1)}>Next</button></div></div>

          <div class="scroll"><div class="calendar">{#each ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'] as day}<strong>{day}</strong>{/each}
            {#each days as day}<div class:outside={Number(day.slice(5,7)) !== month.getMonth()+1}><time datetime={day}>{Number(day.slice(8))}</time>{#each filtered.filter(b => (statusFilter || b.status !== 'Cancelled') && b.start <= day && day < b.end) as b}<button class="badge {b.status}" title={propertyName(b.property,data.properties)} onclick={() => open('booking',b)}>{guestName(b.guest,data.guests)} · {b.status}</button>{/each}</div>{/each}
          </div></div></section>
          {/if}
        {:else}
          <div class="panel scroll"><table><thead><tr><th>Guest</th><th>Property / space</th><th>Stay</th><th>Status</th><th>Value / due</th><th>Actions</th></tr></thead><tbody>
          {#each filtered as b}<tr><td><strong>{guestName(b.guest,data.guests)}</strong><small>{b.guestCount ?? 1} {(b.guestCount ?? 1) === 1 ? 'guest' : 'guests'} · {b.source}</small></td><td>{propertyName(b.property,data.properties)}<small>{b.room || 'Whole unit'}</small></td><td>{shortDate(b.start)} – {shortDate(b.end)}</td><td><span class="badge {b.status}">{b.status}</span>{#if ['Enquiry','Tentative'].includes(b.status) && conflict(bookings,b)}<small>Property unavailable</small>{/if}</td><td>{money(b.total,b.currency)}<small>{money(b.total-paid(b),b.currency)} due</small></td><td><button onclick={() => open('booking',b)}>Details</button></td></tr>
          {:else}<tr><td colspan="6">No bookings match these filters.</td></tr>{/each}</tbody></table></div>
        {/if}
      {:else if page === 'Properties'}
        <Properties properties={data.properties} {bookings} defaultCurrency={preferences.currencies.split(',')[0]}
          onAdd={() => open('property')} onEdit={property => open('property',property)}
          onCalendar={property => {navigate('Calendar'); propertyFilter = property; roomFilter = ''; statusFilter = ''; bookingSearch = '';}} />
      {:else if page === 'Guests'}
        <Guests guests={data.guests} {bookings} onAdd={() => open('guest')} onEdit={guest => open('guest',guest)} onBook={guest => open('booking',{guest})} />
      {:else if page === 'Reports'}
        <Reports {bookings} properties={data.properties} defaultCurrency={data.settings.currencies.split(',')[0]} />
      {:else if page === 'Audit'}
        {#key $database.active}<Audit workspaceId={$database.active} workspaceName={data.settings.name} demo={routeData.demo} />{/key}
      {:else if page === 'Settings'}
        <Settings settings={data.settings} documents={data.documents} onSave={settings => runProcess('Saving settings',() => mutate('settings',settings),{success:'Settings saved.'})} onPreview={doc => documentPreview = doc} />
      {:else}
        <Admin invitesEnabled={!routeData.demo && $database.isAdmin} workspaces={$database.workspaces} active={$database.active} activity={$database.activity ?? []}
          onCreate={() => open('workspace')} onSwitch={key => runProcess('Opening workspace',() => selectWorkspace(key),{success:'Workspace opened.'})} onChangeStatus={changeWorkspaceStatus} />
            {/if}
    </section>
  </main>
</div>
{#if editor}
  <dialog class="dialog" class:booking-modal={editor === 'booking'} use:showModal oncancel={closeEditor} aria-labelledby="editor-title">
    <div class="dialog-head"><h2 id="editor-title">{editor === 'booking' ? (savedBooking ? 'Edit booking' : 'New booking') : editor === 'payment' ? (draft.type === 'Refund' ? 'Record refund' : 'Record payment') : editor === 'workspace' ? 'Create workspace' : editor === 'guest' ? 'Guest details' : 'Property details'}</h2><button onclick={() => closeEditor()} aria-label="Close">×</button></div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <form class:booking-form={editor === 'booking'} class:compact-editor={editor !== 'booking'} onsubmit={submitEditor}>
      {#if editor === 'booking'}
        <div class="booking-body">
          {#if !data.properties.length}<p class="error">Add a property before creating a booking. <button type="button" onclick={() => {if (closeEditor()) navigate('Properties');}}>Go to properties</button></p>{/if}
          <div class="booking-column">
          <section class="booking-section">
            <div class="booking-section-head"><h3>Stay</h3>{#if stayNights}<span>{stayNights} {stayNights === 1 ? 'night' : 'nights'}</span>{/if}</div>
            <div class="fields">
              <label>Property<select required bind:value={draft.property} onchange={() => draft.room = ''}><option value="">Select property</option>{#each data.properties as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
              <label>Space<select required={selectedProperty?.mode === 'Rooms'} bind:value={draft.room}><option value="">{selectedProperty?.mode === 'Rooms' ? 'Select room' : 'Whole unit'}</option>{#if selectedProperty?.mode !== 'Whole unit'}{#each selectedProperty?.rooms ?? [] as room}<option>{room}</option>{/each}{/if}</select></label>
              <div class="booking-dates">
                <BookingDate label="Check-in" value={draft.start} minimum={dateKey()} hint={'From '+preferences.checkIn}
                  expanded={openDate === 'start'} onToggle={() => openDate = openDate === 'start' ? '' : 'start'} onSelect={selectCheckIn} />
                <BookingDate label="Check-out" value={draft.end} minimum={draft.start >= dateKey() ? offset(1,new Date(draft.start+'T12:00:00')) : dateKey()} hint={'By '+preferences.checkOut}
                  expanded={openDate === 'end'} onToggle={() => openDate = openDate === 'end' ? '' : 'end'} onSelect={end => {draft.end = end;error = '';}} />
              </div>
            </div>
          </section>
          <section class="booking-section">
            <div class="booking-section-head"><h3>Guests</h3>
              {#if data.guests.length}<button type="button" class="quiet" onclick={() => newGuest = newGuest ? null : {name:'',email:'',phone:''}}>{newGuest ? 'Choose existing guest' : 'Add new guest'}</button>{/if}
            </div>
            {#if newGuest}
              <div class="fields"><label>Primary guest name<input required maxlength="100" bind:value={newGuest.name}></label><label>Total guests<input type="number" required min="1" step="1" bind:value={draft.guestCount}></label><label>Email (optional)<input type="email" bind:value={newGuest.email}></label><label>Phone (optional)<input type="tel" bind:value={newGuest.phone}></label></div>
            {:else}
              <div class="fields booking-guest-fields">
                <BookingGuest guests={data.guests} value={draft.guest} onSelect={guest => {draft.guest = guest;error = '';}} />
                <label>Total guests<input type="number" required min="1" step="1" bind:value={draft.guestCount}></label>
              </div>
            {/if}
          </section>
          </div>
          <div class="booking-column">
          <section class="booking-section">
            <div class="booking-section-head"><h3>Reservation</h3><span class="badge {draft.status}">{draft.status}</span></div>
            <div class="fields booking-reservation">
              <label>Status<select bind:value={draft.status}>{#each statuses as status}<option>{status}</option>{/each}</select></label>
              <label>Booking total<input type="number" min="0" step="0.01" required bind:value={draft.total}></label>
              <label>Currency<select disabled={Boolean(savedBooking?.payments.length)} bind:value={draft.currency}>{#each new Set([...data.settings.currencies.split(','),draft.currency]) as code}<option>{code}</option>{/each}</select></label>
            </div>
            <p class="booking-hint">{draft.status === 'Confirmed' ? 'A confirmed stay blocks the entire property.' : 'This status does not block the property.'}</p>
            {#if savedBooking && ['Enquiry','Tentative'].includes(draft.status)}
              <details class="booking-extra"><summary class="disclosure-trigger">Follow-up{#if draft.followup} · {shortDate(draft.followup)}{/if}</summary>
                <label>Follow-up date<input type="date" bind:value={draft.followup}></label>
              </details>
            {/if}
          </section>
        {#if availabilityConflict}
          <section class="conflict-panel" aria-label="Availability conflict">
            <h3>This property has a confirmed booking</h3>
            <p>Choose different dates or another property to save this booking.</p>
            <button type="button" onclick={() => dismissedConflict = ''}>View available options</button>
          </section>
        {/if}
        {#if draft.status === 'Confirmed'}
          <fieldset><legend>Payment at confirmation</legend><div class="fields">
            <label>Payment<select bind:value={draft.paymentType}><option value="None">No payment yet</option><option>Deposit</option><option>Full payment</option></select></label>
            {#if draft.paymentType !== 'None'}<label>Payment date<input type="date" required bind:value={draft.paymentDate}></label>{/if}
            {#if draft.paymentType === 'Deposit'}<label>Amount paid<input type="number" step="0.01" min="0.01" required bind:value={draft.paymentAmount}></label>{/if}
            {#if draft.paymentType === 'Full payment'}<p>{money(Math.max(0,(draft.total ?? 0)-paid(draft)),draft.currency)} due</p>{/if}
          </div></fieldset>
        {/if}
        {#each bookings.filter(b => b.id === draft.id) as saved}
          <details class="transactions booking-extra"><summary class="disclosure-trigger">Payments and documents</summary>
            <p>{money(paid(saved),saved.currency)} net paid · {money(saved.total-paid(saved),saved.currency)} outstanding</p>
            {#each saved.payments as p}
            <div class="follow"><span>{shortDate(p.date)} · {p.type} · {money(p.amount,saved.currency)}</span>{#if p.amount > 0}<button type="button" onclick={() => {if (closeEditor()) runProcess('Preparing receipt',() => issue(saved,p),{success:'Receipt ready.'});}}>Receipt</button>{/if}</div>
            {/each}
            <div class="actions"><button type="button" onclick={() => {if (closeEditor()) runProcess('Preparing quotation',() => issue(saved),{success:'Quotation ready.'});}}>Generate quotation</button>
              {#if saved.status !== 'Cancelled' && (saved.status === 'Confirmed' || saved.payments.length)}
                <button type="button" onclick={() => open('payment',{id:saved.id,type:'Payment',date:dateKey()})}>Record payment</button>
              {/if}
              <button type="button" disabled={paid(saved) <= 0} onclick={() => open('payment',{id:saved.id,type:'Refund',date:dateKey()})}>Record refund</button>
            </div>
          </details>
        {/each}
        </div>
        </div>
      {:else if editor === 'payment'}
        {@const booking = bookings.find(item => item.id === draft.id)}
        {#if draft.type === 'Refund' && booking}<p>Refundable amount: <strong>{money(paid(booking),booking.currency)}</strong></p>{/if}
        <label>{draft.type === 'Refund' ? 'Refund amount' : 'Payment amount'}<input type="number" step="0.01" min="0.01" max={draft.type === 'Refund' && booking ? paid(booking) : undefined} required bind:value={draft.amount}></label>
        <label>Date<input type="date" required bind:value={draft.date}></label>
      {:else}
        <label>{editor === 'workspace' ? 'Workspace name' : 'Name'}<input required maxlength="100" bind:value={draft.name}></label>
        {#if editor === 'property'}
          <label>Booking options<select bind:value={draft.mode}><option>Both</option><option>Whole unit</option><option>Rooms</option></select></label>
          <label>Rooms<input bind:value={draft.roomText} placeholder="Garden Room, Loft Suite"><small>Separate room names with commas.</small></label>
        {:else if editor === 'workspace'}
          <label>Guest contact email<input type="email" bind:value={draft.email} placeholder="reservations@example.com"></label>
          <p class="field-note">This contact appears on new guest documents for the workspace.</p>
        {:else if editor === 'guest'}
          <label>Email<input type="email" bind:value={draft.email}></label>
          <label>Phone<input type="tel" bind:value={draft.phone}></label>
          <label>Stay preferences and notes<textarea rows="3" maxlength="500" bind:value={draft.notes} placeholder="e.g. Prefers a ground-floor room"></textarea></label>
          {#if guestProfile}
            <section class="guest-insights" aria-label="Guest stay insights">
              <div class="guest-insight-metrics">
                <div><small>Confirmed bookings</small><strong>{guestProfile.confirmedCount}</strong></div>
                <div><small>Booked nights</small><strong>{guestProfile.nights}</strong></div>
                <div><small>Net revenue received</small>{#each guestProfile.netRevenue as [code,amount]}<strong>{formatGuestRevenue(amount,code)}</strong>{:else}<strong>No payments</strong>{/each}</div>
              </div>
              <div class="guest-favorites"><h3>Most-booked accommodation</h3>
                {#each guestProfile.favorites as favorite}<p><strong>{propertyName(favorite.property,data.properties)} · {favorite.room || 'Whole unit'}</strong> <small>{favorite.count} confirmed {favorite.count === 1 ? 'booking' : 'bookings'}</small></p>
                {:else}<p>No confirmed stays to show a preference yet.</p>{/each}
              </div>
            </section>
            <section class="transactions guest-history"><h3>Booking history</h3>
              {#each bookings.filter(b => b.guest === draft.id).sort((a,b) => b.start.localeCompare(a.start)) as b}
                <div class="follow"><div><strong>{propertyName(b.property,data.properties)} · {b.room || 'Whole unit'}</strong><small>{shortDate(b.start)}–{shortDate(b.end)} · {b.status}</small></div><button type="button" onclick={() => open('booking',b)}>Open booking</button></div>
              {:else}<p>No bookings for this guest yet.</p>{/each}
            </section>
          {/if}
        {/if}
      {/if}
      <div class="dialog-actions"><button type="button" class="secondary-action" onclick={() => closeEditor()}>Cancel</button><button class="primary save-action" disabled={availabilityConflict || (editor === 'booking' && !data.properties.length)}>{editor === 'booking' ? (savedBooking ? 'Save changes' : 'Create booking') : editor === 'payment' ? (draft.type === 'Refund' ? 'Record refund' : 'Record payment') : 'Save '+editor}</button></div>
    </form>
  </dialog>
{/if}

{#if conflictKey && dismissedConflict !== conflictKey}
  <dialog class="dialog availability-dialog" use:showModal oncancel={dismissConflict} aria-labelledby="availability-title" aria-describedby="availability-description">
    <div class="dialog-head"><h2 id="availability-title">Booking conflict</h2><button type="button" onclick={() => dismissConflict()} aria-label="Close warning">×</button></div>
    <p id="availability-description"><strong>{propertyName(draft.property,data.properties)}</strong> is unavailable for {shortDate(draft.start)}–{shortDate(draft.end)}. A confirmed stay blocks every room in the property.</p>
    <ul class="availability-stays">
      {#each overlaps as booking (booking.id)}
        <li>{booking.room || 'Whole unit'} · {shortDate(booking.start)}–{shortDate(booking.end)}</li>
      {/each}
    </ul>
    {#if alternatives.length}
      <h3>Nearby dates at this property</h3>
      <div class="actions">{#each alternatives as {start,end}}<button type="button" onclick={() => useAvailabilityAlternative({start,end})}>{shortDate(start)}–{shortDate(end)}</button>{/each}</div>
    {/if}
    {#if alternateProperties.length}
      <h3>Other properties on the same dates</h3>
      <div class="actions">{#each alternateProperties as {property,room} (property.id)}
        <button type="button" onclick={() => useAvailabilityAlternative({property:property.id,room})}>{property.name} · {room || 'Whole unit'}</button>
      {/each}</div>
    {/if}
    {#if !alternatives.length && !alternateProperties.length}<p>Try changing the dates or stay length.</p>{/if}
    <div class="dialog-actions"><button type="button" class="primary" onclick={() => dismissConflict()}>Keep editing</button></div>
  </dialog>
{/if}

{#if documentPreview}
  {@const doc = documentPreview}
  <dialog class="dialog document-overlay" use:showModal oncancel={() => documentPreview = null} aria-labelledby="document-title">
    <div class="dialog-head"><h2 id="document-title">Document preview</h2><button onclick={() => documentPreview = null} aria-label="Close preview">×</button></div>
    <GuestDocument {doc} printable />
    <div class="dialog-actions"><a class="button" href={'mailto:'+encodeURIComponent(doc.guest.email ?? '')+'?subject='+encodeURIComponent(doc.type+' '+doc.number+' from '+doc.settings.name)+'&body='+encodeURIComponent('Hello '+doc.guest.name+',\n\nPlease see the attached '+doc.type.toLowerCase()+'.')}>Open email draft</a><button class="primary" onclick={() => window.print()}>Print / Save PDF</button></div>
    <small>Save the PDF and attach it to the email draft.</small>
  </dialog>
{/if}
