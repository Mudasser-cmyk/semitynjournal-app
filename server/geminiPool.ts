import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface UserGeminiKeyEntry {
  id: string;
  label: string;
  apiKey: string;
  dailyLimit: number;
  enabled: boolean;
}

interface KeyDailyStat {
  fingerprint: string;
  callsToday: number;
  successToday: number;
  errorsToday: number;
  exhausted: boolean;
  cooldownUntil?: number;
  lastError: string;
  lastUsedAt: string;
}

interface DailyUsageStore {
  pacificDate: string;
  totalCallsToday: number;
  totalSuccessToday: number;
  totalErrorsToday: number;
  endpointCounts: Record<string, number>;
  perKey: Record<string, KeyDailyStat>;
  recentRotations: Array<{
    at: string;
    fromLabel: string;
    toLabel: string;
    reason: string;
  }>;
}

const USAGE_STORE_PATH = path.resolve('/tmp', 'semitynjournal-gemini-usage.json');
const workspaceGeminiKeys = new Map<string, UserGeminiKeyEntry[]>();

function getPacificDateString(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getNextPacificMidnightIso(): string {
  // Approximate next 08:00 UTC (midnight PST) / 07:00 UTC (midnight PDT) cleanly
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = fmt.formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  const s = Number(parts.find((p) => p.type === 'second')?.value || 0);
  const elapsedSec = h * 3600 + m * 60 + s;
  const remainingMs = Math.max(1000, (86400 - elapsedSec) * 1000);
  return new Date(now.getTime() + remainingMs).toISOString();
}

function makeFreshUsageStore(pacificDate: string): DailyUsageStore {
  return {
    pacificDate,
    totalCallsToday: 0,
    totalSuccessToday: 0,
    totalErrorsToday: 0,
    endpointCounts: {},
    perKey: {},
    recentRotations: [],
  };
}

let usageStore: DailyUsageStore = makeFreshUsageStore(getPacificDateString());

function loadUsageStore(): void {
  try {
    if (fs.existsSync(USAGE_STORE_PATH)) {
      const raw = fs.readFileSync(USAGE_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DailyUsageStore;
      const today = getPacificDateString();
      if (parsed && parsed.pacificDate === today) {
        usageStore = {
          ...makeFreshUsageStore(today),
          ...parsed,
          endpointCounts: parsed.endpointCounts || {},
          perKey: parsed.perKey || {},
          recentRotations: Array.isArray(parsed.recentRotations) ? parsed.recentRotations : [],
        };
      }
    }
  } catch {
    // Start fresh if cache is invalid
  }
}

function saveUsageStore(): void {
  try {
    fs.writeFileSync(USAGE_STORE_PATH, JSON.stringify(usageStore), 'utf8');
  } catch {
    // Non-fatal tmp cache write failure
  }
}

function rollDayIfNeeded(): void {
  const today = getPacificDateString();
  if (usageStore.pacificDate !== today) {
    usageStore = makeFreshUsageStore(today);
    saveUsageStore();
  }
}

loadUsageStore();

function fingerprintKey(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey.trim()).digest('hex').slice(0, 12);
}

function maskKey(apiKey: string): string {
  const k = apiKey.trim();
  if (k.length <= 10) return '***';
  return `${k.slice(0, 6)}...${k.slice(-4)}`;
}

function getEnvGeminiKeys(): Array<{
  id: string;
  label: string;
  apiKey: string;
  dailyLimit: number;
  source: 'env';
}> {
  const found: Array<{
    id: string;
    label: string;
    apiKey: string;
    dailyLimit: number;
    source: 'env';
  }> = [];
  const seen = new Set<string>();

  const pushKey = (id: string, label: string, raw?: string) => {
    const clean = (raw || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    found.push({
      id,
      label,
      apiKey: clean,
      dailyLimit: Number(process.env.GEMINI_DAILY_LIMIT) || 1500,
      source: 'env',
    });
  };

  pushKey('env_primary', 'Workspace Default (GEMINI_API_KEY)', process.env.GEMINI_API_KEY);
  if (process.env.GEMINI_API_KEYS) {
    process.env.GEMINI_API_KEYS.split(',').forEach((k, idx) => {
      pushKey(`env_list_${idx + 1}`, `Server Pool Key #${idx + 1}`, k);
    });
  }
  for (let n = 2; n <= 10; n++) {
    pushKey(`env_${n}`, `Server Key #${n}`, process.env[`GEMINI_API_KEY_${n}`]);
  }
  return found;
}

export function setWorkspaceGeminiKeys(
  syncToken: string,
  keys: UserGeminiKeyEntry[]
): void {
  if (!syncToken) return;
  const cleanList = (Array.isArray(keys) ? keys : [])
    .slice(0, 10)
    .map((k, idx) => ({
      id: String(k?.id || `gem_${idx + 1}`).slice(0, 48),
      label: String(k?.label || `Gemini Key #${idx + 1}`).slice(0, 60),
      apiKey: String(k?.apiKey || '').trim().slice(0, 256),
      dailyLimit: Math.max(1, Math.min(1000000, Number(k?.dailyLimit) || 1500)),
      enabled: k?.enabled !== false,
    }))
    .filter((k) => k.apiKey.length >= 12);
  workspaceGeminiKeys.set(syncToken, cleanList);
}

export function getWorkspaceGeminiKeys(syncToken?: string): UserGeminiKeyEntry[] {
  if (!syncToken) return [];
  return workspaceGeminiKeys.get(syncToken) || [];
}

interface ResolvedPoolKey {
  id: string;
  label: string;
  apiKey: string;
  dailyLimit: number;
  source: 'user' | 'env';
  fingerprint: string;
}

function buildKeyPool(
  syncToken?: string,
  inlineKeys?: UserGeminiKeyEntry[]
): ResolvedPoolKey[] {
  const seen = new Set<string>();
  const pool: ResolvedPoolKey[] = [];

  const addCandidate = (
    id: string,
    label: string,
    apiKey: string,
    dailyLimit: number,
    source: 'user' | 'env'
  ) => {
    const clean = apiKey.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    pool.push({
      id,
      label,
      apiKey: clean,
      dailyLimit: Math.max(1, Number(dailyLimit) || 1500),
      source,
      fingerprint: fingerprintKey(clean),
    });
  };

  // User-supplied active keys first (respecting user priority order: Platform 1 Key -> Key 2 -> Key 3)
  const userList =
    Array.isArray(inlineKeys) && inlineKeys.length > 0
      ? inlineKeys
      : getWorkspaceGeminiKeys(syncToken);

  for (const entry of userList) {
    if (entry.enabled !== false && entry.apiKey && entry.apiKey.trim().length >= 12) {
      addCandidate(entry.id, entry.label, entry.apiKey, entry.dailyLimit, 'user');
    }
  }

  // Fallback to Server Environment keys automatically
  for (const envEntry of getEnvGeminiKeys()) {
    addCandidate(
      envEntry.id,
      envEntry.label,
      envEntry.apiKey,
      envEntry.dailyLimit,
      'env'
    );
  }

  return pool;
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('daily limit')
  );
}

function isTransientRateLimitError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  if (
    msg.includes('per day') ||
    msg.includes('perday') ||
    msg.includes('daily') ||
    msg.includes('billing') ||
    msg.includes('check your plan')
  ) {
    return false;
  }
  return (
    msg.includes('per minute') ||
    msg.includes('perminute') ||
    msg.includes('rpm') ||
    msg.includes('retry in') ||
    msg.includes('retrydelay') ||
    msg.includes('too many requests')
  );
}

function getOrInitStat(fp: string): KeyDailyStat {
  if (!usageStore.perKey[fp]) {
    usageStore.perKey[fp] = {
      fingerprint: fp,
      callsToday: 0,
      successToday: 0,
      errorsToday: 0,
      exhausted: false,
      cooldownUntil: 0,
      lastError: '',
      lastUsedAt: '',
    };
  }
  return usageStore.perKey[fp];
}

export async function runGeminiWithFailover<T>(
  options: {
    endpoint: string;
    syncToken?: string;
    inlineKeys?: UserGeminiKeyEntry[];
    skipExhaustOnQuota?: boolean;
  },
  executor: (client: GoogleGenAI, activeKeyLabel: string) => Promise<T>
): Promise<{ result: T; keyUsedLabel: string }> {
  rollDayIfNeeded();
  const pool = buildKeyPool(options.syncToken, options.inlineKeys);
  if (pool.length === 0) {
    throw new Error(
      'No Gemini API keys are configured. Add a Gemini key in API & Quotas or configure GEMINI_API_KEY.'
    );
  }

  let lastErr: unknown = null;
  let lastExhaustedLabel = '';

  const now = Date.now();
  for (const candidate of pool) {
    const stat = getOrInitStat(candidate.fingerprint);
    if (
      stat.exhausted ||
      stat.callsToday >= candidate.dailyLimit ||
      (!options.skipExhaustOnQuota && stat.cooldownUntil && stat.cooldownUntil > now)
    ) {
      lastExhaustedLabel = candidate.label;
      continue;
    }

    if (lastExhaustedLabel) {
      usageStore.recentRotations.unshift({
        at: new Date().toISOString(),
        fromLabel: lastExhaustedLabel,
        toLabel: candidate.label,
        reason: 'Daily quota or 429 rate-limit reached — auto-switched',
      });
      usageStore.recentRotations = usageStore.recentRotations.slice(0, 20);
      lastExhaustedLabel = '';
    }

    const client = new GoogleGenAI({
      apiKey: candidate.apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    stat.callsToday += 1;
    stat.lastUsedAt = new Date().toISOString();
    usageStore.totalCallsToday += 1;
    usageStore.endpointCounts[options.endpoint] =
      (usageStore.endpointCounts[options.endpoint] || 0) + 1;

    try {
      const result = await executor(client, candidate.label);
      stat.successToday += 1;
      stat.lastError = '';
      if (stat.callsToday >= candidate.dailyLimit) {
        stat.exhausted = true;
      }
      usageStore.totalSuccessToday += 1;
      saveUsageStore();
      return { result, keyUsedLabel: candidate.label };
    } catch (err) {
      lastErr = err;
      stat.errorsToday += 1;
      stat.lastError = (err instanceof Error ? err.message : String(err)).slice(0, 240);
      usageStore.totalErrorsToday += 1;

      if (isQuotaOrRateLimitError(err)) {
        if (!options.skipExhaustOnQuota) {
          if (isTransientRateLimitError(err)) {
            stat.cooldownUntil = Date.now() + 60_000;
          } else {
            stat.exhausted = true;
          }
        }
        lastExhaustedLabel = candidate.label;
        saveUsageStore();
        continue;
      }

      // If key is invalid / revoked / unauthorized, also try next backup key
      const lowerMsg = stat.lastError.toLowerCase();
      if (
        lowerMsg.includes('api_key_invalid') ||
        lowerMsg.includes('api key not valid') ||
        lowerMsg.includes('401') ||
        lowerMsg.includes('403')
      ) {
        lastExhaustedLabel = candidate.label;
        saveUsageStore();
        continue;
      }

      saveUsageStore();
      throw err;
    }
  }

  saveUsageStore();
  if (lastErr) {
    throw lastErr;
  }
  throw new Error(
    'All configured Gemini API keys have reached their daily quota limit for today. Add another Gemini API key or wait until midnight Pacific reset.'
  );
}

export function resetKeyDailyCounter(apiKeyOrFingerprint?: string): void {
  rollDayIfNeeded();
  if (!apiKeyOrFingerprint) {
    usageStore = makeFreshUsageStore(getPacificDateString());
    saveUsageStore();
    return;
  }
  const fp =
    apiKeyOrFingerprint.length === 12 && /^[a-f0-9]+$/.test(apiKeyOrFingerprint)
      ? apiKeyOrFingerprint
      : fingerprintKey(apiKeyOrFingerprint);
  if (usageStore.perKey[fp]) {
    usageStore.perKey[fp].callsToday = 0;
    usageStore.perKey[fp].successToday = 0;
    usageStore.perKey[fp].errorsToday = 0;
    usageStore.perKey[fp].exhausted = false;
    usageStore.perKey[fp].cooldownUntil = 0;
    usageStore.perKey[fp].lastError = '';
    saveUsageStore();
  }
}

export function getGeminiUsageSummary(
  syncToken?: string,
  inlineKeys?: UserGeminiKeyEntry[]
) {
  rollDayIfNeeded();
  const pool = buildKeyPool(syncToken, inlineKeys);
  const envKeys = getEnvGeminiKeys();

  // Also include disabled user keys in status list so UI sees all slots
  const userList =
    Array.isArray(inlineKeys) && inlineKeys.length > 0
      ? inlineKeys
      : getWorkspaceGeminiKeys(syncToken);

  const slots: Array<{
    id: string;
    label: string;
    maskedKey: string;
    source: 'user' | 'env';
    enabled: boolean;
    dailyLimit: number;
    callsToday: number;
    successToday: number;
    errorsToday: number;
    remainingToday: number;
    exhausted: boolean;
    lastError: string;
    lastUsedAt: string;
    fingerprint: string;
  }> = [];

  const seenFp = new Set<string>();
  for (const uk of userList) {
    if (!uk.apiKey || uk.apiKey.trim().length < 8) continue;
    const fp = fingerprintKey(uk.apiKey);
    if (seenFp.has(fp)) continue;
    seenFp.add(fp);
    const stat = usageStore.perKey[fp];
    const limit = Math.max(1, Number(uk.dailyLimit) || 1500);
    const calls = stat?.callsToday || 0;
    slots.push({
      id: uk.id,
      label: uk.label,
      maskedKey: maskKey(uk.apiKey),
      source: 'user',
      enabled: uk.enabled !== false,
      dailyLimit: limit,
      callsToday: calls,
      successToday: stat?.successToday || 0,
      errorsToday: stat?.errorsToday || 0,
      remainingToday: Math.max(0, limit - calls),
      exhausted: Boolean(stat?.exhausted) || calls >= limit,
      lastError: stat?.lastError || '',
      lastUsedAt: stat?.lastUsedAt || '',
      fingerprint: fp,
    });
  }

  for (const ek of envKeys) {
    const fp = fingerprintKey(ek.apiKey);
    if (seenFp.has(fp)) continue;
    seenFp.add(fp);
    const stat = usageStore.perKey[fp];
    const calls = stat?.callsToday || 0;
    slots.push({
      id: ek.id,
      label: ek.label,
      maskedKey: maskKey(ek.apiKey),
      source: 'env',
      enabled: true,
      dailyLimit: ek.dailyLimit,
      callsToday: calls,
      successToday: stat?.successToday || 0,
      errorsToday: stat?.errorsToday || 0,
      remainingToday: Math.max(0, ek.dailyLimit - calls),
      exhausted: Boolean(stat?.exhausted) || calls >= ek.dailyLimit,
      lastError: stat?.lastError || '',
      lastUsedAt: stat?.lastUsedAt || '',
      fingerprint: fp,
    });
  }

  const activeSlot = slots.find((s) => s.enabled && !s.exhausted) || null;
  const combinedDailyLimit = slots
    .filter((s) => s.enabled)
    .reduce((acc, s) => acc + s.dailyLimit, 0);

  return {
    pacificDate: usageStore.pacificDate,
    nextResetAtIso: getNextPacificMidnightIso(),
    totalCallsToday: usageStore.totalCallsToday,
    totalSuccessToday: usageStore.totalSuccessToday,
    totalErrorsToday: usageStore.totalErrorsToday,
    combinedDailyLimit,
    activePoolSize: pool.length,
    activeKeyLabel: activeSlot ? activeSlot.label : 'None available',
    endpointCounts: usageStore.endpointCounts,
    recentRotations: usageStore.recentRotations,
    keys: slots,
  };
}
