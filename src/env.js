import { defineEnvVars } from '@sveltejs/kit/env';

const optionalPublicValue = {
  public: true,
  static: true,
  schema: value => value ?? ''
};

export const variables = defineEnvVars({
  PUBLIC_SUPABASE_URL: optionalPublicValue,
  PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalPublicValue
});
