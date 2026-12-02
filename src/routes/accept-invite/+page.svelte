<script>
  import Brand from '#lib/Brand.svelte';
  import {goto} from '$app/navigation';
  import {page} from '$app/state';
  import {runProcess} from '#lib/feedback.js';
  import {configured,supabase} from '#lib/supabase.js';

  let busy = $state(false);
  const token = $derived(page.url.searchParams.get('token_hash'));
  async function accept(event) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    busy = true;
    try {
      await runProcess('Setting up your account',async () => {
        const auth = supabase().auth;
        const verified = await auth.verifyOtp({token_hash:token,type:'invite'});
        if (verified.error) throw verified.error;
        const updated = await auth.updateUser({password});
        if (updated.error) {
          await goto('/forgot-password',{replace:true});
          throw updated.error;
        }
        const signedOut = await auth.signOut({scope:'local'});
        if (signedOut.error) throw signedOut.error;
        await goto('/sign-in',{replace:true});
      },{success:'Account ready. Sign in with your new password.',
        error:'Account setup could not finish. Request a password reset or ask your administrator for help.'});
    } finally {busy = false;}
  }
</script>

<svelte:head>
  <title>Accept invitation | Staydesk</title>
  <meta name="referrer" content="no-referrer">
</svelte:head>

<main class="content invite-accept">
  <section class="panel card">
    <div class="invite-brand"><Brand /></div>
    <h1>Accept your Staydesk invitation</h1>
    {#if configured && token}
      <p>Choose a password for your operator account.</p>
      <form onsubmit={accept}>
        <label>New password<input type="password" name="password" autocomplete="new-password" required minlength="8"></label>
        <button class="primary" disabled={busy}>Create password</button>
      </form>
    {:else}
      <p>Open the invitation link from your email to set up your account.</p>
    {/if}
    <a href="/sign-in">Back to sign in</a>
  </section>
</main>

<style>
  .invite-accept{width:min(100%,32rem);padding-top:clamp(24px,10vh,100px)}
  .invite-brand{margin-bottom:16px}
  form{display:grid;gap:12px;margin-bottom:14px}
  a{color:var(--control-ink)}
</style>
