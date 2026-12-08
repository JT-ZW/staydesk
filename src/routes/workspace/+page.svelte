<script>
  import { onMount, tick } from 'svelte';
  import { canCheckIn, resolveArrival, arrivalPaymentSummary, applyArrivalPayment, database, saveDatabase, seed, statuses, dateKey, offset, conflict, conflictingStays, changesBookingAllocation, bookingAlternatives, hasPastStayChange, inventory, occupancy } from '#lib/model.js';
  import {supabase} from '#lib/supabase.js';
  import {watchSession} from '#lib/session.js';
  import {readCloudWorkspace,writeCloudWorkspace} from '#lib/cloud-workspace.js';
  import Brand from '#lib/Brand.svelte';
  import BookingGuest from '#lib/BookingGuest.svelte';
  import BookingDate from '#lib/BookingDate.svelte';
  import HeaderTools from '#lib/HeaderTools.svelte';
  import DateCalendar from '#lib/DateCalendar.svelte';
  import Timeline from '#lib/Timeline.svelte';
  import {notificationNavigation,notify,runProcess} from '#lib/feedback.js';
  import {goto} from '$app/navigation';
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
  let ready = false, loadFailed = false;
  let leavingSession = false;
  let calendarReturn = '';
  const emptyWorkspace = {settings:{name:'Workspace',currencies:'USD'},bookings:[],guests:[],properties:[],documents:[]};
  const navigation = [['Dashboard','◫'],['Bookings','≡'],['Calendar','▦'],['Properties','⌂'],['Guests','♙'],['Reports','▥'],['Settings','⚙'],['Audit','≡'],['Admin','◇']];
  let page = 'Dashboard', editor = '', error = '', draft = {}, documentPreview = null;
  let reviewingArrivals = false, arrivalId = '', arrivalError = '', arrivalDates = {}, arrivalCharges = {};
  let openDate = '', dismissedConflict = '';
  let newGuest = null, initialEditorState = '';
  let calendarStart = dateKey();
  let calendarScroll = 0, menuOpen = false, mainContent;
  const filterMemory = {};
  let propertyFilter = '', statusFilter = '';
  let calendarView = 'Week', bookingSearch = '', roomFilter = '';
  let data, workspace, bookings, arrivals, filtered, selectedProperty;
  let spaces, forecast, occupiedToday, occupancyRate;
  $: spaces = inventory(data.properties);
  $: forecast = Array.from({length:7}, (_,i) => {
    const day = offset(i);
    return {day,booked:occupancy(spaces,bookings,day)};
  });
  $: occupiedToday = forecast[0].booked;
  $: occupancyRate = spaces.length ? Math.round(100 * occupiedToday / spaces.length) : 0;
  async function initialize() {
    loadFailed = false;
    ready = await runProcess('Loading workspace',async () => {
      const loaded = await readCloudWorkspace();
      if (leavingSession) return false;
      database.set(loaded);
    },{join:true,error:'Could not load the workspace. Check the connection and database setup.'});
    loadFailed = !ready;
    if (ready && !$database.active && $database.isAdmin) page = 'Admin';
    await tick();
    if (ready && overdueArrivals.length) reviewingArrivals = true;
  }
  onMount(() => {
    const url = new URL(window.location.href);
    const calendar = url.searchParams.get('calendar');
    if (['connected','failed','consent-denied','authorization-expired','token-exchange','calendar-permission','calendar-account','api-disabled','calendar-create','connection-storage'].includes(calendar)) {
      calendarReturn = calendar;
      page = 'Settings';
      url.searchParams.delete('calendar');
      void goto(url,{state:{},shallow:true,replace:true});
    }
    void initialize();
    notificationNavigation.set(openNotificationPage);
    const stopSession = watchSession(routeData.expiresAt,expireSession);
    return () => {stopSession(); notificationNavigation.set(null);};
  });
  $: workspace = $database.workspaces[$database.active];
  $: data = workspace?.data ?? emptyWorkspace;
  $: preferences = workspaceSettings(data.settings);
  $: bookings = data.bookings;
  $: overdueArrivals = bookings.filter(b => canCheckIn(b) && b.start < dateKey())
    .sort((a,b) => a.start.localeCompare(b.start));
  $: arrivalReview = arrivalId ? bookings.filter(b => b.id === arrivalId && canCheckIn(b)) : overdueArrivals;
  $: guestProfile = editor === 'guest' ? guestDirectory(data.guests.filter(g => g.id === draft.id),bookings,dateKey())[0] : null;
  $: arrivals = bookings.filter(b => b.status === 'Confirmed' && b.start >= dateKey()).sort((a,b) => a.start.localeCompare(b.start));
  $: filtered = bookings.filter(b => (!propertyFilter || b.property === propertyFilter) && (!statusFilter || b.status === statusFilter) && (!roomFilter || !b.room || b.room === roomFilter) && (!bookingSearch.trim() || [guestName(b.guest,data.guests),propertyName(b.property,data.properties),b.room,b.source].some(value => value?.toLowerCase().includes(bookingSearch.trim().toLowerCase()))));
  $: savedBooking = editor === 'booking' ? bookings.find(b => b.id === draft.id) : null;
  $: stayNights = draft.start && draft.end ? Math.max(0,(Date.parse(draft.end)-Date.parse(draft.start))/86400000) : 0;
  $: selectedProperty = data.properties.find(p => p.id === draft.property);
  $: overlaps = editor === 'booking' ? conflictingStays(bookings,draft) : [];
  $: availabilityConflict = overlaps.length > 0 && changesBookingAllocation(draft,savedBooking);
  $: alternatives = availabilityConflict ? bookingAlternatives(bookings,draft) : [];
  $: conflictKey = availabilityConflict ? JSON.stringify([draft.property,draft.room,draft.start,draft.end]) : '';
  $: if (!conflictKey) dismissedConflict = '';
  $: alternateProperties = availabilityConflict ? availableProperties(data.properties,bookings,draft) : [];
  $: alternateRooms = availabilityConflict && selectedProperty?.mode !== 'Whole unit'
    ? (selectedProperty?.rooms ?? []).filter(room => room !== draft.room && !conflict(bookings,{...draft,room})) : [];
  $: editorDirty = Boolean(editor && editorState(draft,newGuest) !== initialEditorState);

  const id = () => crypto.randomUUID();
  const money = (value, currency = 'USD') => new Intl.NumberFormat('en-US',{style:'currency',currency}).format(value);
  const guestName = (guest, list) => list.find(g => g.id === guest)?.name ?? 'Guest';
  const propertyName = (property, list) => list.find(p => p.id === property)?.name ?? 'Property';
  const paid = b => b.payments.reduce((sum,p) => sum+Math.round(p.amount*100),0)/100;
  const shortDate = v => new Date(v+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  function persist(update) { return saveDatabase(update,writeCloudWorkspace); }
  async function mutate(key, value) {
    await persist(db => ({...db,workspaces:{...db.workspaces,[db.active]:{...workspace,data:{...data,[key]:value}}}}));
  }
  function availableProperties(properties, items, candidate) {
    return properties.filter(property => property.id !== candidate.property).flatMap(property => {
      const roomOptions = property.mode === 'Whole unit' ? [''] : [
        ...(property.mode === 'Rooms' ? [] : ['']), ...property.rooms
      ];
      const preferredRoom = roomOptions.includes(candidate.room) && !conflict(items,{...candidate,property:property.id,room:candidate.room})
        ? candidate.room : roomOptions.find(room => !conflict(items,{...candidate,property:property.id,room}));
      return preferredRoom === undefined ? [] : [{property,room:preferredRoom}];
    });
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
        const {error:sessionError} = await supabase().rpc('staydesk_end_session');
        if (sessionError) throw sessionError;
        leavingSession = true;
        clearWorkspace();
        const {error} = await supabase().auth.signOut({scope:'local'});
        await goto('/sign-in',{replace:true});
        if (error) throw error;
    });
  }
  function clearWorkspace() {
    ready = false;
    editor = '';
    reviewingArrivals = false;
    documentPreview = null;
    database.set({active:null,workspaces:{}});
  }
  function expireSession() {
    if (leavingSession) return;
    leavingSession = true;
    clearWorkspace();
    void supabase().auth.signOut({scope:'local'}).catch(() => {});
    void goto('/sign-in?session=expired',{replace:true});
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
  function openNotificationPage(next) {
    if (!ready || !navigation.some(([name]) => name === next)) return false;
    if (next === 'Admin' ? !$database.isAdmin : !workspace) return false;
    if (editor && !closeEditor()) return false;
    menuOpen = false;
    navigate(next);
    void tick().then(() => {
      mainContent?.focus({preventScroll:true});
      window.scrollTo(0,0);
    });
    return true;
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
  function reviewArrival(booking) {
    if (!canCheckIn(booking)) return;
    arrivalId = booking.id;
    arrivalError = '';
    arrivalDates = {};
    arrivalCharges = {};
    reviewingArrivals = true;
  }
  function closeArrivalReview(event) {
    event?.preventDefault();
    reviewingArrivals = false;
    arrivalId = '';
    arrivalError = '';
    arrivalDates = {};
    arrivalCharges = {};
  }
  async function recordArrival(booking, noShow = false, payment = null) {
    if (noShow && !window.confirm('Cancel this booking as a no-show? Its payments and refunds will stay on record.')) return;
    const today = dateKey();
    arrivalError = '';
    await runProcess(noShow ? 'Recording no-show' : 'Checking in guest',async () => {
      const saved = bookings.find(item => item.id === booking.id);
      let updated;
      try {
        if (!saved) throw new Error('This booking no longer exists.');
        updated = resolveArrival(saved,noShow ? null : arrivalDates[saved.id] ?? saved.start,today,routeData.profile?.email ?? null);
        if (!noShow) updated = applyArrivalPayment(updated,payment.total,payment.amount,today,id());
      } catch (failure) {
        arrivalError = failure.message;
        return false;
      }
      try {
        await mutate('bookings',upsert(bookings,updated));
      } catch (failure) {
        arrivalError = failure.code === 'STALE_WORKSPACE' ? failure.message : 'Could not save the arrival decision. Please try again.';
        return false;
      }
      await tick();
      if (!arrivalReview.length) closeArrivalReview();
      notify(noShow ? 'No-show recorded.' : 'Guest checked in.','success','Bookings');
    });
  }
  function submitArrival(event, booking) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void recordArrival(booking,false,{
      total:Number(fields.get('arrival-total') ?? booking.total),
      amount:Number(fields.get('arrival-payment') ?? 0)
    });
  }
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
        if (failure.code === '23P01') error = 'The selected space overlaps a confirmed booking for those dates.';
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
    if (b.status !== 'Cancelled' && original?.cancellationReason === 'No-show') {
      delete b.cancellationReason;
      delete b.noShow;
    }
    if (hasPastStayChange(b,original)) return error = 'New stay dates must be today or later.';
    if (newGuest && !newGuest.name.trim()) return error = 'Enter the guest name.';
    if ((!newGuest && !data.guests.some(g => g.id === b.guest)) || !selectedProperty || !b.start || !b.end || b.end <= b.start) return error = 'Choose a guest, property, and check-out after check-in.';
    if ((!b.room && selectedProperty.mode === 'Rooms') || (b.room && (selectedProperty.mode === 'Whole unit' || !selectedProperty.rooms.includes(b.room)))) return error = 'Choose a bookable space.';
    if (changesBookingAllocation(b,original) && conflict(bookings,b)) return error = 'The selected space overlaps a confirmed booking for those dates.';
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
  async function deleteBooking() {
    const booking = savedBooking;
    if (!booking) return;
    const guest = guestName(booking.guest,data.guests);
    const dates = shortDate(booking.start)+' – '+shortDate(booking.end);
    const paymentNote = booking.payments?.length ? ' Its recorded payments and refunds will be removed from reports. Issued documents will remain.' : '';
    if (!window.confirm(`Permanently delete the booking for ${guest} (${dates})? Unsaved changes will be discarded.${paymentNote}`)) return;
    error = '';
    await runProcess('Deleting booking',async () => {
      try {
        await mutate('bookings',bookings.filter(item => item.id !== booking.id));
      } catch (failure) {
        if (failure.code !== 'STALE_WORKSPACE') throw failure;
        error = failure.message;
        notify(error,'error');
        return false;
      }
      editor = '';
    },{success:'Booking deleted.',error:'Could not delete the booking. Please try again.'});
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
    calendarStart = dateKey(); calendarScroll = 0;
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
      {#each navigation.filter(([name]) => name === 'Admin' ? $database.isAdmin : ready && Boolean(workspace)) as [name,icon]}
        <button class:active={page === name} aria-current={page === name ? 'page' : undefined} onclick={() => navigateFromMenu(name)}><span aria-hidden="true">{icon}</span>{name}</button>
      {/each}

    </nav>
    <div class="sidefoot"><b>{initials(data.settings.name)}</b><span>{data.settings.name}<small>Connected workspace</small></span></div>
  </aside>
  <main tabindex="-1" bind:this={mainContent}>
    <header class="top">
      <button type="button" class="mobile-menu icon-control" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
        aria-expanded={menuOpen} aria-controls="mobile-navigation" onclick={() => menuOpen = !menuOpen}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={menuOpen ? 'M6 6l12 12M18 6L6 18' : 'M4 6h16M4 12h16M4 18h16'}/>
        </svg>
      </button>
      <span class="mobile-brand"><Brand /></span>
      <span class="workspace-context"><strong title={page === 'Admin' ? 'Platform' : data.settings.name}>{page === 'Admin' ? 'Platform' : data.settings.name}</strong><i aria-hidden="true">/</i><span>{page}</span></span>
      <div class="top-actions">
        {#if ready && Object.values($database.workspaces).filter(tenant => tenant.enabled).length > 1}
          <label><span class="sr-only">Switch workspace</span><select value={$database.active ?? ''} onchange={event => {const key = event.currentTarget.value;runProcess('Opening workspace',() => selectWorkspace(key));}}>
            {#each Object.entries($database.workspaces).filter(([,tenant]) => tenant.enabled) as [key,tenant]}<option value={key}>{tenant.data.settings.name}</option>{/each}
          </select></label>
        {/if}
        {#if ready && workspace && page !== 'Admin'}<button class="primary header-booking" onclick={() => open('booking')}><span aria-hidden="true">＋</span><span>New booking</span></button>{/if}
        <HeaderTools showNotifications profile={{
          ...routeData.profile,
          role:!ready ? 'Loading…' : $database.isAdmin ? 'Platform administrator' : 'Operator',
          workspace:workspace && ready ? data.settings.name : 'No active workspace'
        }} onSignOut={signOut} />
      </div>
      <nav id="mobile-navigation" aria-label="Mobile navigation" hidden={!menuOpen}>
        {#each navigation.filter(([name]) => name === 'Admin' ? $database.isAdmin : ready && Boolean(workspace)) as [name,icon]}
          <button class:active={page === name} aria-current={page === name ? 'page' : undefined} onclick={() => navigateFromMenu(name)}><span aria-hidden="true">{icon}</span>{name}</button>
        {/each}
      </nav>
    </header>
    <section class="content">
      {#if !ready}
        <h1>Workspace</h1>
        {#if loadFailed}
          <p class="error" role="alert">Could not load the workspace. Check your connection and try again.</p>
          <button type="button" onclick={initialize}>Retry loading workspace</button>
        {:else}
          <p role="status">Loading workspace data.</p>
        {/if}
      {:else if !workspace && !$database.isAdmin}
        <h1>No workspace assigned</h1><p>Ask your Staydesk administrator to add your account to a workspace.</p>
      {:else if page === 'Dashboard'}
        <div class="welcome"><div><h1>Booking dashboard</h1><p>See what’s coming up across your properties.</p></div><div class="today">{new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})}</div></div>
        <div class="metrics">
          {#each [['Upcoming arrivals',arrivals.length,'Confirmed stays','↘'],['Open enquiries',bookings.filter(b=>b.status==='Enquiry').length,'Awaiting confirmation','◌'],['Tentative bookings',bookings.filter(b=>b.status==='Tentative').length,'Does not block availability','◷'],['Properties',data.properties.length,'In your portfolio','⌂']] as [label,value,detail,icon]}
            <article><span class="metric-icon">{icon}</span><p>{label}</p><strong>{value}</strong><small>{detail}</small></article>
          {/each}
        </div>
        <Worklist {bookings} guests={data.guests} properties={data.properties} onOpen={b => open('booking',b)} onCheckIn={reviewArrival} onReview={reviewArrival} />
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
        <div class="toolbar" class:calendar-filters={page === 'Calendar'}>
          <label>Search<input type="search" placeholder={page === 'Calendar' ? 'Search bookings' : 'Guest, property, or room'} bind:value={bookingSearch}></label>
          <label>Property<select bind:value={propertyFilter} onchange={() => roomFilter = ''}><option value="">All properties</option>{#each data.properties as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
          {#if propertyFilter}<label>Room<select bind:value={roomFilter}><option value="">All spaces</option>{#each data.properties.find(p=>p.id===propertyFilter)?.rooms ?? [] as room}<option>{room}</option>{/each}</select></label>{/if}<label>Status<select bind:value={statusFilter}><option value="">All statuses</option>{#each statuses as status}<option>{status}</option>{/each}</select></label>
          <button onclick={() => navigate(page === 'Calendar' ? 'Bookings' : 'Calendar')}>{page === 'Calendar' ? 'List view' : 'Calendar view'}</button>
        </div>
        {#if page === 'Calendar'}
          {@const calendarProperties = data.properties.filter(p => !propertyFilter || p.id === propertyFilter)}
          {@const calendarBookings = filtered.filter(b => statusFilter || b.status !== 'Cancelled')}
          <div class="calendar-tools">
            <div class="view-switch" aria-label="Calendar view">
              {#each ['Week','Month'] as view}<button aria-pressed={calendarView === view} onclick={() => calendarView = view}>{view}</button>{/each}
            </div>
            <div class="legend">{#each statuses as status}<span class="badge {status}">{status}</span>{/each}</div>
          </div>
          <div class="calendar-layout">
            {#if calendarView === 'Week'}
              <div class="calendar-timeline">
                <Timeline bind:start={calendarStart} bind:scrollLeft={calendarScroll} properties={calendarProperties} availabilityBookings={bookings} bookings={calendarBookings} guests={data.guests} {roomFilter} onOpen={b => open('booking',b)} onCreate={values => open('booking',values)} />
              </div>
            {/if}
            <div class:compact-week={calendarView === 'Week'}>
              <DateCalendar view={calendarView} bind:selected={calendarStart} properties={calendarProperties} availabilityBookings={bookings} bookings={calendarBookings} guests={data.guests} {roomFilter} onOpen={b => open('booking',b)} onCreate={values => open('booking',values)} />
            </div>
          </div>
        {:else}
          <div class="panel scroll"><table><thead><tr><th>Guest</th><th>Property / space</th><th>Stay</th><th>Status</th><th>Value / due</th><th>Actions</th></tr></thead><tbody>
          {#each filtered as b}<tr><td><strong>{guestName(b.guest,data.guests)}</strong><small>{b.guestCount ?? 1} {(b.guestCount ?? 1) === 1 ? 'guest' : 'guests'} · {b.source}</small></td><td>{propertyName(b.property,data.properties)}<small>{b.room || 'Whole unit'}</small></td><td>{shortDate(b.start)} – {shortDate(b.end)}</td><td><span class="badge {b.status}">{b.status}</span>{#if b.status === 'Confirmed' && b.checkIn} <span class="badge Enquiry" title={'Arrived ' + shortDate(b.checkIn.arrivedOn) + (b.checkIn.actor ? ' | Recorded by ' + b.checkIn.actor : '')}>Checked in</span>{:else if b.cancellationReason === 'No-show'} <span class="badge Cancelled">No-show</span>{/if}{#if b.updatedAt} <span class="badge booking-updated" title={new Date(b.updatedAt).toLocaleString()}>Updated</span>{/if}{#if ['Enquiry','Tentative'].includes(b.status) && conflict(bookings,b)}<small>Selected space unavailable</small>{/if}</td><td>{money(b.total,b.currency)}<small>{money(b.total-paid(b),b.currency)} due</small></td><td><div class="actions">{#if canCheckIn(b)}<button onclick={() => reviewArrival(b)}>Check in</button>{/if}<button onclick={() => open('booking',b)}>Details</button></div></td></tr>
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
        {#key $database.active}<Audit workspaceId={$database.active} workspaceName={data.settings.name} />{/key}
      {:else if page === 'Settings'}
        <Settings settings={data.settings} documents={data.documents} workspaceId={$database.active} {calendarReturn} onSave={settings => runProcess('Saving settings',() => mutate('settings',settings),{success:'Settings saved.'})} onPreview={doc => documentPreview = doc} />
      {:else}
        <Admin invitesEnabled={$database.isAdmin} workspaces={$database.workspaces} active={$database.active} activity={$database.activity ?? []}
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
                <BookingDate label="Check-out" value={draft.end} minimum={draft.start >= dateKey() ? offset(1,new Date(draft.start+'T12:00:00')) : dateKey()} hint={'By '+preferences.checkOut+' · checkout day is available for arrivals'}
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
            <p class="booking-hint">{draft.status === 'Confirmed' ? (draft.room ? 'This booking reserves the selected room.' : 'This booking reserves the whole unit and all its rooms.') : 'This status does not reserve the selected space.'}</p>
            {#if savedBooking && ['Enquiry','Tentative'].includes(draft.status)}
              <details class="booking-extra"><summary class="disclosure-trigger">Follow-up{#if draft.followup} · {shortDate(draft.followup)}{/if}</summary>
                <label>Follow-up date<input type="date" bind:value={draft.followup}></label>
              </details>
            {/if}
          </section>
        {#if availabilityConflict}
          <section class="conflict-panel" aria-label="Availability conflict">
            <h3>The selected space overlaps a confirmed booking</h3>
            <p>Choose an available room, different dates, or another property.</p>
            <button type="button" onclick={() => dismissedConflict = ''}>View available options</button>
          </section>
        {/if}
        {#if draft.status === 'Confirmed'}
          <fieldset><legend>Payment at confirmation (optional)</legend><div class="fields">
            <label>Payment<select bind:value={draft.paymentType}><option value="None">{savedBooking ? 'No new payment' : 'Payment upon arrival'}</option><option>Deposit</option><option>Full payment</option></select></label>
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
      <div class="dialog-actions">{#if savedBooking}<button type="button" class="delete-booking" onclick={deleteBooking}>Delete booking</button>{/if}<button type="button" class="secondary-action" onclick={() => closeEditor()}>Cancel</button><button class="primary save-action" disabled={availabilityConflict || (editor === 'booking' && !data.properties.length)}>{editor === 'booking' ? (savedBooking ? 'Save changes' : 'Create booking') : editor === 'payment' ? (draft.type === 'Refund' ? 'Record refund' : 'Record payment') : 'Save '+editor}</button></div>
    </form>
  </dialog>
{/if}

{#if conflictKey && dismissedConflict !== conflictKey}
  <dialog class="dialog availability-dialog" use:showModal oncancel={dismissConflict} aria-labelledby="availability-title" aria-describedby="availability-description">
    <div class="dialog-head"><h2 id="availability-title">Booking conflict</h2><button type="button" onclick={() => dismissConflict()} aria-label="Close warning">×</button></div>
    <p id="availability-description"><strong>{draft.room || 'Whole unit'} at {propertyName(draft.property,data.properties)}</strong> overlaps a confirmed stay for {shortDate(draft.start)}–{shortDate(draft.end)}.</p>
    <ul class="availability-stays">
      {#each overlaps as booking (booking.id)}
        <li>{booking.room || 'Whole unit'} · {shortDate(booking.start)}–{shortDate(booking.end)}</li>
      {/each}
    </ul>
    {#if alternateRooms.length}
      <h3>Available rooms for these dates</h3>
      <div class="actions">{#each alternateRooms as room}<button type="button" onclick={() => useAvailabilityAlternative({room})}>{room}</button>{/each}</div>
    {/if}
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
    {#if !alternatives.length && !alternateProperties.length && !alternateRooms.length}<p>Try changing the dates or stay length.</p>{/if}
    <div class="dialog-actions"><button type="button" class="primary" onclick={() => dismissConflict()}>Keep editing</button></div>
  </dialog>
{/if}

{#if reviewingArrivals}
  <dialog class="dialog arrival-review" use:showModal oncancel={closeArrivalReview} aria-labelledby="arrival-review-title">
    <div class="dialog-head">
      <h2 id="arrival-review-title">{arrivalId ? 'Check in guest' : 'Review missed arrivals'}</h2>
      <button type="button" aria-label="Close arrival review" onclick={() => closeArrivalReview()}>&times;</button>
    </div>
    <p>{arrivalId ? 'Confirm the date the guest arrived.' : 'These confirmed bookings were due to arrive before today. Confirm whether each guest arrived.'}</p>
    {#if arrivalError}<p class="error" role="alert">{arrivalError}</p>{/if}
    {#each arrivalReview as booking (booking.id)}
      {@const summary = arrivalPaymentSummary(booking)}
      {@const balance = Math.max(0,Math.round((arrivalCharges[booking.id] ?? booking.total)*100)-summary.paid)/100}
      <form class="arrival-review-row" onsubmit={event => submitArrival(event,booking)}>
        <div>
          <strong>{guestName(booking.guest,data.guests)}</strong>
          <small>{propertyName(booking.property,data.properties)} &middot; {booking.room || 'Whole unit'}</small>
          <small>{shortDate(booking.start)} &ndash; {shortDate(booking.end)}</small>
        </div>
        <label>Actual arrival date
          <input type="date" required min={booking.start}
            max={booking.end <= dateKey() ? offset(-1,new Date(booking.end+'T12:00:00')) : dateKey()}
            value={arrivalDates[booking.id] ?? booking.start}
            onchange={event => {arrivalDates = {...arrivalDates,[booking.id]:event.currentTarget.value};}}>
        </label>
        <fieldset class="arrival-payment">
          <legend>Confirm charges</legend>
          <p>{!summary.balance ? (summary.paid > 0 ? 'Prepaid in full' : 'No payment due') : summary.paid > 0 ? 'Partially prepaid' : 'Payment upon arrival'}</p>
          <dl class="arrival-payment-summary">
            <div><dt>Booked total</dt><dd>{money(booking.total,booking.currency)}</dd></div>
            <div><dt>Already paid (net)</dt><dd>{money(summary.paid/100,booking.currency)}</dd></div>
            <div><dt>Balance due</dt><dd>{money(balance,booking.currency)}</dd></div>
          </dl>
          {#if summary.balance}
            <div class="fields">
              <label>Final booking total
                <input type="number" name="arrival-total" step="0.01" min={Math.max(0,summary.paid/100)} required
                  value={arrivalCharges[booking.id] ?? booking.total}
                  oninput={event => {arrivalCharges = {...arrivalCharges,[booking.id]:event.currentTarget.valueAsNumber};}}>
              </label>
              <label>Payment received today (optional)
                <input type="number" name="arrival-payment" step="0.01" min="0" max={Number.isFinite(balance) ? balance : undefined} placeholder="0.00">
              </label>
            </div>
          {/if}
        </fieldset>
        <div class="actions">
          <button type="submit" class="primary">{arrivalId ? 'Confirm check-in' : 'Guest arrived'}</button>
          {#if booking.start < dateKey()}
            <button type="button" onclick={() => recordArrival(booking,true)}>Guest didn&apos;t arrive</button>
          {/if}
        </div>
      </form>
    {/each}
    <div class="dialog-actions"><button type="button" onclick={() => closeArrivalReview()}>{arrivalId ? 'Back' : 'Review later'}</button></div>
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
