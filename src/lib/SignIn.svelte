<script>
  import {configured,supabase} from '$lib/supabase.js';
  import HeaderTools from '$lib/HeaderTools.svelte';
  import {runProcess} from '$lib/feedback.js';
  import {goto} from '$app/navigation';
  import {startDemoSession,endDemoSession} from '$lib/demo-session.js';
  let {recovery = false, updatePassword = false} = $props();
  let message = $state('');

  function enterDemo() {
    return runProcess('Opening demo workspace',async () => {
      if (!startDemoSession()) throw new Error('Session storage is unavailable');
      await goto('/workspace');
    },{error:'Could not open the demo. Check that session storage is enabled, then try again.'});
  }
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    message = '';
    await runProcess(updatePassword ? 'Updating password' : recovery ? 'Requesting reset link' : 'Signing in',async () => {
      const auth = supabase().auth;
      if (updatePassword) {
        const {data,error:sessionError} = await auth.getSession();
        if (sessionError || !data.session) throw new Error('Reset session unavailable');
        const {error} = await auth.updateUser({password:fields.get('password')});
        if (error) throw error;
        await auth.signOut({scope:'local'});
        await goto('/sign-in',{replaceState:true});
      } else if (recovery) {
        const {error} = await auth.resetPasswordForEmail(fields.get('email'),{redirectTo:location.origin+'/update-password'});
        if (error) throw error;
        message = 'If your account exists, check your email for a reset link.';
      } else {
        const {error} = await auth.signInWithPassword({email:fields.get('email'),password:fields.get('password')});
        if (error) throw error;
        endDemoSession();
        await goto('/workspace',{invalidateAll:true});
      }
    },{success:updatePassword ? 'Password updated. Sign in with your new password.' : undefined,
      error:updatePassword ? 'Could not update your password. Request a new reset link or try a stronger password.' : recovery ? 'Could not request a reset link. Try again shortly.' : 'Could not sign in. Check your email and password and try again.'});
  }
</script>

<svelte:head><title>{updatePassword ? 'Choose password' : recovery ? 'Reset password' : 'Sign in'} | Staydesk</title></svelte:head>

<main class="auth-shell">
  <section class="auth-intro" aria-label="About Staydesk">
    <div class="brand"><span aria-hidden="true">⌂</span> Staydesk</div>
    <div class="auth-intro-copy"><p>Property management</p><strong>Bookings, guests, and availability in one place.</strong></div>
  </section>
  <section class="auth-content"><div class="auth-theme"><HeaderTools /></div>
    <div class="auth-card">
      <h1>{updatePassword ? 'Choose a new password' : recovery ? 'Reset your password' : 'Sign in to Staydesk'}</h1>
      <p>{updatePassword ? 'Use the same browser where you requested the reset link.' : recovery ? 'Use the email address associated with your account.' : 'Open your accommodation management workspace.'}</p>
      <form onsubmit={submit}>
        {#if !configured}<p class="auth-note">Account sign-in requires a configured Supabase project.</p>{/if}
        {#if !updatePassword}<label>Work email<input type="email" name="email" autocomplete="username" placeholder="you@example.com" required disabled={!configured}></label>{/if}
        {#if !recovery}<label>{updatePassword ? 'New password' : 'Password'}<input type="password" name="password" autocomplete={updatePassword ? 'new-password' : 'current-password'} minlength={updatePassword ? 8 : undefined} required disabled={!configured}></label>{/if}
        <button class="primary" type="submit" disabled={!configured}>{updatePassword ? 'Update password' : recovery ? 'Send reset link' : 'Sign in'}</button>
      </form>
      {#if recovery || updatePassword}
        <a class="auth-link" href="/sign-in">Back to sign in</a>
      {:else}
        <a class="auth-link" href="/forgot-password">Forgot password?</a>
        <button class="auth-demo" onclick={enterDemo}>Open demo workspace</button>
      {/if}
      {#if message}<p role="status" class="auth-note">{message}</p>{/if}
    </div>
  </section>
</main>

<style>
  .auth-shell{min-height:100vh;min-height:100dvh;display:grid;grid-template-columns:minmax(320px,.85fr) minmax(0,1fr)}
  .auth-intro{background:#23154a;color:white;display:flex;flex-direction:column;justify-content:space-between;padding:clamp(24px,5vw,76px);gap:48px}
  .auth-intro .brand{padding:0}
  .auth-intro-copy{max-width:480px;margin-bottom:clamp(0px,7vh,100px)}
  .auth-intro-copy p{color:#d6c9ff;margin-bottom:12px;font-size:.9rem;font-weight:650}
  .auth-intro-copy strong{font-size:clamp(2rem,4.4vw,4.5rem);font-weight:550;letter-spacing:-.055em;line-height:1.08}
  .auth-content{position:relative;display:grid;place-items:center;padding:clamp(20px,5vw,72px)}
  .auth-theme{position:absolute;top:14px;right:16px}
  .auth-card{width:min(100%,420px)}
  .auth-card form{display:grid;gap:13px;margin-top:18px}
  .auth-note{background:#ede8fc;padding:11px 13px;border-radius:8px;font-size:.88rem;line-height:1.45}
  .auth-card input:disabled{background:#eeedf5;color:#525b72}
  .auth-link{display:block;width:fit-content;color:#4e35ad;margin-top:12px;text-underline-offset:3px}
  .auth-demo{width:100%;margin-top:20px;min-height:44px;color:#4e35ad}
  .auth-card>p[role=status]{margin-top:12px}
  @media(max-width:700px){.auth-shell{grid-template-columns:1fr;align-content:start}.auth-intro{gap:0}.auth-intro-copy{display:none}.auth-content{padding-top:64px}}
</style>
