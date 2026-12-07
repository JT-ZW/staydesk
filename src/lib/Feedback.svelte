<script>
  import {dismiss,notificationDestination,notificationNavigation,notifications,openNotification,progress} from '#lib/feedback.js';
  function openProgress(node) {
    node.showModal();
    return {destroy:() => node.close()};
  }
</script>

{#if $progress}
  <dialog class="process-dialog" use:openProgress oncancel={event => event.preventDefault()} aria-labelledby="process-title" aria-describedby="process-description">
    <span class="process-spinner" aria-hidden="true"></span>
    <div><h2 id="process-title">{$progress}</h2><p id="process-description" role="status">Please wait while Staydesk completes this action.</p></div>
  </dialog>
{/if}

<div class="toast-stack" aria-label="Notifications">
  {#each $notifications as item (item.id)}
    {@const {id,message,kind} = item}
    {@const destination = notificationDestination(item)}
    <div class="toast" class:failed={kind === 'error'}>
      <span class="toast-icon" aria-hidden="true">{kind === 'error' ? '!' : '✓'}</span>
      <div>
        <p role={kind === 'error' ? 'alert' : 'status'}>{message}</p>
        {#if destination && $notificationNavigation}
          <button type="button" class="toast-destination" onclick={() => openNotification(item)}>Open {destination} &rarr;</button>
        {/if}
      </div>
      <button aria-label="Dismiss notification" onclick={() => dismiss(id)}>×</button>
    </div>
  {/each}
</div>

<style>
  .process-dialog{width:min(420px,calc(100% - 32px));max-width:none;border:1px solid #e4e5ef;border-radius:14px;padding:20px;color:#17182e;background:white;box-shadow:0 16px 60px #20154a33}
  .process-dialog[open]{display:flex;align-items:center;gap:14px}
  .process-dialog::backdrop{background:#20154a66}
  .process-dialog p{margin-top:4px;font-size:.87rem}
  .process-spinner{flex:0 0 34px;height:34px;border:3px solid #ede8fc;border-top-color:#5b43c4;border-radius:50%;animation:process-spin .75s linear infinite}
  @keyframes process-spin{to{transform:rotate(360deg)}}
  .toast-stack{position:fixed;right:18px;bottom:max(16px,env(safe-area-inset-bottom));z-index:30;display:grid;gap:8px;width:min(390px,calc(100% - 32px));pointer-events:none}
  .toast{display:grid;grid-template-columns:26px minmax(0,1fr) auto;align-items:center;gap:9px;padding:8px 10px 8px 12px;border:1px solid #ded8f4;border-left:4px solid #5b43c4;border-radius:10px;background:#fff;box-shadow:0 6px 24px #20154a26;pointer-events:auto}
  .toast.failed{border-left-color:#a13a49}
  .toast p{color:#282341;font-weight:600;font-size:.9rem;overflow-wrap:anywhere}
  .toast-icon{display:grid;place-items:center;border-radius:8px;background:#eee8fc;color:#4e35ad;height:26px}
  .failed .toast-icon{color:#9a3042;background:#fae9ed}
  .toast button{border:0;min-width:44px;min-height:44px;padding:0;font-size:1.1rem}
  .toast .toast-destination{color:var(--accent-text,#643e70);font-size:.85rem;text-decoration:underline;text-underline-offset:3px}
  @media(max-width:680px){.toast-stack{right:12px;bottom:max(12px,env(safe-area-inset-bottom));width:calc(100% - 24px)}}
  @media(prefers-reduced-motion:reduce){.process-spinner{animation:none}}
  @media print{.toast-stack,.process-dialog{display:none!important}}
</style>
