import {
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { computePlatformPrice, normalizeDomain } from '../data/platformPresets';
import type {
  CampaignRun,
  MarketplaceOrderBatch,
  PlatformConfig,
  PlatformKnownSite,
  PublisherSite,
  UserIntegrationSecrets,
} from '../types';
import { downloadCsv } from '../utils/exportCsv';

export type AutoSyncInterval = 'off' | '6h' | '12h' | '24h';

export interface SyncLogEntry {
  platformId: string;
  platformName: string;
  ok: boolean;
  domainsFound: number;
  message: string;
  syncedAt: string;
}

interface AnalyticsViewProps {
  sites: PublisherSite[];
  platforms: PlatformConfig[];
  knownSites: PlatformKnownSite[];
  campaigns: CampaignRun[];
  orderBatches: MarketplaceOrderBatch[];
  secrets: UserIntegrationSecrets;
  autoSyncInterval: AutoSyncInterval;
  onChangeAutoSyncInterval: (next: AutoSyncInterval) => void;
  lastAutoSyncAt: string;
  syncingAll: boolean;
  syncLogs: SyncLogEntry[];
  onRunFullSync: () => Promise<void>;
}

function getPlatformBuiltin(slug: string, name: string): string | null {
  const s = `${slug} ${name}`.toLowerCase();
  if (s.includes('linkio')) return 'linkio';
  if (s.includes('growwer')) return 'growwer';
  if (s.includes('collaborator')) return 'collaborator';
  if (s.includes('linkwatcher')) return 'linkwatcher';
  return null;
}

export function AnalyticsView({
  sites,
  platforms,
  knownSites,
  campaigns,
  orderBatches,
  secrets,
  autoSyncInterval,
  onChangeAutoSyncInterval,
  lastAutoSyncAt,
  syncingAll,
  syncLogs,
  onRunFullSync,
}: AnalyticsViewProps) {
  const [hoveredPlatformId, setHoveredPlatformId] = useState<string | null>(null);

  const summary = useMemo(() => {
    const uniqueKnown = new Set(knownSites.map((k) => normalizeDomain(k.domain)).filter(Boolean));
    let totalAdded = 0;
    let totalUpdated = 0;
    let totalSkipped = 0;
    let totalFailed = 0;
    let totalQueued = 0;
    for (const c of campaigns) {
      totalAdded += c.addedCount || 0;
      totalUpdated += c.updatedCount || 0;
      totalSkipped += c.skippedCount || 0;
      totalFailed += c.failedCount || 0;
      totalQueued += c.totalCount || 0;
    }
    const processed = totalAdded + totalUpdated + totalSkipped + totalFailed;
    const accepted = totalAdded + totalUpdated;
    const acceptBase = accepted + totalFailed;
    const acceptanceRate = acceptBase > 0 ? Math.round((accepted / acceptBase) * 100) : 0;

    const totalOrderSpend = orderBatches.reduce((sum, b) => sum + (b.totalEstimatedSpend || 0), 0);
    const totalOrderItems = orderBatches.reduce((sum, b) => sum + (b.totalItems || 0), 0);
    const totalSubmittedOrders = orderBatches.reduce((sum, b) => sum + (b.submittedCount || 0), 0);

    const avgGp =
      sites.length > 0
        ? Math.round(sites.reduce((sum, s) => sum + (s.guestPostPrice || 0), 0) / sites.length)
        : 0;
    const avgLi =
      sites.length > 0
        ? Math.round(sites.reduce((sum, s) => sum + (s.linkInsertionPrice || 0), 0) / sites.length)
        : 0;
    const primaryCurrency = sites[0]?.currency || orderBatches[0]?.currency || 'USD';

    return {
      uniqueKnownCount: uniqueKnown.size,
      totalAdded,
      totalUpdated,
      totalSkipped,
      totalFailed,
      totalQueued,
      totalPending: Math.max(0, totalQueued - processed),
      acceptanceRate,
      totalOrderSpend: Math.round(totalOrderSpend * 100) / 100,
      totalOrderItems,
      totalSubmittedOrders,
      avgGp,
      avgLi,
      primaryCurrency,
    };
  }, [sites, knownSites, campaigns, orderBatches]);

  const platformMetrics = useMemo(() => {
    const masterCount = sites.length;
    return platforms.map((p) => {
      const pKnown = knownSites.filter((k) => k.platformId === p.id);
      const uniqueListed = new Set(pKnown.map((k) => normalizeDomain(k.domain)).filter(Boolean));
      const pCampaigns = campaigns.filter((c) => c.platformId === p.id);
      const added = pCampaigns.reduce((s, c) => s + (c.addedCount || 0) + (c.updatedCount || 0), 0);
      const failed = pCampaigns.reduce((s, c) => s + (c.failedCount || 0), 0);
      const skipped = pCampaigns.reduce((s, c) => s + (c.skippedCount || 0), 0);
      const acceptRate = added + failed > 0 ? Math.round((added / (added + failed)) * 100) : null;
      const coveragePct =
        masterCount > 0 ? Math.min(100, Math.round((uniqueListed.size / masterCount) * 100)) : 0;

      // Estimated markup value across master sites
      const estAvgMarkup =
        sites.length > 0
          ? Math.round(
              sites.reduce(
                (acc, s) =>
                  acc +
                  (computePlatformPrice(
                    s.guestPostPrice,
                    p.priceMarkupPercent,
                    p.priceFlatMarkup
                  ) -
                    s.guestPostPrice),
                0
              ) / sites.length
            )
          : 0;

      const pricedListed = pKnown.filter((k) => k.listedPrice > 0);
      const avgListedPrice =
        pricedListed.length > 0
          ? Math.round(
              pricedListed.reduce((acc, k) => acc + k.listedPrice, 0) / pricedListed.length
            )
          : 0;

      const builtin = getPlatformBuiltin(p.slug, p.name);
      const hasApi =
        (builtin === 'linkio' && Boolean(secrets.linkioApiKey?.trim())) ||
        (builtin === 'growwer' && Boolean(secrets.growwerApiKey?.trim())) ||
        (builtin === 'collaborator' && Boolean(secrets.collaboratorApiKey?.trim())) ||
        (builtin === 'linkwatcher' && Boolean(secrets.linkwatcherApiKey?.trim())) ||
        (secrets.customLookupApis || []).some(
          (c) =>
            c.enabled &&
            c.endpointUrl.trim() &&
            (c.platformId === p.id || c.name.trim().toLowerCase() === p.name.trim().toLowerCase())
        );

      const orderSpend = orderBatches.reduce((sum, b) => {
        const items = (b.results || []).filter(
          (r) => r.platformId === p.id || r.platformName.toLowerCase() === p.name.toLowerCase()
        );
        return sum + items.reduce((acc, r) => acc + (r.price || 0), 0);
      }, 0);

      return {
        id: p.id,
        name: p.name,
        hasApi,
        listedCount: uniqueListed.size,
        coveragePct,
        campaignsCount: pCampaigns.length,
        added,
        failed,
        skipped,
        acceptRate,
        estAvgMarkup,
        avgListedPrice,
        orderSpend: Math.round(orderSpend * 100) / 100,
      };
    });
  }, [platforms, sites, knownSites, campaigns, orderBatches, secrets]);

  const maxListed = Math.max(
    sites.length,
    ...platformMetrics.map((m) => m.listedCount),
    1
  );

  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const nextSyncLabel = useMemo(() => {
    if (autoSyncInterval === 'off') return 'Paused';
    const hours = autoSyncInterval === '6h' ? 6 : autoSyncInterval === '12h' ? 12 : 24;
    if (!lastAutoSyncAt) return `Ready (runs every ${hours}h while app is open)`;
    const lastMs = new Date(lastAutoSyncAt).getTime();
    if (Number.isNaN(lastMs)) return `Every ${hours}h`;
    const dueMs = lastMs + hours * 3600 * 1000;
    const diffMin = Math.round((dueMs - nowTick) / 60000);
    if (diffMin <= 0) return 'Due now';
    if (diffMin < 60) return `In ${diffMin} min`;
    return `In ${(diffMin / 60).toFixed(1)} hr`;
  }, [autoSyncInterval, lastAutoSyncAt, nowTick]);

  const connectedApiCount = platformMetrics.filter((m) => m.hasApi).length;

  function handleExportAnalyticsCsv() {
    downloadCsv(
      `semitynjournal-analytics-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Platform',
        'API Connected',
        'Listed Sites',
        'Coverage %',
        'Campaigns',
        'Added/Updated',
        'Skipped',
        'Failed',
        'Acceptance Rate %',
        'Avg Markup',
        'Avg Listed Price',
        'Order Spend',
      ],
      platformMetrics.map((m) => [
        m.name,
        m.hasApi ? 'Yes' : 'No',
        m.listedCount,
        m.coveragePct,
        m.campaignsCount,
        m.added,
        m.skipped,
        m.failed,
        m.acceptRate == null ? '' : m.acceptRate,
        m.estAvgMarkup,
        m.avgListedPrice,
        m.orderSpend,
      ])
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Analytics, Profit &amp; Automated Sync
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live overview computed from your inventory, campaigns, orders, and connected platforms (zero extra database reads).
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportAnalyticsCsv}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
        >
          <Download className="w-3.5 h-3.5" />
          Export Analytics CSV
        </button>
      </div>

      {/* Primary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Unique Listed Domains</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-slate-900">
            {summary.uniqueKnownCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Across {platforms.length} platform(s) · {sites.length} master site(s)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Campaign Acceptance Rate</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-emerald-700">
            {summary.acceptanceRate}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {summary.totalAdded + summary.totalUpdated} accepted · {summary.totalFailed} failed
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Avg. Master Pricing</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-slate-900">
            {summary.primaryCurrency} {summary.avgGp}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Guest Post · LI avg {summary.primaryCurrency} {summary.avgLi}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Order Spend</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-blue-700">
            {summary.primaryCurrency} {summary.totalOrderSpend.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {summary.totalSubmittedOrders} / {summary.totalOrderItems} order item(s) submitted
          </div>
        </div>
      </div>

      {/* Automated Platform Sync Scheduler */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Automated Platform Sync Scheduler
              </h3>
              <p className="text-xs text-slate-500">
                Syncs existing domains &amp; latest prices across all {connectedApiCount} API/MCP-connected platform(s) automatically while the app is open, or trigger on demand.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={autoSyncInterval}
              onChange={(e) => onChangeAutoSyncInterval(e.target.value as AutoSyncInterval)}
              aria-label="Auto sync schedule"
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="off">Auto-Sync: Off (Manual)</option>
              <option value="6h">Auto-Sync: Every 6 Hours</option>
              <option value="12h">Auto-Sync: Every 12 Hours</option>
              <option value="24h">Auto-Sync: Daily (24h)</option>
            </select>
            <button
              type="button"
              disabled={syncingAll || connectedApiCount === 0}
              onClick={onRunFullSync}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              {syncingAll ? 'Syncing All...' : 'Sync All Platforms Now'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div>
            <span className="text-slate-500">Last Full Sync: </span>
            <strong className="text-slate-800 font-mono">
              {lastAutoSyncAt ? new Date(lastAutoSyncAt).toLocaleString() : 'Never yet'}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Next Scheduled: </span>
            <strong className="text-slate-800">{nextSyncLabel}</strong>
          </div>
          <div>
            <span className="text-slate-500">API Platforms Ready: </span>
            <strong className="text-emerald-700 font-mono">{connectedApiCount}</strong>
          </div>
        </div>

        {syncLogs.length > 0 && (
          <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
            {syncLogs.map((log) => (
              <div
                key={log.platformId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  {log.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                  )}
                  <span className="font-semibold text-slate-900">{log.platformName}</span>
                  <span className={log.ok ? 'text-slate-600' : 'text-red-600'}>{log.message}</span>
                </div>
                <span className="font-mono text-slate-500">
                  {log.domainsFound} domain(s)
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Platform Inventory Coverage Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Platform Listing Coverage vs Master Inventory ({sites.length})
            </h3>
          </div>
          {platformMetrics.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Add platforms in Platforms &amp; Rules to see coverage analytics.
            </p>
          ) : (
            <div className="space-y-3">
              {platformMetrics.map((m) => {
                const widthPct = Math.max(2, Math.round((m.listedCount / maxListed) * 100));
                const isHovered = hoveredPlatformId === m.id;
                return (
                  <div
                    key={m.id}
                    onMouseEnter={() => setHoveredPlatformId(m.id)}
                    onMouseLeave={() => setHoveredPlatformId(null)}
                    className={`space-y-1 p-2 -mx-2 rounded-lg transition-colors ${
                      isHovered ? 'bg-slate-50' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-900 flex items-center gap-2">
                        {m.name}
                        {m.hasApi && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            API
                          </span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {m.listedCount} listed · {m.coveragePct}% coverage
                      </span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className={`h-full rounded-full transition-all duration-300 ${
                          m.hasApi ? 'bg-blue-700' : 'bg-slate-700'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Campaign Outcome Distribution */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">Campaign Outcome Breakdown</h3>
          </div>
          {summary.totalQueued === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Launch a campaign to track upload success, skips, and failures.
            </p>
          ) : (
            <div className="space-y-4">
              {(() => {
                const segs = [
                  { label: 'Added', count: summary.totalAdded, color: 'bg-emerald-600' },
                  { label: 'Updated', count: summary.totalUpdated, color: 'bg-blue-600' },
                  { label: 'Skipped / Existing', count: summary.totalSkipped, color: 'bg-amber-500' },
                  { label: 'Failed', count: summary.totalFailed, color: 'bg-red-500' },
                  { label: 'Pending', count: summary.totalPending, color: 'bg-slate-300' },
                ];
                return (
                  <>
                    <div className="w-full h-4 rounded-full overflow-hidden flex bg-slate-100">
                      {segs.map((s) =>
                        s.count > 0 ? (
                          <div
                            key={s.label}
                            title={`${s.label}: ${s.count}`}
                            style={{ width: `${(s.count / summary.totalQueued) * 100}%` }}
                            className={`${s.color} h-full`}
                          />
                        ) : null
                      )}
                    </div>
                    <div className="space-y-2 text-xs">
                      {segs.map((s) => (
                        <div key={s.label} className="flex items-center justify-between">
                          <span className="flex items-center gap-2 text-slate-700">
                            <span className={`w-2.5 h-2.5 rounded-sm ${s.color}`} />
                            {s.label}
                          </span>
                          <span className="font-mono tabular-nums font-medium text-slate-900">
                            {s.count} ({Math.round((s.count / summary.totalQueued) * 100)}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Platform Profitability & Performance Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Platform-Wise Margin, Listings &amp; Spend Summary
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4">Platform</th>
                <th className="py-2.5 px-3 text-right">Listed</th>
                <th className="py-2.5 px-3 text-right">Campaigns</th>
                <th className="py-2.5 px-3 text-right">Accept %</th>
                <th className="py-2.5 px-3 text-right">Est. Avg Markup / Post</th>
                <th className="py-2.5 px-3 text-right">Avg Listed Price</th>
                <th className="py-2.5 px-4 text-right">Buyer Order Spend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {platformMetrics.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No platforms configured yet.
                  </td>
                </tr>
              ) : (
                platformMetrics.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{m.name}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {m.listedCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {m.campaignsCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {m.acceptRate == null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span
                          className={
                            m.acceptRate >= 70
                              ? 'text-emerald-700 font-semibold'
                              : m.acceptRate >= 40
                                ? 'text-amber-700 font-semibold'
                                : 'text-red-600 font-semibold'
                          }
                        >
                          {m.acceptRate}%
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {m.estAvgMarkup >= 0 ? `+${summary.primaryCurrency} ${m.estAvgMarkup}` : `${summary.primaryCurrency} ${m.estAvgMarkup}`}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {m.avgListedPrice > 0 ? `${summary.primaryCurrency} ${m.avgListedPrice}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-blue-700">
                      {m.orderSpend > 0 ? `${summary.primaryCurrency} ${m.orderSpend}` : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
