import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

let adminClient: SupabaseClient | null = null;

/**
 * Lazily creates the server-side Supabase client authenticated with the
 * project's Secret Key (or legacy service_role key). Never expose this
 * client or key to browsers.
 */
export function getSupabaseAdminClient(): SupabaseClient {
  if (!env.supabase.url || !env.supabase.secretKey) {
    throw new AppError(
      500,
      'Supabase Storage is enabled, but SUPABASE_URL or SUPABASE_SECRET_KEY is not configured.',
      'SUPABASE_NOT_CONFIGURED'
    );
  }

  if (!adminClient) {
    adminClient = createClient(env.supabase.url, env.supabase.secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return adminClient;
}

export function resetSupabaseAdminClient(): void {
  adminClient = null;
}
