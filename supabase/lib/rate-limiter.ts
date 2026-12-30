import { createServiceRoleClient } from './supabase';

interface RateLimitRow {
  ip: string;
  count: number;
  window_start: string;
}

const MAX_ATTEMPTS = 5;
const GLOBAL_MAX_ATTEMPTS = 25;
const WINDOW_MS = 15 * 60 * 1000;
// Reserved key for the global counter; never a valid IP, so it can't collide.
const GLOBAL_KEY = '__global__';

function isExpired(entry: RateLimitRow): boolean {
  return Date.now() - new Date(entry.window_start).getTime() >= WINDOW_MS;
}

async function getEntry(
  supabase: ReturnType<typeof createServiceRoleClient>,
  key: string
): Promise<RateLimitRow | null> {
  const { data } = await supabase
    .from('login_rate_limits')
    .select('ip, count, window_start')
    .eq('ip', key)
    .maybeSingle();
  return data;
}

async function bump(supabase: ReturnType<typeof createServiceRoleClient>, key: string): Promise<void> {
  const entry = await getEntry(supabase, key);
  if (!entry || isExpired(entry)) {
    await supabase.from('login_rate_limits').upsert({ ip: key, count: 1, window_start: new Date().toISOString() });
  } else {
    await supabase.from('login_rate_limits').update({ count: entry.count + 1 }).eq('ip', key);
  }
}

export async function isRateLimited(ip: string): Promise<boolean> {
  const supabase = createServiceRoleClient();
  const [globalEntry, entry] = await Promise.all([getEntry(supabase, GLOBAL_KEY), getEntry(supabase, ip)]);

  if (globalEntry && !isExpired(globalEntry) && globalEntry.count >= GLOBAL_MAX_ATTEMPTS) {
    return true;
  }
  return Boolean(entry && !isExpired(entry) && entry.count >= MAX_ATTEMPTS);
}

export async function recordFailedAttempt(ip: string): Promise<void> {
  const supabase = createServiceRoleClient();
  await Promise.all([bump(supabase, GLOBAL_KEY), bump(supabase, ip)]);
}

export async function clearAttempts(ip: string): Promise<void> {
  const supabase = createServiceRoleClient();
  await supabase.from('login_rate_limits').delete().eq('ip', ip);
  // globalEntry is intentionally not reset here — window expiry handles cleanup.
  // Resetting it on a successful login would let a distributed attacker reset the
  // global counter by timing a login between attack waves.
}
