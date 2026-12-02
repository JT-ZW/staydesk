import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

function isPublishableKey(key) {
  if (key.startsWith('sb_publishable_')) return true;
  try {
    const parts = key.split('.');
    return parts.length === 3 && JSON.parse(Buffer.from(parts[1],'base64url')).role === 'anon';
  } catch {
    return false;
  }
}

export default defineConfig(({command,mode}) => {
  const {PUBLIC_SUPABASE_URL:url,PUBLIC_SUPABASE_PUBLISHABLE_KEY:key} = loadEnv(mode,process.cwd(),'PUBLIC_');
  if (key && !isPublishableKey(key)) {
    throw new Error('PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a publishable or legacy anon key.');
  }
  if (command === 'build' && process.env.VERCEL === '1' && (!url || !key)) {
    throw new Error('Configure PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY in Vercel before building.');
  }
  return {plugins:[sveltekit({adapter:adapter()})]};
});
