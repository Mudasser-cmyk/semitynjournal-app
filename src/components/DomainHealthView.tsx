import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  ShieldX,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { normalizeDomain } from '../data/platformPresets';
import type { DomainHealthResult, PlatformKnownSite, PublisherSite } from '../types';
import { downloadCsv } from '../utils/exportCsv';

interface DomainHealthViewProps {
  sites: PublisherSite[];
  knownSites: PlatformKnownSite[];
  syncToken: string;
  onLogAction: (action: string, summary: string) => void;
  onQueueHealthJob: (domains: string[]) => Promise<void>;
}

export function DomainHealthView({
  sites,
  knownSites,
  syncToken,
  onLogAction,
  onQueueHealthJob,
}: DomainHealthViewProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Record<string, DomainHealthResult>>({});
  const [checking, setChecking] = useState(false);
  const [queuing, setQueuing] = useState(false);
  const [notice, setNotice] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'healthy' | 'issues' | 'unchecked'>('all');

  const platformCountByDomain = useMemo(() => {
    const map = new Map<string, number>();
    for (const k of knownSites) {
      const d = normalizeDomain(k.domain);
      if (!d) continue;
      map.set(d, (map.get(d) || 0) + 1);
    }
    return map;
  }, [knownSites]);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((s) => {
      if (q && !s.domain.toLowerCase().includes(q) && !s.niche.toLowerCase().includes(q)) {
        return false;
      }
      const res = results[normalizeDomain(s.domain)];
      if (filterMode === 'healthy') return Boolean(res && res.ok && res.issues.length === 0);
      if (filterMode === 'issues') return Boolean(res && (!res.ok || res.issues.length > 0));
      if (filterMode === 'unchecked') return !res;
      return true;
    });
  }, [sites, search, results, filterMode]);

  const stats = useMemo(() => {
    const vals = Object.values(results);
    const healthy = vals.filter((v) => v.ok && v.issues.length === 0).length;
    const warnings = vals.filter((v) => v.ok && v.issues.length > 0).length;
    const down = vals.filter((v) => !v.ok).length;
    const avgScore =
      vals.length > 0
        ? Math.round(vals.reduce((sum, v) => sum + v.qualityScore, 0) / vals.length)
        : 0;
    return { checked: vals.length, healthy, warnings, down, avgScore };
  }, [results]);

  function toggleOne(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function selectBatch(maxCount = 25) {
    setSelectedIds(filteredSites.slice(0, maxCount).map((s) => s.id));
  }

  async function runCheck(targetSites: PublisherSite[]) {
    if (targetSites.length === 0 || checking) return;
    setChecking(true);
    setNotice('');
    try {
      const payload = targetSites.slice(0, 60).map((s) => ({
        domain: s.domain,
        url: s.url,
        dr: s.dr,
        traffic: s.traffic,
      }));
      const resp = await fetch('/api/health-check/domains', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(syncToken ? { 'x-sync-token': syncToken } : {}),
        },
        body: JSON.stringify({ domains: payload }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        results?: DomainHealthResult[];
        error?: string;
      };
      if (!resp.ok || !json.ok || !Array.isArray(json.results)) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      setResults((prev) => {
        const next = { ...prev };
        for (const r of json.results!) {
          next[normalizeDomain(r.domain)] = r;
        }
        return next;
      });
      const downCount = json.results.filter((r) => !r.ok).length;
      setNotice(
        `Checked ${json.results.length} domain(s) · ${json.results.length - downCount} reachable, ${downCount} error(s).`
      );
      onLogAction(
        'health_check',
        `Ran domain health check on ${json.results.length} site(s) (${downCount} down/error).`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Health check failed.');
    } finally {
      setChecking(false);
    }
  }

  async function handleQueueJob() {
    const targets =
      selectedIds.length > 0
        ? sites.filter((s) => selectedIds.includes(s.id))
        : filteredSites.slice(0, 40);
    if (targets.length === 0 || queuing) return;
    setQueuing(true);
    setNotice('');
    try {
      await onQueueHealthJob(targets.map((s) => s.domain));
      setNotice(`Queued background health check job for ${targets.length} domain(s) in Agency Hub.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to queue job.');
    } finally {
      setQueuing(false);
    }
  }

  function handleExportCsv() {
    const headers = [
      'Domain',
      'DR',
      'DA',
      'Traffic',
      'ListedPlatforms',
      'Status',
      'SSL',
      'Noindex',
      'ResponseMs',
      'QualityScore',
      'Issues',
    ];
    const rows = sites.map((s) => {
      const r = results[normalizeDomain(s.domain)];
      return [
        s.domain,
        s.dr,
        s.da,
        s.traffic,
        platformCountByDomain.get(normalizeDomain(s.domain)) || 0,
        r ? (r.ok ? `HTTP ${r.statusCode}` : `DOWN (${r.statusCode || 'ERR'})`) : 'Not Checked',
        r ? (r.sslValid ? 'Valid' : 'Missing') : '',
        r ? (r.noindexWarning ? 'YES' : 'No') : '',
        r ? r.responseMs : '',
        r ? r.qualityScore : '',
        r ? r.issues.join(' | ') : '',
      ];
    });
    downloadCsv('semitynjournal-domain-health.csv', headers, rows);
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Domain Health &amp; Pre-Upload Quality Check
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Verify HTTP status, HTTPS/SSL validity, redirects, meta noindex tags, response speed, and cross-platform duplicates before uploading to marketplaces.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void handleQueueJob()}
              disabled={queuing || sites.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-50"
            >
              <Zap className="w-3.5 h-3.5" />
              {queuing ? 'Queuing...' : 'Queue Background Job'}
            </button>
            <button
              type="button"
              onClick={() =>
                void runCheck(
                  selectedIds.length > 0
                    ? sites.filter((s) => selectedIds.includes(s.id))
                    : filteredSites.slice(0, 20)
                )
              }
              disabled={checking || sites.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              {checking
                ? 'Checking...'
                : selectedIds.length > 0
                  ? `Check Selected (${selectedIds.length})`
                  : 'Check First 20 Sites'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-3">
            <div className="text-[11px] text-slate-500">Checked</div>
            <div className="mt-0.5 text-xl font-mono tabular-nums font-semibold text-slate-900">
              {stats.checked}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[11px] text-slate-500">Healthy</div>
            <div className="mt-0.5 text-xl font-mono tabular-nums font-semibold text-emerald-700">
              {stats.healthy}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[11px] text-slate-500">Warnings</div>
            <div className="mt-0.5 text-xl font-mono tabular-nums font-semibold text-amber-700">
              {stats.warnings}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[11px] text-slate-500">Unreachable / Error</div>
            <div className="mt-0.5 text-xl font-mono tabular-nums font-semibold text-red-700">
              {stats.down}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[11px] text-slate-500">Avg Quality Score</div>
            <div className="mt-0.5 text-xl font-mono tabular-nums font-semibold text-slate-900">
              {stats.checked > 0 ? `${stats.avgScore}/100` : '—'}
            </div>
          </div>
        </div>

        {notice && (
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
            {notice}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter domain or niche..."
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white w-56 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <div className="inline-flex border border-slate-200 rounded-lg overflow-hidden text-xs">
              {(['all', 'healthy', 'issues', 'unchecked'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFilterMode(m)}
                  className={`px-2.5 py-1.5 capitalize ${
                    filterMode === m
                      ? 'bg-slate-900 text-white font-medium'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => selectBatch(25)}
              className="text-blue-700 hover:underline font-medium"
            >
              Select Top 25
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-slate-500 hover:underline"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 w-9"></th>
                <th className="py-2.5 px-3 font-medium">Domain</th>
                <th className="py-2.5 px-3 font-medium">Metrics</th>
                <th className="py-2.5 px-3 font-medium">Platforms</th>
                <th className="py-2.5 px-3 font-medium">HTTP / SSL</th>
                <th className="py-2.5 px-3 font-medium">Speed</th>
                <th className="py-2.5 px-3 font-medium">Quality Score</th>
                <th className="py-2.5 px-3 font-medium">Warnings / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSites.slice(0, 120).map((s) => {
                const key = normalizeDomain(s.domain);
                const r = results[key];
                const platCount = platformCountByDomain.get(key) || 0;
                const checked = selectedIds.includes(s.id);
                return (
                  <tr key={s.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(s.id)}
                        className="rounded border-slate-300"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{s.domain}</div>
                      <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                        {r?.title || s.niche}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      DR {s.dr || 0} · DA {s.da || 0}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      {platCount > 0 ? `${platCount} listed` : 'Unlisted'}
                    </td>
                    <td className="py-2.5 px-3">
                      {!r ? (
                        <span className="text-slate-400">Not checked</span>
                      ) : r.ok ? (
                        <div className="flex items-center gap-1.5 text-emerald-700 font-medium">
                          {r.sslValid ? (
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ShieldX className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          )}
                          <span>
                            {r.statusCode} · {r.sslValid ? 'HTTPS' : 'No SSL'}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-red-700 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{r.statusCode > 0 ? `HTTP ${r.statusCode}` : 'Down'}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      {r ? `${r.responseMs}ms` : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums font-semibold">
                      {r ? (
                        <span
                          className={
                            r.qualityScore >= 80
                              ? 'text-emerald-700'
                              : r.qualityScore >= 50
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }
                        >
                          {r.qualityScore}/100
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[260px]">
                      {!r ? (
                        '—'
                      ) : r.issues.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Ready to upload
                        </span>
                      ) : (
                        <span className="text-amber-800">{r.issues.join(' · ')}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredSites.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No matching sites found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
