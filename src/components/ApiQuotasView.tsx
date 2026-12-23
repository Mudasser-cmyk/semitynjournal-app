import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  FIRESTORE_FREE_TIER_LIMITS,
  getFirestoreDailyStats,
  getPacificResetIso,
  resetFirestoreDailyStats,
  subscribeFirestoreStats,
  type FirestoreDailyStats,
} from '../services/firestoreTracker';
import type {
  CustomLookupApiConfig,
  GeminiApiKeyConfig,
  UserIntegrationSecrets,
} from '../types';

interface GeminiSlotSummary {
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
}

interface GeminiQuotaSummary {
  pacificDate: string;
  nextResetAtIso: string;
  totalCallsToday: number;
  totalSuccessToday: number;
  totalErrorsToday: number;
  combinedDailyLimit: number;
  activePoolSize: number;
  activeKeyLabel: string;
  endpointCounts: Record<string, number>;
  recentRotations: Array<{
    at: string;
    fromLabel: string;
    toLabel: string;
    reason: string;
  }>;
  keys: GeminiSlotSummary[];
}

interface ApiQuotasViewProps {
  syncToken: string;
  secrets: UserIntegrationSecrets;
  onSaveSecrets: (next: {
    growwerApiKey: string;
    linkioApiKey: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    linkavistaApiKey?: string;
    semjuicePublicKey?: string;
    semjuiceSecretKey?: string;
    semjuiceApiBaseUrl?: string;
    customLookupApis?: CustomLookupApiConfig[];
    geminiApiKeys?: GeminiApiKeyConfig[];
  }) => Promise<void>;
}

function formatResetCountdown(iso?: string): string {
  if (!iso) return 'Midnight PT';
  const diffMs = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Resetting soon';
  const totalMin = Math.floor(diffMs / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${m}m (Midnight PT)`;
}

function progressBarColor(pct: number): string {
  if (pct >= 90) return 'bg-red-600';
  if (pct >= 70) return 'bg-amber-500';
  return 'bg-blue-700';
}

export function ApiQuotasView({
  syncToken,
  secrets,
  onSaveSecrets,
}: ApiQuotasViewProps) {
  // Firestore live telemetry (0 extra Firestore reads)
  const [fsStats, setFsStats] = useState<FirestoreDailyStats>(() => getFirestoreDailyStats());

  // Gemini server pool summary
  const [summary, setSummary] = useState<GeminiQuotaSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  // Editable Gemini key pool
  const [geminiKeys, setGeminiKeys] = useState<GeminiApiKeyConfig[]>(
    secrets.geminiApiKeys || []
  );
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [addingGemini, setAddingGemini] = useState(
    (secrets.geminiApiKeys || []).length === 0
  );
  const [newLabel, setNewLabel] = useState('Gemini Key #1');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [newDailyLimit, setNewDailyLimit] = useState(1500);

  const [savingPool, setSavingPool] = useState(false);
  const [poolNotice, setPoolNotice] = useState('');
  const [poolError, setPoolError] = useState('');
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});

  // Marketplace & Platform APIs
  const [collabKey, setCollabKey] = useState(secrets.collaboratorApiKey || '');
  const [linkioKey, setLinkioKey] = useState(secrets.linkioApiKey || '');
  const [linkioMode, setLinkioMode] = useState<'full_api' | 'mcp'>(
    secrets.linkioAccessMode ||
      (secrets.linkioApiKey?.trim().startsWith('acc_') ? 'full_api' : 'mcp')
  );
  const [growwerKey, setGrowwerKey] = useState(secrets.growwerApiKey || '');
  const [linkwatcherKey, setLinkwatcherKey] = useState(secrets.linkwatcherApiKey || '');
  const [linkavistaKey, setLinkavistaKey] = useState(secrets.linkavistaApiKey || '');
  const [semjuicePublicKey, setSemjuicePublicKey] = useState(secrets.semjuicePublicKey || '');
  const [semjuiceSecretKey, setSemjuiceSecretKey] = useState(secrets.semjuiceSecretKey || '');
  const [semjuiceApiBaseUrl, setSemjuiceApiBaseUrl] = useState(secrets.semjuiceApiBaseUrl || '');
  const [customApis, setCustomApis] = useState<CustomLookupApiConfig[]>(
    secrets.customLookupApis || []
  );
  const [addingCustom, setAddingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customProtocol, setCustomProtocol] = useState<'full_api' | 'mcp' | 'rest_get'>('full_api');
  const [customAuthScheme, setCustomAuthScheme] = useState<'bearer' | 'x_api_key'>('bearer');
  const [customApiKey, setCustomApiKey] = useState('');
  const [savingPlatforms, setSavingPlatforms] = useState(false);
  const [platformNotice, setPlatformNotice] = useState('');
  const [testingCollab, setTestingCollab] = useState(false);
  const [collabTestResult, setCollabTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingLinkavista, setTestingLinkavista] = useState(false);
  const [linkavistaTestResult, setLinkavistaTestResult] = useState<{
    ok: boolean;
    sandbox?: boolean;
    message: string;
  } | null>(null);
  const [testingSemjuice, setTestingSemjuice] = useState(false);
  const [semjuiceTestResult, setSemjuiceTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setFsStats(getFirestoreDailyStats());
    return subscribeFirestoreStats(setFsStats);
  }, []);

  useEffect(() => {
    setGeminiKeys(secrets.geminiApiKeys || []);
    setCollabKey(secrets.collaboratorApiKey || '');
    setLinkioKey(secrets.linkioApiKey || '');
    setLinkioMode(
      secrets.linkioAccessMode ||
        (secrets.linkioApiKey?.trim().startsWith('acc_') ? 'full_api' : 'mcp')
    );
    setGrowwerKey(secrets.growwerApiKey || '');
    setLinkwatcherKey(secrets.linkwatcherApiKey || '');
    setLinkavistaKey(secrets.linkavistaApiKey || '');
    setSemjuicePublicKey(secrets.semjuicePublicKey || '');
    setSemjuiceSecretKey(secrets.semjuiceSecretKey || '');
    setSemjuiceApiBaseUrl(secrets.semjuiceApiBaseUrl || '');
    setCustomApis(secrets.customLookupApis || []);
    if ((secrets.geminiApiKeys || []).length > 0) {
      setNewLabel(`Gemini Key #${(secrets.geminiApiKeys || []).length + 1}`);
    }
  }, [secrets]);

  const fetchSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const qs = syncToken ? `?token=${encodeURIComponent(syncToken)}` : '';
      const resp = await fetch(`/api/quotas/summary${qs}`);
      if (!resp.ok) return;
      const data = (await resp.json()) as { summary?: GeminiQuotaSummary };
      if (data.summary) setSummary(data.summary);
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingSummary(false);
    }
  }, [syncToken]);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary]);

  async function persistAndSyncPool(nextKeys: GeminiApiKeyConfig[], successMsg: string) {
    setSavingPool(true);
    setPoolError('');
    setPoolNotice('');
    try {
      const cleanList = nextKeys.slice(0, 10).map((k, idx) => ({
        id: k.id || `gem_${idx + 1}`,
        label: (k.label || `Gemini Key #${idx + 1}`).trim(),
        apiKey: k.apiKey.trim(),
        dailyLimit: Math.max(1, Math.min(1000000, Number(k.dailyLimit) || 1500)),
        enabled: k.enabled !== false,
      }));

      await onSaveSecrets({
        growwerApiKey: growwerKey,
        linkioApiKey: linkioKey,
        linkioAccessMode: linkioMode,
        collaboratorApiKey: collabKey,
        linkwatcherApiKey: linkwatcherKey,
        linkavistaApiKey: linkavistaKey,
        semjuicePublicKey,
        semjuiceSecretKey,
        semjuiceApiBaseUrl,
        customLookupApis: customApis,
        geminiApiKeys: cleanList,
      });

      if (syncToken) {
        const resp = await fetch('/api/quotas/sync-keys', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-sync-token': syncToken,
          },
          body: JSON.stringify({ syncToken, geminiKeys: cleanList }),
        });
        const data = (await resp.json()) as { summary?: GeminiQuotaSummary };
        if (data.summary) setSummary(data.summary);
      }
      setPoolNotice(successMsg);
    } catch (err) {
      setPoolError(err instanceof Error ? err.message : 'Failed to save Gemini keys');
    } finally {
      setSavingPool(false);
    }
  }

  async function handleAddGeminiKey(e: React.FormEvent) {
    e.preventDefault();
    const cleanKey = newKeyValue.trim();
    if (cleanKey.length < 12) {
      setPoolError('Please enter a valid Gemini API key (AIza...).');
      return;
    }
    if (geminiKeys.some((k) => k.apiKey.trim() === cleanKey)) {
      setPoolError('This Gemini API key is already in your pool.');
      return;
    }
    const nextEntry: GeminiApiKeyConfig = {
      id: `gem_${Date.now().toString(36)}`,
      label: newLabel.trim() || `Gemini Key #${geminiKeys.length + 1}`,
      apiKey: cleanKey,
      dailyLimit: Math.max(1, Math.min(1000000, Number(newDailyLimit) || 1500)),
      enabled: true,
    };
    const nextList = [...geminiKeys, nextEntry].slice(0, 10);
    setGeminiKeys(nextList);
    setNewKeyValue('');
    setNewLabel(`Gemini Key #${nextList.length + 1}`);
    setAddingGemini(false);
    await persistAndSyncPool(
      nextList,
      `Added "${nextEntry.label}" and activated automatic failover.`
    );
  }

  function moveKey(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= geminiKeys.length) return;
    const copy = [...geminiKeys];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setGeminiKeys(copy);
  }

  async function handleTestGeminiKey(id: string, apiKey: string) {
    if (!apiKey.trim()) return;
    setTestingKeyId(id);
    try {
      const resp = await fetch('/api/quotas/test-gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      const data = await resp.json();
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: Boolean(data.ok),
          message: data.message || data.error || 'Checked',
        },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          message: err instanceof Error ? err.message : 'Test request failed',
        },
      }));
    } finally {
      setTestingKeyId(null);
    }
  }

  async function handleResetGeminiCounter(fingerprint?: string) {
    try {
      const resp = await fetch('/api/quotas/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(syncToken ? { 'x-sync-token': syncToken } : {}),
        },
        body: JSON.stringify({ syncToken, fingerprint }),
      });
      const data = (await resp.json()) as { summary?: GeminiQuotaSummary };
      if (data.summary) setSummary(data.summary);
    } catch {
      // Ignore error
    }
  }

  async function handleTestCollaborator() {
    if (!collabKey.trim()) return;
    setTestingCollab(true);
    setCollabTestResult(null);
    try {
      const resp = await fetch('/api/platforms/collaborator/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: collabKey.trim() }),
      });
      const data = await resp.json();
      setCollabTestResult({
        ok: Boolean(data.ok),
        message: data.message || data.error || 'Checked',
      });
    } catch (err) {
      setCollabTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingCollab(false);
    }
  }

  async function handleTestLinkavista() {
    if (!linkavistaKey.trim()) return;
    setTestingLinkavista(true);
    setLinkavistaTestResult(null);
    try {
      const resp = await fetch('/api/platforms/linkavista/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: linkavistaKey.trim() }),
      });
      const data = await resp.json();
      setLinkavistaTestResult({
        ok: Boolean(data.ok),
        sandbox: Boolean(data.sandbox),
        message: data.message || data.error || 'Checked',
      });
    } catch (err) {
      setLinkavistaTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingLinkavista(false);
    }
  }

  async function handleTestSemjuice() {
    if (!semjuicePublicKey.trim() || !semjuiceSecretKey.trim()) return;
    setTestingSemjuice(true);
    setSemjuiceTestResult(null);
    try {
      const resp = await fetch('/api/platforms/semjuice/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicKey: semjuicePublicKey.trim(),
          secretKey: semjuiceSecretKey.trim(),
          baseUrl: semjuiceApiBaseUrl.trim(),
        }),
      });
      const data = await resp.json();
      setSemjuiceTestResult({
        ok: Boolean(data.ok),
        message: data.message || data.error || 'Checked',
      });
    } catch (err) {
      setSemjuiceTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingSemjuice(false);
    }
  }

  function handleAddCustomApi() {
    if (!customName.trim() || !customUrl.trim()) return;
    const next: CustomLookupApiConfig = {
      id: `custom_${Date.now().toString(36)}`,
      name: customName.trim().slice(0, 80),
      endpointUrl: customUrl.trim().slice(0, 500),
      apiKey: customApiKey.trim().slice(0, 256),
      protocol: customProtocol,
      authScheme: customAuthScheme,
      enabled: true,
    };
    setCustomApis((prev) => [...prev, next].slice(0, 15));
    setCustomName('');
    setCustomUrl('');
    setCustomApiKey('');
    setAddingCustom(false);
  }

  async function handleSavePlatformApis(e: React.FormEvent) {
    e.preventDefault();
    setSavingPlatforms(true);
    setPlatformNotice('');
    try {
      await onSaveSecrets({
        collaboratorApiKey: collabKey.trim(),
        linkioApiKey: linkioKey.trim(),
        linkioAccessMode: linkioMode,
        growwerApiKey: growwerKey.trim(),
        linkwatcherApiKey: linkwatcherKey.trim(),
        linkavistaApiKey: linkavistaKey.trim(),
        semjuicePublicKey: semjuicePublicKey.trim(),
        semjuiceSecretKey: semjuiceSecretKey.trim(),
        semjuiceApiBaseUrl: semjuiceApiBaseUrl.trim(),
        customLookupApis: customApis,
        geminiApiKeys: geminiKeys,
      });
      setPlatformNotice('Platform API & MCP keys saved privately.');
    } finally {
      setSavingPlatforms(false);
    }
  }

  // Computed quota percentages
  const geminiCallsToday = summary?.totalCallsToday ?? 0;
  const geminiCombinedLimit = Math.max(1, summary?.combinedDailyLimit ?? 1500);
  const geminiPct = Math.min(100, Math.round((geminiCallsToday / geminiCombinedLimit) * 100));

  const fsReadPct = Math.min(
    100,
    Math.round((fsStats.readsToday / FIRESTORE_FREE_TIER_LIMITS.readsPerDay) * 100)
  );
  const fsWritePct = Math.min(
    100,
    Math.round((fsStats.writesToday / FIRESTORE_FREE_TIER_LIMITS.writesPerDay) * 100)
  );

  const envOnlySlots = (summary?.keys || []).filter((k) => k.source === 'env');
  const summaryByKeyId = new Map<string, GeminiSlotSummary>();
  for (const s of summary?.keys || []) {
    if (s.source === 'user') summaryByKeyId.set(s.id, s);
  }

  const endpointEntries = Object.entries(summary?.endpointCounts || {}).sort(
    (a, b) => b[1] - a[1]
  );

  return (
    <div className="space-y-6">
      {/* 1. Daily Quota Meters: Gemini API + Firestore Reads + Firestore Writes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Gemini API Daily Usage */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Gemini API Calls Today
                </h2>
                <p className="text-xs text-slate-500">
                  Active: <span className="font-medium text-slate-700">{summary?.activeKeyLabel || 'Checking...'}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void fetchSummary()}
                disabled={loadingSummary}
                title="Refresh Gemini usage"
                className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => void handleResetGeminiCounter()}
                title="Reset all Gemini counters today"
                className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-mono tabular-nums font-bold text-slate-900">
                {geminiCallsToday.toLocaleString()}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                / {geminiCombinedLimit.toLocaleString()} daily cap ({geminiPct}%)
              </span>
            </div>
            <div className="mt-2 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${progressBarColor(geminiPct)}`}
                style={{ width: `${geminiPct}%` }}
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              OK: {summary?.totalSuccessToday ?? 0} · Err: {summary?.totalErrorsToday ?? 0}
            </span>
            <span>Resets in {formatResetCountdown(summary?.nextResetAtIso)}</span>
          </div>
        </div>

        {/* Firestore Reads Today */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-slate-700 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Firestore Reads Today
                </h2>
                <p className="text-xs text-slate-500">
                  Spark Free Tier (0 real-time listeners active)
                </p>
              </div>
            </div>
            <span className="text-xs font-mono text-slate-500">{fsStats.pacificDate}</span>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-mono tabular-nums font-bold text-slate-900">
                {fsStats.readsToday.toLocaleString()}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                / {FIRESTORE_FREE_TIER_LIMITS.readsPerDay.toLocaleString()} ({fsReadPct}%)
              </span>
            </div>
            <div className="mt-2 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${progressBarColor(fsReadPct)}`}
                style={{ width: `${fsReadPct}%` }}
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              Sites {fsStats.breakdown.sitesReads} · Plat {fsStats.breakdown.platformsReads} · Camp{' '}
              {fsStats.breakdown.campaignsReads}
            </span>
            <span>Resets in {formatResetCountdown(getPacificResetIso())}</span>
          </div>
        </div>

        {/* Firestore Writes & Deletes Today */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Activity className="w-4 h-4 text-emerald-700 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Firestore Writes Today
                </h2>
                <p className="text-xs text-slate-500">
                  Includes updates &amp; deletes (Live Sheet stays 0 writes)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFsStats(resetFirestoreDailyStats())}
              title="Reset local Firestore counter"
              className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-mono tabular-nums font-bold text-slate-900">
                {fsStats.writesToday.toLocaleString()}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                / {FIRESTORE_FREE_TIER_LIMITS.writesPerDay.toLocaleString()} ({fsWritePct}%)
              </span>
            </div>
            <div className="mt-2 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${progressBarColor(fsWritePct)}`}
                style={{ width: `${fsWritePct}%` }}
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              Sites {fsStats.breakdown.sitesWrites} · Camp {fsStats.breakdown.campaignsWrites} · Del{' '}
              {fsStats.deletesToday}
            </span>
            <span>Real-time limit: 50,000/day</span>
          </div>
        </div>
      </div>

      {/* 2. Multiple Gemini API Keys (Auto-Failover Pool) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Multiple Gemini API Keys (Automatic Quota Failover Pool)
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              Add multiple Gemini API keys below with per-key daily call limits. When Priority Key #1 finishes its daily calls or hits rate limit, SemitynJournal automatically switches to Key #2, Key #3, and finally the workspace default key with zero interruption.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAddingGemini((v) => !v)}
              disabled={geminiKeys.length >= 10}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Gemini API Key
            </button>
            <button
              type="button"
              onClick={() =>
                void persistAndSyncPool(geminiKeys, 'Gemini API key pool & priority order saved.')
              }
              disabled={savingPool}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {savingPool ? 'Saving...' : 'Save Key Pool'}
            </button>
          </div>
        </div>

        {/* Add New Gemini Key Inline Form */}
        {addingGemini && (
          <form
            onSubmit={handleAddGeminiKey}
            className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3"
          >
            <div className="text-xs font-semibold text-slate-900">
              Add Backup or Platform-Dedicated Gemini Key ({geminiKeys.length}/10)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <label className="md:col-span-3 block text-xs font-medium text-slate-700">
                Key Label (e.g. Linkio Key / Account 2)
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Gemini Key #1"
                  className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                />
              </label>
              <label className="md:col-span-5 block text-xs font-medium text-slate-700">
                Gemini API Key (AIza...)
                <input
                  type="password"
                  value={newKeyValue}
                  onChange={(e) => setNewKeyValue(e.target.value)}
                  placeholder="AIzaSy..."
                  className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                />
              </label>
              <label className="md:col-span-2 block text-xs font-medium text-slate-700">
                Daily Call Cap
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  value={newDailyLimit}
                  onChange={(e) => setNewDailyLimit(Number(e.target.value) || 1500)}
                  className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums"
                />
              </label>
              <div className="md:col-span-2 flex gap-2">
                <button
                  type="submit"
                  disabled={savingPool || newKeyValue.trim().length < 12}
                  className="w-full px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40"
                >
                  Add &amp; Activate
                </button>
              </div>
            </div>
          </form>
        )}

        {poolError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {poolError}
          </div>
        )}
        {poolNotice && (
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{poolNotice}</span>
          </div>
        )}

        {/* Priority Key Table */}
        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-3">Order</th>
                <th className="py-2.5 px-3">Label</th>
                <th className="py-2.5 px-3">API Key</th>
                <th className="py-2.5 px-3 text-right">Daily Limit</th>
                <th className="py-2.5 px-3 text-right">Used Today</th>
                <th className="py-2.5 px-3">Failover Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {geminiKeys.map((entry, idx) => {
                const live = summaryByKeyId.get(entry.id);
                const calls = live?.callsToday ?? 0;
                const limit = Math.max(1, Number(entry.dailyLimit) || 1500);
                const exhausted = Boolean(live?.exhausted) || calls >= limit;
                const revealed = Boolean(revealedIds[entry.id]);
                const testRes = testResults[entry.id];

                return (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 font-mono text-slate-700">
                        <span className="w-5 font-semibold">#{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => moveKey(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Move up"
                          className="p-0.5 text-slate-400 hover:text-slate-900 disabled:opacity-25"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveKey(idx, 1)}
                          disabled={idx === geminiKeys.length - 1}
                          aria-label="Move down"
                          className="p-0.5 text-slate-400 hover:text-slate-900 disabled:opacity-25"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 min-w-[140px]">
                      <input
                        type="text"
                        value={entry.label}
                        onChange={(e) =>
                          setGeminiKeys((prev) =>
                            prev.map((k) =>
                              k.id === entry.id ? { ...k, label: e.target.value } : k
                            )
                          )
                        }
                        className="w-full px-2 py-1 border border-slate-200 rounded text-xs text-slate-900"
                      />
                    </td>
                    <td className="py-2.5 px-3 min-w-[200px]">
                      <div className="flex items-center gap-1.5">
                        <input
                          type={revealed ? 'text' : 'password'}
                          value={entry.apiKey}
                          onChange={(e) =>
                            setGeminiKeys((prev) =>
                              prev.map((k) =>
                                k.id === entry.id ? { ...k, apiKey: e.target.value } : k
                              )
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded text-xs font-mono text-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => ({
                              ...prev,
                              [entry.id]: !prev[entry.id],
                            }))
                          }
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Toggle key visibility"
                        >
                          {revealed ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      {testRes && (
                        <div
                          className={`mt-1 flex items-center gap-1 text-[11px] ${
                            testRes.ok ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {testRes.ok ? (
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                          ) : (
                            <XCircle className="w-3 h-3 shrink-0" />
                          )}
                          <span className="truncate max-w-[200px]">{testRes.message}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={1}
                        max={1000000}
                        value={entry.dailyLimit}
                        onChange={(e) =>
                          setGeminiKeys((prev) =>
                            prev.map((k) =>
                              k.id === entry.id
                                ? { ...k, dailyLimit: Number(e.target.value) || 1500 }
                                : k
                            )
                          )
                        }
                        className="w-20 px-2 py-1 border border-slate-200 rounded text-right font-mono tabular-nums text-xs"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {calls.toLocaleString()} / {limit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {!entry.enabled ? (
                        <span className="text-slate-400 font-medium">Paused</span>
                      ) : exhausted ? (
                        <span className="text-amber-700 font-medium">
                          Limit Reached · Auto-Switched
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium">Ready / Active</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => void handleTestGeminiKey(entry.id, entry.apiKey)}
                        disabled={testingKeyId === entry.id}
                        className="font-medium text-blue-700 hover:underline disabled:opacity-40"
                      >
                        {testingKeyId === entry.id ? 'Testing...' : 'Test'}
                      </button>
                      {live && calls > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleResetGeminiCounter(live.fingerprint)}
                          className="font-medium text-slate-600 hover:underline"
                        >
                          Reset
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setGeminiKeys((prev) =>
                            prev.map((k) =>
                              k.id === entry.id ? { ...k, enabled: !k.enabled } : k
                            )
                          )
                        }
                        className="font-medium text-slate-700 hover:underline"
                      >
                        {entry.enabled ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setGeminiKeys((prev) => prev.filter((k) => k.id !== entry.id))
                        }
                        className="text-slate-400 hover:text-red-600 align-middle"
                        aria-label={`Remove ${entry.label}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {/* Workspace Fallback Env Keys */}
              {envOnlySlots.map((ek) => (
                <tr key={ek.id} className="bg-slate-50/50">
                  <td className="py-2.5 px-3 font-mono text-slate-500">Fallback</td>
                  <td className="py-2.5 px-3 font-medium text-slate-700">{ek.label}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-500">{ek.maskedKey}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    {ek.dailyLimit.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                    {ek.callsToday.toLocaleString()} / {ek.dailyLimit.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {ek.exhausted ? (
                      <span className="text-amber-700 font-medium">Limit Reached</span>
                    ) : (
                      <span className="text-slate-700 font-medium">Server Backup Ready</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-400">Managed by Server</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Endpoint Usage Breakdown + Auto-Failover Rotation Log */}
        {(endpointEntries.length > 0 || (summary?.recentRotations || []).length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
            {endpointEntries.length > 0 && (
              <div className="p-4 border border-slate-200 rounded-lg space-y-2">
                <div className="text-xs font-semibold text-slate-900">
                  Today&apos;s Gemini Calls by Feature
                </div>
                <div className="space-y-1.5 text-xs">
                  {endpointEntries.map(([ep, count]) => (
                    <div key={ep} className="flex items-center justify-between text-slate-600">
                      <span className="font-mono">{ep}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {(summary?.recentRotations || []).length > 0 && (
              <div className="p-4 border border-slate-200 rounded-lg space-y-2">
                <div className="text-xs font-semibold text-slate-900">
                  Automatic Failover Switch History
                </div>
                <div className="space-y-1.5 text-xs">
                  {(summary?.recentRotations || []).slice(0, 6).map((rot, idx) => (
                    <div key={`${rot.at}_${idx}`} className="text-slate-600">
                      <span className="font-medium text-slate-900">{rot.fromLabel}</span>{' '}
                      → <span className="font-medium text-blue-700">{rot.toLabel}</span>{' '}
                      <span className="text-slate-400">
                        ({new Date(rot.at).toLocaleTimeString()})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Platform & Marketplace Read/Write APIs */}
      <form
        onSubmit={handleSavePlatformApis}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-slate-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Marketplace Platform APIs &amp; MCP Connections
              </h2>
              <p className="text-xs text-slate-500">
                All platform Read/Write keys synced cleanly with Check From Platform, Campaign Runner, and the Chrome Extension.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAddingCustom((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Custom MCP / API
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">
                Collaborator.pro API v2 Personal Token
              </label>
              <button
                type="button"
                onClick={() => void handleTestCollaborator()}
                disabled={testingCollab || !collabKey.trim()}
                className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-40"
              >
                {testingCollab ? 'Testing...' : 'Test Token'}
              </button>
            </div>
            <input
              type="password"
              value={collabKey}
              onChange={(e) => setCollabKey(e.target.value)}
              placeholder="Collaborator personal API token"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
            />
            {collabTestResult && (
              <div
                className={`flex items-center gap-1.5 text-xs ${
                  collabTestResult.ok ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {collabTestResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{collabTestResult.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700">
                Linkio API / MCP Key
              </label>
              <select
                value={linkioMode}
                onChange={(e) => setLinkioMode(e.target.value as 'full_api' | 'mcp')}
                aria-label="Linkio access mode"
                className="px-2 py-0.5 border border-slate-200 rounded text-[11px] bg-white text-slate-700"
              >
                <option value="full_api">Full Access API (acc_...)</option>
                <option value="mcp">MCP Access (pub_...)</option>
              </select>
            </div>
            <input
              type="password"
              value={linkioKey}
              onChange={(e) => {
                const v = e.target.value;
                setLinkioKey(v);
                if (v.trim().startsWith('acc_')) setLinkioMode('full_api');
              }}
              placeholder={linkioMode === 'full_api' ? 'acc_...' : 'pub_...'}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
            />
          </div>

          <label className="block text-xs font-medium text-slate-700 space-y-1.5">
            <span>Growwer API v1 Key</span>
            <input
              type="password"
              value={growwerKey}
              onChange={(e) => setGrowwerKey(e.target.value)}
              placeholder="gw_sk_..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
            />
          </label>

          <label className="block text-xs font-medium text-slate-700 space-y-1.5">
            <span>Linkwatcher Partner API / MCP Key</span>
            <input
              type="password"
              value={linkwatcherKey}
              onChange={(e) => setLinkwatcherKey(e.target.value)}
              placeholder="lw_live_..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
            />
          </label>

          <div className="space-y-1.5 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700">
                Linkavista Publisher API Key (Header: X-API-Key · Secret not required)
              </label>
              <button
                type="button"
                onClick={() => void handleTestLinkavista()}
                disabled={testingLinkavista || !linkavistaKey.trim()}
                className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-40"
              >
                {testingLinkavista ? 'Testing...' : 'Test Key'}
              </button>
            </div>
            <input
              type="password"
              value={linkavistaKey}
              onChange={(e) => setLinkavistaKey(e.target.value)}
              placeholder="lav_..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
            />
            <p className="text-[11px] text-slate-500">
              Stored privately in your workspace. On Linkavista, click &ldquo;Switch to real mode&rdquo; when you are ready for live submissions (Sandbox calls are simulated).
            </p>
            {linkavistaTestResult && (
              <div
                className={`flex items-center gap-1.5 text-xs ${
                  linkavistaTestResult.ok
                    ? linkavistaTestResult.sandbox
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                    : 'text-red-600'
                }`}
              >
                {linkavistaTestResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{linkavistaTestResult.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-2 md:col-span-2 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700">
                SEMJuice Publisher API (app.semjuice.com)
              </label>
              <button
                type="button"
                onClick={() => void handleTestSemjuice()}
                disabled={testingSemjuice || !semjuicePublicKey.trim() || !semjuiceSecretKey.trim()}
                className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-40"
              >
                {testingSemjuice ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <input
                type="password"
                value={semjuicePublicKey}
                onChange={(e) => setSemjuicePublicKey(e.target.value)}
                placeholder="Public API key"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
              />
              <input
                type="password"
                value={semjuiceSecretKey}
                onChange={(e) => setSemjuiceSecretKey(e.target.value)}
                placeholder="Secret API key"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </div>
            <input
              type="url"
              value={semjuiceApiBaseUrl}
              onChange={(e) => setSemjuiceApiBaseUrl(e.target.value)}
              placeholder="API Endpoint URL from your app.semjuice.com API docs (e.g. https://app.semjuice.com/api/...)"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
            />
            <p className="text-[11px] text-slate-500">
              Stored privately in your workspace (never hardcoded in app code). Because SEMJuice&apos;s API docs are private behind login, paste your exact <span className="font-mono">https://*.semjuice.com/...</span> endpoint URL from inside your account to enable live API testing &amp; sync.
            </p>
            {semjuiceTestResult && (
              <div
                className={`flex items-center gap-1.5 text-xs ${
                  semjuiceTestResult.ok ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {semjuiceTestResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{semjuiceTestResult.message}</span>
              </div>
            )}
          </div>
        </div>

        {addingCustom && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Platform Name"
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              />
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://mcp.example.com/mcp"
                className="lg:col-span-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
              />
              <select
                value={customProtocol}
                onChange={(e) =>
                  setCustomProtocol(e.target.value as 'full_api' | 'mcp' | 'rest_get')
                }
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              >
                <option value="full_api">Full Access API (REST)</option>
                <option value="mcp">MCP JSON-RPC</option>
                <option value="rest_get">REST JSON GET</option>
              </select>
              <select
                value={customAuthScheme}
                onChange={(e) => setCustomAuthScheme(e.target.value as 'bearer' | 'x_api_key')}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              >
                <option value="bearer">Authorization: Bearer</option>
                <option value="x_api_key">Header: X-Api-Key</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="password"
                value={customApiKey}
                onChange={(e) => setCustomApiKey(e.target.value)}
                placeholder="Read API / MCP Token"
                className="flex-1 min-w-[220px] px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleAddCustomApi}
                disabled={!customName.trim() || !customUrl.trim()}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40"
              >
                Add to List
              </button>
            </div>
          </div>
        )}

        {customApis.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2 px-3">Custom Platform</th>
                  <th className="py-2 px-3">Endpoint</th>
                  <th className="py-2 px-3">Protocol</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customApis.map((cfg) => (
                  <tr key={cfg.id}>
                    <td className="py-2 px-3 font-medium text-slate-900">{cfg.name}</td>
                    <td className="py-2 px-3 font-mono text-slate-600 truncate max-w-[280px]">
                      {cfg.endpointUrl}
                    </td>
                    <td className="py-2 px-3 text-slate-600 uppercase">
                      {cfg.protocol} · {cfg.authScheme}
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          setCustomApis((prev) =>
                            prev.map((x) =>
                              x.id === cfg.id ? { ...x, enabled: !x.enabled } : x
                            )
                          )
                        }
                        className={`mr-3 font-medium ${
                          cfg.enabled ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {cfg.enabled ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomApis((prev) => prev.filter((x) => x.id !== cfg.id))
                        }
                        className="text-slate-400 hover:text-red-600 align-middle"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <span className="text-xs text-emerald-700 font-medium">{platformNotice}</span>
          <button
            type="submit"
            disabled={savingPlatforms}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            {savingPlatforms ? 'Saving Platform Keys...' : 'Save Platform APIs'}
          </button>
        </div>
      </form>
    </div>
  );
}
