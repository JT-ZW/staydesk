import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';

function staticAdapter() {
  const base = adapter();
  return {...base,async adapt(builder) {
    await base.adapt(builder);
    if (process.env.VERCEL !== '1') return;
    const path = '.vercel/output/config.json';
    const output = JSON.parse(readFileSync(path,'utf8'));
    output.routes.unshift({src:'/.*',continue:true,headers:{
      'X-Content-Type-Options':'nosniff',
      'X-Frame-Options':'DENY',
      'Referrer-Policy':'no-referrer',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
    }});
    writeFileSync(path,JSON.stringify(output,null,2));
  }};
}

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
  const csp = command === 'build' ? {directives:{
    'default-src':['self'],
    'script-src':['self'],
    'style-src':['self','unsafe-inline'],
    'img-src':['self','https:','data:'],
    'connect-src':['self',...(url ? [new URL(url).origin] : [])],
    'object-src':['none'],
    'base-uri':['none'],
    'form-action':['self']
  }} : undefined;
  return {plugins:[sveltekit({adapter:staticAdapter(),csp})]};
});
