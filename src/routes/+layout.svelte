<script>
  import '@fontsource-variable/plus-jakarta-sans/wght.css';
  import Feedback from '$lib/Feedback.svelte';
  import './app.css';
  let {children} = $props();
</script>

{@render children()}
<Feedback />
