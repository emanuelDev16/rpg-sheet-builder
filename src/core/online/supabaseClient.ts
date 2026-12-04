import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

function readEnvValue(env: Record<string, unknown> | undefined, key: string): string | null {
  if (!env) return null;
  const raw = env[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readHttpUrl(env: Record<string, unknown> | undefined, key: string): string | null {
  const value = readEnvValue(env, key);
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

function getImportMetaEnv(): Record<string, unknown> | undefined {
  const meta = import.meta as { env?: Record<string, unknown> };
  return meta.env;
}

export function isOnlineConfigured(env?: Record<string, unknown>): boolean {
  const source = env ?? getImportMetaEnv();
  return Boolean(
    readHttpUrl(source, 'VITE_SUPABASE_URL') && readEnvValue(source, 'VITE_SUPABASE_ANON_KEY'),
  );
}

export function getSupabaseClient(): SupabaseClient | null {
  const env = getImportMetaEnv();
  const url = readHttpUrl(env, 'VITE_SUPABASE_URL');
  const anonKey = readEnvValue(env, 'VITE_SUPABASE_ANON_KEY');
  if (!url || !anonKey) return null;

  const key = `${url}\n${anonKey}`;
  if (cachedClient && cachedKey === key) return cachedClient;

  try {
    cachedClient = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
    cachedKey = key;
    return cachedClient;
  } catch {
    return null;
  }
}

export function resetSupabaseClient(): void {
  cachedClient = null;
  cachedKey = '';
}
