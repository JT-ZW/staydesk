<script>
  import {tick} from 'svelte';
  let {guests, value, onSelect} = $props();
  let query = $state(''), searching = $state(false), input = $state();
  const id = $props.id();
  let selected = $derived(guests.find(guest => guest.id === value));
  let matches = $derived(guests.filter(guest => guest.name.toLowerCase().includes(query.trim().toLowerCase())));
  let showSearch = $derived(searching || !selected);

  async function change() {
    searching = true;
    query = '';
    await tick();
    input?.focus();
  }
  function choose(guest) {
    onSelect(guest.id);
    searching = false;
    query = '';
  }
</script>

<div class="booking-guest-picker">
  {#if showSearch}
    <label for={id}>Primary guest
      <input id={id} type="search" placeholder="Type a guest name" autocomplete="off" bind:this={input} bind:value={query}>
    </label>
    {#if selected && !query}
      <button type="button" class="guest-search-cancel" onclick={() => searching = false}>Keep {selected.name}</button>
    {/if}
    {#if query.trim()}
      <div class="guest-results">
        {#each matches.slice(0,8) as guest (guest.id)}
          <button type="button" onclick={() => choose(guest)}><strong>{guest.name}</strong>{#if guest.email}<small>{guest.email}</small>{/if}</button>
        {:else}<p role="status">No matching guests.</p>{/each}
        {#if matches.length > 8}<small>Type more letters to narrow the results.</small>{/if}
      </div>
    {/if}
  {:else}
    <span class="date-field-label">Primary guest</span>
    <button type="button" class="selected-guest" onclick={change} aria-label={'Change primary guest, '+selected.name}><strong>{selected.name}</strong><span>Change</span></button>
  {/if}
</div>
