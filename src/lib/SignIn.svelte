<script>
  import {onMount} from 'svelte';
  import Brand from '#lib/Brand.svelte';
  import {configured,supabase} from '#lib/supabase.js';
  import HeaderTools from '#lib/HeaderTools.svelte';
  import {runProcess} from '#lib/feedback.js';
  import {goto} from '$app/navigation';
  let {recovery = false, updatePassword = false} = $props();
  let passwordVisible = $state(false);
  let message = $state('');
  let recoveryUser = $state('');
  let sessionEnded = $state(false);

  onMount(() => {
    const params = new URL(window.location.href).searchParams;
    sessionEnded = params.get('session') === 'expired';
    if (!updatePassword || !configured) return;
    const recoveryCallback = params.has('code');
    const {data:{subscription}} = supabase().auth.onAuthStateChange((event,session) => {
      if (event === 'PASSWORD_RECOVERY' && recoveryCallback) recoveryUser = session?.user.id ?? '';
      else if (event === 'SIGNED_OUT' || (recoveryUser && session?.user.id !== recoveryUser)) recoveryUser = '';
    });
    return () => subscription.unsubscribe();
  });

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    message = '';
    await runProcess(updatePassword ? 'Updating password' : recovery ? 'Requesting reset link' : 'Signing in',async () => {
      const auth = supabase().auth;
      if (updatePassword) {
        const {data,error:sessionError} = await auth.getUser();
        if (sessionError || !recoveryUser || data.user?.id !== recoveryUser) throw new Error('Reset session unavailable');
        const {error} = await auth.updateUser({password:fields.get('password')});
        if (error) throw error;
        const {error:signOutError} = await auth.signOut({scope:'local'});
        if (signOutError) throw signOutError;
        await goto('/sign-in',{replace:true});
      } else if (recovery) {
        const email = fields.get('email').trim();
        const {error} = await auth.resetPasswordForEmail(email,{redirectTo:new URL('/update-password',location.origin).href});
        if (error) throw error;
        message = 'If your account exists, check your email for a reset link.';
      } else {
        const {error} = await auth.signInWithPassword({email:fields.get('email'),password:fields.get('password')});
        if (error) throw error;
        await goto('/workspace',{refreshAll:true});
      }
    },{success:updatePassword ? 'Password updated. Sign in with your new password.' : undefined,
      error:updatePassword ? 'Could not update your password. Request a new reset link or try a stronger password.' : recovery ? 'Could not request a reset link. Try again shortly.' : 'Could not sign in. Check your email and password and try again.'});
  }
</script>

<svelte:head>
  <title>{updatePassword ? 'Choose password' : recovery ? 'Reset password' : 'Sign in'} | Staydesk</title>
  {#if updatePassword}<meta name="referrer" content="no-referrer">{/if}
</svelte:head>

<main class="auth-shell">
  <section class="auth-intro" aria-label="About Staydesk">
    <div class="auth-brand"><Brand /></div>
    <div class="auth-intro-copy"><strong>Bookings, guests, and availability in one place.</strong></div>
  </section>
  <section class="auth-content"><div class="auth-theme"><HeaderTools /></div>
    <div class="auth-card">
      <h1>{updatePassword ? 'Choose a new password' : recovery ? 'Reset your password' : 'Sign in to Staydesk'}</h1>
      <p>{updatePassword ? 'Use the same browser where you requested the reset link.' : recovery ? 'Use the email address associated with your account.' : 'Use your work email to access your workspace.'}</p>
      <form onsubmit={submit}>
        {#if !recovery && !updatePassword && sessionEnded}
          <p class="auth-note" role="status">Your session ended. Sign in again to continue.</p>
        {/if}
        {#if !configured}<p class="auth-note">Account sign-in requires a configured Supabase project.</p>
        {:else if updatePassword && !recoveryUser}<p class="auth-note">Open a valid reset link in this browser to choose a new password. <a href="/forgot-password">Request a new link</a></p>{/if}
        {#if !updatePassword}<label>Work email<input type="email" name="email" autocomplete="username" placeholder="you@example.com" required disabled={!configured}></label>{/if}
        {#if !recovery}
          <div class="password-field">
            <label for="auth-password">{updatePassword ? 'New password' : 'Password'}</label>
            <div class="password-control">
              <input id="auth-password" type={passwordVisible ? 'text' : 'password'} name="password"
                autocomplete={updatePassword ? 'new-password' : 'current-password'} minlength={updatePassword ? 8 : undefined}
                required disabled={!configured || (updatePassword && !recoveryUser)} spellcheck="false" autocapitalize="none">
              <button class="password-toggle" type="button" aria-controls="auth-password"
                disabled={!configured || (updatePassword && !recoveryUser)}
                onclick={() => passwordVisible = !passwordVisible}>{passwordVisible ? 'Hide' : 'Show'}<span class="sr-only"> password</span></button>
            </div>
          </div>
        {/if}
        <button class="primary" type="submit" disabled={!configured || (updatePassword && !recoveryUser)}>{updatePassword ? 'Update password' : recovery ? 'Send reset link' : 'Sign in'}</button>
      </form>
      {#if recovery || updatePassword}
        <a class="auth-link" href="/sign-in">Back to sign in</a>
      {:else}
        <a class="auth-link" href="/forgot-password">Forgot password?</a>
      {/if}
      {#if message}<p role="status" class="auth-note">{message}</p>{/if}
    </div>
  </section>
</main>

<style>
  .auth-shell {
    min-height: 100vh;
    min-height: 100dvh;
    display: grid;
    grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
  }
  .auth-intro {
    background: #36213f;
    color: #fff7ed;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 48px;
    padding: clamp(28px, 5vw, 80px);
  }
  .auth-brand {
    --brand-width: 176px;
    width: fit-content;
    max-width: 100%;
    padding: 10px 12px;
    background: #faf4ed;
    border-radius: 10px;
  }
  :global([data-theme=dark]) .auth-brand { background: #392449; }
  .auth-intro-copy {
    max-width: 14ch;
    font-size: clamp(2.4rem, 4.5vw, 5rem);
    letter-spacing: -.055em;
    line-height: 1.08;
    margin-bottom: clamp(8px, 6vh, 64px);
  }
  .auth-intro-copy strong { font-weight: 550; }
  .auth-content {
    position: relative;
    display: grid;
    place-items: center;
    padding: 78px clamp(20px, 5vw, 72px) 48px;
  }
  .auth-theme { position: absolute; top: 16px; right: 18px; }
  .auth-card {
    width: min(100%, 460px);
    background: var(--surface, #fffdf9);
    border: 1px solid var(--line);
    border-radius: 22px;
    padding: clamp(20px, 3vw, 36px);
    box-shadow: 0 18px 48px #26152d0d;
  }
  .auth-card > p { line-height: 1.55; }
  .auth-card form { display: grid; gap: 16px; margin-top: 24px; }
  .auth-card input, .auth-card button { min-height: 44px; }
  .auth-card input { font-size: 1rem; }
  .password-field { display: grid; gap: 4px; }
  .password-control {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
  }
  .password-control input { width: 100%; min-width: 0; }
  .password-toggle { min-width: 66px; }
  .auth-note {
    background: var(--raised, #f4eaf3);
    padding: 11px 13px;
    border-radius: 8px;
    font-size: .88rem;
    line-height: 1.45;
  }
  .auth-link, .auth-note a {
    color: var(--accent-text, #643e70);
    text-underline-offset: 3px;
  }
  .auth-link {
    display: flex;
    width: fit-content;
    align-items: center;
    min-height: 44px;
    margin-top: 8px;
  }
  .auth-card > p[role=status] { margin-top: 12px; }
  @media (max-width: 760px) {
    .auth-shell { grid-template-columns: 1fr; align-content: start; }
    .auth-intro { padding: 16px 72px 16px 20px; min-height: 76px; justify-content: center; }
    .auth-brand { --brand-width: 138px; }
    .auth-intro-copy { display: none; }
    .auth-content { padding: 32px 16px; }
    .auth-theme { top: -62px; right: 16px; }
  }
</style>
