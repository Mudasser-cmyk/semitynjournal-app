import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  ShieldX,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { normalizeDomain } from '../data/platformPresets';
import type { DomainHealthResult, PlatformKnownSite, PublisherSite } from '../types';
import { downloadCsv } from '../utils/exportCsv';

interface BulkRankItem {
  domain: string;
  rank: number | null;
  tier: 'Top 50K' | 'Top 200K' | 'Top 500K' | 'Top 1M' | 'Outside Top 1M';
  collabEstimate: 'Very Likely 5K+' | 'Likely 5K+' | 'Borderline (Verify)' | 'Outside Top 1M';
  similarwebUrl: string;
  inTop1M: boolean;
}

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
  const [viewTab, setViewTab] = useState<'rank' | 'health'>('rank');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Record<string, DomainHealthResult>>({});
  const [checking, setChecking] = useState(false);
  const [queuing, setQueuing] = useState(false);
  const [notice, setNotice] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'healthy' | 'issues' | 'unchecked'>('all');

  // Bulk Global Rank (Tranco Top 1M) state
  const [rankInput, setRankInput] = useState('');
  const [rankChecking, setRankChecking] = useState(false);
  const [rankError, setRankError] = useState('');
  const [rankItems, setRankItems] = useState<BulkRankItem[]>([]);
  const [rankMeta, setRankMeta] = useState<{
    source: string;
    listDate: string;
    cached: boolean;
    totalChecked: number;
    rankedCount: number;
    likely5kCount: number;
    elapsedMs: number;
  } | null>(null);
  const [rankFilter, setRankFilter] = useState<'all' | 'likely5k' | 'top1m' | 'outside'>('all');
  const [rankSearch, setRankSearch] = useState('');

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

  const filteredRankItems = useMemo(() => {
    const q = rankSearch.trim().toLowerCase();
    return rankItems.filter((item) => {
      if (q && !item.domain.toLowerCase().includes(q)) return false;
      if (rankFilter === 'likely5k') {
        return item.collabEstimate === 'Very Likely 5K+' || item.collabEstimate === 'Likely 5K+';
      }
      if (rankFilter === 'top1m') return item.inTop1M;
      if (rankFilter === 'outside') return !item.inTop1M;
      return true;
    });
  }, [rankItems, rankFilter, rankSearch]);

  async function runBulkRankCheck(overrideDomains?: string[]) {
    const list =
      overrideDomains && overrideDomains.length > 0
        ? overrideDomains
        : rankInput
            .split(/[\r\n,\s;]+/)
            .map((s) => s.trim())
            .filter(Boolean);
    if (list.length === 0) {
      setRankError('Paste domains (one per line) or click "Check Master Inventory".');
      return;
    }
    setRankChecking(true);
    setRankError('');
    try {
      const resp = await fetch('/api/ranks/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domains: list.slice(0, 500) }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        source?: string;
        listDate?: string;
        cached?: boolean;
        totalChecked?: number;
        rankedCount?: number;
        likely5kCount?: number;
        elapsedMs?: number;
        results?: BulkRankItem[];
      };
      if (!resp.ok || !data.ok || !Array.isArray(data.results)) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      setRankItems(data.results);
      setRankMeta({
        source: data.source || 'Tranco Top 1M',
        listDate: data.listDate || '',
        cached: Boolean(data.cached),
        totalChecked: data.totalChecked ?? data.results.length,
        rankedCount: data.rankedCount ?? 0,
        likely5kCount: data.likely5kCount ?? 0,
        elapsedMs: data.elapsedMs ?? 0,
      });
      onLogAction(
        'bulk_rank_check',
        `Checked global rank for ${data.results.length} domain(s) (${data.rankedCount ?? 0} in Top 1M).`
      );
    } catch (err) {
      setRankError(err instanceof Error ? err.message : 'Bulk rank lookup failed.');
    } finally {
      setRankChecking(false);
    }
  }

  function handleExportRankCsv() {
    const headers = ['Domain', 'GlobalRank', 'Tier', 'Collaborator5kHint', 'SimilarwebURL'];
    const rows = filteredRankItems.map((r) => [
      r.domain,
      r.rank ?? 'Outside 1M',
      r.tier,
      r.collabEstimate,
      r.similarwebUrl,
    ]);
    downloadCsv('semitynjournal-bulk-global-ranks.csv', headers, rows);
  }

  function rankEstimateClass(est: BulkRankItem['collabEstimate']): string {
    if (est === 'Very Likely 5K+') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (est === 'Likely 5K+') return 'bg-blue-50 text-blue-700 border-blue-200';
    if (est === 'Borderline (Verify)') return 'bg-amber-50 text-amber-800 border-amber-200';
    return 'bg-slate-50 text-slate-500 border-slate-200';
  }

  return (
    <div className="space-y-5">
      {/* Top Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex bg-slate-100 p-1 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setViewTab('rank')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md ${
              viewTab === 'rank' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            Bulk Global Rank (Top 1M)
          </button>
          <button
            type="button"
            onClick={() => setViewTab('health')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md ${
              viewTab === 'health' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Domain Health &amp; SSL
          </button>
        </div>
        <span className="text-[11px] text-slate-500">
          Up to 500 domains per batch · 0 API keys · Daily Tranco Top 1M dataset
        </span>
      </div>

      {viewTab === 'rank' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Bulk Global Rank Checker (Collaborator 5K Pre-Filter)
              </h2>
              <p className="mt-1 text-xs text-slate-500 max-w-2xl">
                Check up to <strong>500 domains at once</strong> against the daily <strong>Tranco Top 1M</strong> global ranking (combines Chrome CrUX, Cloudflare Radar, Majestic &amp; Umbrella). Filter down to likely 5K+ traffic sites first, then click <strong>Open SW</strong> only on borderline domains.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {rankItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportRankCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              )}
              <button
                type="button"
                disabled={rankChecking || sites.length === 0}
                onClick={() => {
                  const doms = sites.map((s) => s.domain).filter(Boolean).slice(0, 500);
                  setRankInput(doms.join('\n'));
                  void runBulkRankCheck(doms);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50"
              >
                Check Master Inventory ({Math.min(500, sites.length)})
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <textarea
              rows={5}
              value={rankInput}
              onChange={(e) => setRankInput(e.target.value)}
              placeholder={'Paste up to 500 domains (one per line, or comma/space separated):\nexample.com\nguestpostnow.com\nbbc.co.uk'}
              className="w-full px-3 py-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Note: Global Rank gives a strong traffic estimate, not exact Similarweb visits. Top 500K sites are typically good candidates to check on Collaborator.pro.
              </span>
              <button
                type="button"
                disabled={rankChecking}
                onClick={() => void runBulkRankCheck()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rankChecking ? 'animate-spin' : ''}`} />
                {rankChecking ? 'Checking Ranks...' : 'Check Bulk Rank Now'}
              </button>
            </div>
          </div>

          {rankError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {rankError}
            </div>
          )}

          {rankMeta && (
            <div className="grid grid-cols-2 lg:grid-cols-5 border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              <div className="p-3">
                <div className="text-[11px] text-slate-500">Total Checked</div>
                <div className="mt-0.5 text-xl font-mono font-semibold text-slate-900">
                  {rankMeta.totalChecked}
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-slate-500">In Top 1M</div>
                <div className="mt-0.5 text-xl font-mono font-semibold text-blue-700">
                  {rankMeta.rankedCount}
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-slate-500">Likely 5K+ (Top 500K)</div>
                <div className="mt-0.5 text-xl font-mono font-semibold text-emerald-700">
                  {rankMeta.likely5kCount}
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-slate-500">Outside Top 1M</div>
                <div className="mt-0.5 text-xl font-mono font-semibold text-slate-500">
                  {rankMeta.totalChecked - rankMeta.rankedCount}
                </div>
              </div>
              <div className="p-3">
                <div className="text-[11px] text-slate-500">Dataset / Speed</div>
                <div className="mt-0.5 text-xs font-mono font-semibold text-slate-700">
                  {rankMeta.listDate || 'Today'} · {rankMeta.elapsedMs}ms
                </div>
              </div>
            </div>
          )}

          {rankItems.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={rankSearch}
                    onChange={(e) => setRankSearch(e.target.value)}
                    placeholder="Filter domain..."
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white w-52 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  <div className="inline-flex border border-slate-200 rounded-lg overflow-hidden text-xs">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'likely5k', label: 'Likely 5K+' },
                      { id: 'top1m', label: 'Top 1M' },
                      { id: 'outside', label: 'Outside 1M' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setRankFilter(f.id as typeof rankFilter)}
                        className={`px-2.5 py-1.5 ${
                          rankFilter === f.id
                            ? 'bg-slate-900 text-white font-medium'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <span className="text-[11px] text-slate-500">
                  Showing {filteredRankItems.length} of {rankItems.length}
                </span>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Global Rank</th>
                      <th className="py-2.5 px-3 font-medium">Domain</th>
                      <th className="py-2.5 px-3 font-medium">Tier</th>
                      <th className="py-2.5 px-3 font-medium">Collaborator 5K Hint</th>
                      <th className="py-2.5 px-3 font-medium text-right">Verify</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRankItems.map((item) => (
                      <tr key={item.domain} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-900">
                          {item.rank !== null ? `#${item.rank.toLocaleString()}` : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{item.domain}</td>
                        <td className="py-2.5 px-3 text-slate-600">{item.tier}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 text-[11px] font-medium rounded border ${rankEstimateClass(item.collabEstimate)}`}>
                            {item.collabEstimate}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <a
                            href={item.similarwebUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Open SW
                          </a>
                        </td>
                      </tr>
                    ))}
                    {filteredRankItems.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          No domains match this filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {viewTab === 'health' && (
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
      )}
    </div>
  );
}
