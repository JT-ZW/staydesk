<script>
  import {onMount} from 'svelte';
  import {history,markAllRead,notificationDestination,openNotification,restoreHistory} from '#lib/feedback.js';
  export let showNotifications = false, profile = null, onSignOut = undefined;

  let open = '', controls, bellButton, themeButton, profileButton, mode = 'system', systemDark = false, media;
  const modes = ['light','dark','system'];
  const labels = {light:'Light',dark:'Dark',system:'System'};
  const time = at => new Date(at).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});
  $: unread = $history.filter(item => !item.read).length;

  onMount(() => {
    media = matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {systemDark = media.matches;applyTheme();};
    const saved = document.documentElement.dataset.themeMode;
    if (modes.includes(saved)) mode = saved;
    sync();
    media.addEventListener('change',sync);
    restoreHistory();
    return () => media.removeEventListener('change',sync);
  });
  function applyTheme() {
    const root = document.documentElement;
    root.dataset.themeMode = mode;
    root.dataset.theme = mode === 'dark' || (mode === 'system' && systemDark) ? 'dark' : 'light';
  }
  function choose(value) {
    mode = value;
    applyTheme();
    try { localStorage.setItem('staydesk-theme',mode); } catch {}
    open = '';
    themeButton.focus();
  }
  function outside(event) {
    if (open && !controls?.contains(event.target)) open = '';
  }
  function escape(event) {
    if (event.key !== 'Escape' || !open) return;
    (open === 'theme' ? themeButton : open === 'profile' ? profileButton : bellButton)?.focus();
    open = '';
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={escape} />
<div class="header-tools" bind:this={controls}>
  {#if showNotifications}
    <div class="header-control">
      <button class="icon-control" bind:this={bellButton} aria-label={unread ? 'Notifications, '+unread+' unread' : 'Notifications'} aria-expanded={open === 'notifications'} aria-controls="notification-history" onclick={() => open = open === 'notifications' ? '' : 'notifications'}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
        {#if unread}<span class="notification-count" aria-hidden="true">{unread}</span>{/if}
      </button>
      <section id="notification-history" class="panel header-popover notification-popover" aria-label="Recent notifications" hidden={open !== 'notifications'}>
        <header><h2>Notifications</h2>{#if unread}<button onclick={markAllRead}>Mark all read</button>{/if}</header>
        {#if $history.length}
          <ul>
            {#each $history as item (item.id)}
              {@const destination = notificationDestination(item)}
              {#snippet content()}
                <span class="notification-symbol" class:failure={item.kind === 'error'} aria-hidden="true">{item.kind === 'error' ? '!' : '✓'}</span>
                <span><span>{item.message}</span>{#if !item.read}<span class="sr-only"> Unread</span>{/if}
                  <time datetime={item.at}>{time(item.at)}</time></span>
              {/snippet}
              <li class:unread={!item.read}>
                {#if destination}
                  <button type="button" class="notification-link" onclick={() => {if (openNotification(item)) open = '';}}>
                    {@render content()}<span class="sr-only"> Open {destination}</span><span class="notification-arrow" aria-hidden="true">&rarr;</span>
                  </button>
                {:else}
                  <div class="notification-row">{@render content()}</div>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}<p class="empty">No recent notifications.</p>{/if}
      </section>
    </div>
  {/if}
  <div class="header-control">
    <button class="icon-control" bind:this={themeButton} aria-label={'Theme, '+labels[mode]} title={'Theme: '+labels[mode]} aria-expanded={open === 'theme'} aria-controls="theme-options" onclick={() => open = open === 'theme' ? '' : 'theme'}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {#if mode === 'dark'}<path d="M20.8 14.1A9 9 0 0 1 9.9 3.2 9 9 0 1 0 20.8 14.1Z"/>
        {:else if mode === 'light'}<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>
        {:else}<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>{/if}
      </svg>
    </button>
    <div id="theme-options" class="panel header-popover theme-popover" role="group" aria-label="Color theme" hidden={open !== 'theme'}>
      {#each modes as option}<button aria-pressed={mode === option} onclick={() => choose(option)}>{labels[option]}{#if mode === option}<span aria-hidden="true">✓</span>{/if}</button>{/each}
    </div>
  </div>
  {#if profile}
    <div class="header-control">
      <button type="button" class="icon-control profile-control" bind:this={profileButton} aria-label="Account profile"
        aria-expanded={open === 'profile'} aria-controls="account-profile"
        onclick={() => open = open === 'profile' ? '' : 'profile'}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/></svg>
      </button>
      <section id="account-profile" class="panel header-popover account-popover" aria-label="Account profile" hidden={open !== 'profile'}>
        <div><h2>{profile.name || 'Your account'}</h2>{#if profile.email}<p>{profile.email}</p>{/if}</div>
        <dl><div><dt>Role</dt><dd>{profile.role}</dd></div><div><dt>Workspace</dt><dd>{profile.workspace}</dd></div></dl>
        <button type="button" onclick={() => {open = ''; profileButton?.focus(); onSignOut?.();}}>Log out</button>
      </section>
    </div>
  {/if}
</div>
