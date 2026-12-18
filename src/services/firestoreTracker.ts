// Client-side zero-cost Firestore daily quota telemetry (resets at Midnight Pacific Time)
// Matches Firebase Enterprise Edition Spark Free-Tier daily limits:
// - 50,000 Read units / day
// - 40,000 Write units / day
// - 50,000 Real-time listener update units / day

export const FIRESTORE_FREE_TIER_LIMITS = {
  readsPerDay: 50000,
  writesPerDay: 40000,
  realtimePerDay: 50000,
};

export interface FirestoreDailyStats {
  pacificDate: string;
  readsToday: number;
  writesToday: number;
  deletesToday: number;
  lastOpAt: string;
  breakdown: {
    sitesReads: number;
    sitesWrites: number;
    platformsReads: number;
    platformsWrites: number;
    campaignsReads: number;
    campaignsWrites: number;
    otherOps: number;
  };
}

const STORAGE_KEY = 'semitynjournal_firestore_daily_usage_v1';
const EVENT_NAME = 'sj_firestore_usage_changed';

export function getPacificDateKey(): string {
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

export function getPacificResetIso(): string {
  try {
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
    return new Date(now.getTime() + Math.max(1000, (86400 - elapsedSec) * 1000)).toISOString();
  } catch {
    return new Date(Date.now() + 86400000).toISOString();
  }
}

function makeEmptyStats(pacificDate: string): FirestoreDailyStats {
  return {
    pacificDate,
    readsToday: 0,
    writesToday: 0,
    deletesToday: 0,
    lastOpAt: '',
    breakdown: {
      sitesReads: 0,
      sitesWrites: 0,
      platformsReads: 0,
      platformsWrites: 0,
      campaignsReads: 0,
      campaignsWrites: 0,
      otherOps: 0,
    },
  };
}

export function getFirestoreDailyStats(): FirestoreDailyStats {
  const today = getPacificDateKey();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return makeEmptyStats(today);
    const parsed = JSON.parse(raw) as FirestoreDailyStats;
    if (!parsed || parsed.pacificDate !== today) {
      const fresh = makeEmptyStats(today);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    return {
      ...makeEmptyStats(today),
      ...parsed,
      breakdown: {
        ...makeEmptyStats(today).breakdown,
        ...(parsed.breakdown || {}),
      },
    };
  } catch {
    return makeEmptyStats(today);
  }
}

function saveStats(stats: FirestoreDailyStats): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: stats }));
  } catch {
    // Ignore storage quota errors
  }
}

export function trackFirestoreUsage(
  kind: 'read' | 'write' | 'delete',
  units: number,
  bucket: 'sites' | 'platforms' | 'campaigns' | 'other'
): void {
  const count = Math.max(1, Math.round(units));
  const stats = getFirestoreDailyStats();
  if (kind === 'read') {
    stats.readsToday += count;
    if (bucket === 'sites') stats.breakdown.sitesReads += count;
    else if (bucket === 'platforms') stats.breakdown.platformsReads += count;
    else if (bucket === 'campaigns') stats.breakdown.campaignsReads += count;
    else stats.breakdown.otherOps += count;
  } else if (kind === 'write') {
    stats.writesToday += count;
    if (bucket === 'sites') stats.breakdown.sitesWrites += count;
    else if (bucket === 'platforms') stats.breakdown.platformsWrites += count;
    else if (bucket === 'campaigns') stats.breakdown.campaignsWrites += count;
    else stats.breakdown.otherOps += count;
  } else {
    stats.writesToday += count;
    stats.deletesToday += count;
    stats.breakdown.otherOps += count;
  }
  stats.lastOpAt = new Date().toISOString();
  saveStats(stats);
}

export function resetFirestoreDailyStats(): FirestoreDailyStats {
  const fresh = makeEmptyStats(getPacificDateKey());
  saveStats(fresh);
  return fresh;
}

export function subscribeFirestoreStats(
  cb: (stats: FirestoreDailyStats) => void
): () => void {
  const handler = () => cb(getFirestoreDailyStats());
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener('storage', handler);
  };
}
