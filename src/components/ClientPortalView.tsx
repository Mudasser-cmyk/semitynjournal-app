import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { inferSiteType } from '../data/platformPresets';
import { fetchPublicPitchList } from '../services/firestoreService';
import type { PitchList, PitchSiteSnapshot, PublisherSite, WorkspaceSettings } from '../types';
import { downloadCsv } from '../utils/exportCsv';
import { convertCurrency } from '../utils/pricing';

interface ClientPortalViewProps {
  sites: PublisherSite[];
  pitchLists: PitchList[];
  settings: WorkspaceSettings;
  hideCostPrices: boolean;
  onCreatePitchList: (params: {
    title: string;
    clientName: string;
    brandName: string;
    brandTagline: string;
    contactEmail: string;
    currency: string;
    markupPercent: number;
    flatMarkup: number;
    note: string;
    sites: PitchSiteSnapshot[];
  }) => Promise<PitchList>;
  onToggleActive: (list: PitchList, active: boolean) => Promise<void>;
  onDeleteList: (shareId: string) => Promise<void>;
}

export function ClientPortalView({
  sites,
  pitchLists,
  settings,
  hideCostPrices,
  onCreatePitchList,
  onToggleActive,
  onDeleteList,
}: ClientPortalViewProps) {
  const [title, setTitle] = useState('Curated Guest Post Inventory');
  const [clientName, setClientName] = useState('');
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP'>(settings.defaultCurrency);
  const [markupPercent, setMarkupPercent] = useState(25);
  const [flatMarkup, setFlatMarkup] = useState(15);
  const [note, setNote] = useState(
    'All placements include permanent dofollow links where noted. Turnaround times are business days.'
  );
  const [minDr, setMinDr] = useState(0);
  const [nicheFilter, setNicheFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [notice, setNotice] = useState('');

  const filteredCandidates = useMemo(() => {
    const q = nicheFilter.trim().toLowerCase();
    return sites.filter((s) => {
      if ((s.dr || 0) < minDr) return false;
      if (
        q &&
        !s.niche.toLowerCase().includes(q) &&
        !s.domain.toLowerCase().includes(q) &&
        !s.language.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [sites, minDr, nicheFilter]);

  function getPitchUrl(shareId: string): string {
    return `${window.location.origin}/?pitch=${encodeURIComponent(shareId)}`;
  }

  function computeSell(base: number, siteCurrency: string): number {
    if (!base || base <= 0) return 0;
    const converted = convertCurrency(base, siteCurrency, currency, settings.fxRates);
    const marked = converted * (1 + markupPercent / 100) + flatMarkup;
    return Math.max(1, Math.round(marked));
  }

  async function handleCreate() {
    const picked =
      selectedIds.length > 0
        ? sites.filter((s) => selectedIds.includes(s.id))
        : filteredCandidates.slice(0, 50);
    if (picked.length === 0 || creating) return;

    setCreating(true);
    setNotice('');
    try {
      const snapshots: PitchSiteSnapshot[] = picked.slice(0, 250).map((s) => ({
        domain: s.domain,
        niche: s.niche || 'General',
        language: s.language || 'English',
        country: s.country || 'Global',
        dr: s.dr || 0,
        da: s.da || 0,
        traffic: s.traffic || 0,
        turnaroundDays: s.turnaroundDays || 3,
        linkType: s.linkType || 'Dofollow',
        siteType: inferSiteType(s),
        guestPostPrice: computeSell(s.guestPostPrice, s.currency),
        linkInsertionPrice: computeSell(s.linkInsertionPrice, s.currency),
        currency,
      }));
      const created = await onCreatePitchList({
        title: title.trim() || 'Link Building Proposal',
        clientName: clientName.trim(),
        brandName: settings.brandName || 'SemitynJournal Media',
        brandTagline: settings.brandTagline || '',
        contactEmail: settings.contactEmail || '',
        currency,
        markupPercent,
        flatMarkup,
        note: note.trim(),
        sites: snapshots,
      });
      setNotice(`Shareable client pitch link created with ${created.sites.length} site(s). Vendor costs are excluded.`);
      setClientName('');
      setSelectedIds([]);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to create pitch link.');
    } finally {
      setCreating(false);
    }
  }

  async function copyLink(shareId: string) {
    try {
      await navigator.clipboard.writeText(getPitchUrl(shareId));
      setCopiedId(shareId);
      setTimeout(() => setCopiedId(''), 2000);
    } catch {
      setNotice(getPitchUrl(shareId));
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Create Branded Shareable Pitch List
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Generate a clean read-only client portal link. Only sell prices and SEO metrics are saved inside the shared snapshot — vendor cost prices, internal notes, and API keys are never exposed.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="block text-xs space-y-1">
            <span className="font-medium text-slate-700">Proposal Title</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </label>
          <label className="block text-xs space-y-1">
            <span className="font-medium text-slate-700">Client Name (Optional)</span>
            <input
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Acme SaaS"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </label>
          <label className="block text-xs space-y-1">
            <span className="font-medium text-slate-700">Client Currency</span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as 'USD' | 'EUR' | 'GBP')}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
            >
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Markup %</span>
              <input
                type="number"
                value={markupPercent}
                onChange={(e) => setMarkupPercent(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Flat + ({currency})</span>
              <input
                type="number"
                value={flatMarkup}
                onChange={(e) => setFlatMarkup(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </label>
          </div>
        </div>

        <label className="block text-xs space-y-1">
          <span className="font-medium text-slate-700">Client Proposal Note</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={nicheFilter}
              onChange={(e) => setNicheFilter(e.target.value)}
              placeholder="Filter niche/domain/language..."
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs w-56"
            />
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              Min DR
              <input
                type="number"
                min={0}
                max={100}
                value={minDr}
                onChange={(e) => setMinDr(Number(e.target.value) || 0)}
                className="w-16 px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </label>
            <button
              type="button"
              onClick={() => setSelectedIds(filteredCandidates.slice(0, 100).map((s) => s.id))}
              className="text-xs text-blue-700 font-medium hover:underline"
            >
              Select Filtered ({Math.min(100, filteredCandidates.length)})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs text-slate-500 hover:underline"
            >
              Clear
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={creating || filteredCandidates.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            {creating
              ? 'Publishing Link...'
              : `Create Shareable Link (${selectedIds.length || Math.min(50, filteredCandidates.length)} sites)`}
          </button>
        </div>

        {notice && (
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 break-all">
            {notice}
          </div>
        )}

        <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 sticky top-0 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3 w-8"></th>
                <th className="py-2 px-3 font-medium">Domain</th>
                <th className="py-2 px-3 font-medium">Niche</th>
                <th className="py-2 px-3 font-medium">DR / Traffic</th>
                {!hideCostPrices && <th className="py-2 px-3 font-medium">Cost (Hidden)</th>}
                <th className="py-2 px-3 font-medium">Client Sell GP</th>
                <th className="py-2 px-3 font-medium">Client Sell LI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCandidates.slice(0, 80).map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/60">
                  <td className="py-2 px-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]
                        )
                      }
                      className="rounded border-slate-300"
                    />
                  </td>
                  <td className="py-2 px-3 font-medium text-slate-900">{s.domain}</td>
                  <td className="py-2 px-3 text-slate-600">{s.niche}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                    DR {s.dr} · {(s.traffic || 0).toLocaleString()}
                  </td>
                  {!hideCostPrices && (
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-400">
                      {s.currency} {s.guestPostPrice}
                    </td>
                  )}
                  <td className="py-2 px-3 font-mono tabular-nums font-semibold text-slate-900">
                    {s.guestPostPrice > 0 ? `${currency} ${computeSell(s.guestPostPrice, s.currency)}` : '—'}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                    {s.linkInsertionPrice > 0
                      ? `${currency} ${computeSell(s.linkInsertionPrice, s.currency)}`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Existing Shareable Links */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Active &amp; Past Client Links ({pitchLists.length})
          </h3>
        </div>
        {pitchLists.length === 0 ? (
          <div className="text-xs text-slate-400 py-6 text-center">
            No shareable client pitch links created yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {pitchLists.map((list) => {
              const url = getPitchUrl(list.id);
              return (
                <div
                  key={list.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {list.title}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                          list.active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {list.active ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {list.clientName ? `Client: ${list.clientName} · ` : ''}
                      {list.sites.length} sites · {list.currency} (+{list.markupPercent}% / +{list.flatMarkup})
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyLink(list.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100"
                    >
                      {copiedId === list.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === list.id ? 'Copied' : 'Copy Link'}
                    </button>
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open
                    </a>
                    <button
                      type="button"
                      onClick={() => void onToggleActive(list, !list.active)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50"
                      title={list.active ? 'Pause link' : 'Reactivate link'}
                    >
                      {list.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteList(list.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                      title="Delete link"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// Standalone public read-only client pitch portal (?pitch=<shareId>)
export function PublicPitchPortal({ shareId }: { shareId: string }) {
  const [list, setList] = useState<PitchList | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [minDr, setMinDr] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchPublicPitchList(shareId)
      .then((res) => {
        if (alive) setList(res);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [shareId]);

  const rows = useMemo(() => {
    if (!list) return [];
    const q = search.trim().toLowerCase();
    return list.sites.filter((s) => {
      if ((s.dr || 0) < minDr) return false;
      if (
        q &&
        !s.domain.toLowerCase().includes(q) &&
        !s.niche.toLowerCase().includes(q) &&
        !s.language.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [list, search, minDr]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-slate-500">
        Loading proposal...
      </div>
    );
  }

  if (!list) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
          <h1 className="text-lg font-semibold text-slate-900">Proposal Unavailable</h1>
          <p className="mt-2 text-xs text-slate-500">
            This shareable pitch link may have been paused, expired, or removed.
          </p>
        </div>
      </div>
    );
  }

  function handleExportCsv() {
    if (!list) return;
    downloadCsv(
      `${list.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'pitch-list'}.csv`,
      [
        'Domain',
        'Niche',
        'Language',
        'Country',
        'DR',
        'DA',
        'Traffic',
        'TurnaroundDays',
        'LinkType',
        'GuestPostPrice',
        'LinkInsertionPrice',
      ],
      rows.map((s) => [
        s.domain,
        s.niche,
        s.language,
        s.country,
        s.dr,
        s.da,
        s.traffic,
        s.turnaroundDays,
        s.linkType,
        s.guestPostPrice > 0 ? `${s.currency} ${s.guestPostPrice}` : '',
        s.linkInsertionPrice > 0 ? `${s.currency} ${s.linkInsertionPrice}` : '',
      ])
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] p-6 print:p-0 print:bg-white">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-start justify-between gap-4 print:border-0">
          <div>
            <div className="text-xs font-semibold text-blue-700 tracking-wide">
              {list.brandName}
            </div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900 tracking-tight">{list.title}</h1>
            {list.clientName && (
              <div className="mt-1 text-sm text-slate-600">Prepared for {list.clientName}</div>
            )}
            {list.brandTagline && (
              <div className="mt-1 text-xs text-slate-500">{list.brandTagline}</div>
            )}
            {list.note && <p className="mt-3 text-xs text-slate-600 max-w-2xl">{list.note}</p>}
          </div>
          <div className="flex flex-col items-end gap-2 print:hidden">
            <div className="flex items-center gap-2">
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
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / PDF
              </button>
            </div>
            {list.contactEmail && (
              <div className="text-xs text-slate-500">Contact: {list.contactEmail}</div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 print:border-0 print:p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div className="text-xs text-slate-600">
              Showing <span className="font-semibold text-slate-900">{rows.length}</span> of{' '}
              {list.sites.length} publisher sites
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search domain or niche..."
                className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs w-52"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                Min DR
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minDr}
                  onChange={(e) => setMinDr(Number(e.target.value) || 0)}
                  className="w-16 px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </label>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Website</th>
                  <th className="py-2.5 px-3 font-medium">Niche</th>
                  <th className="py-2.5 px-3 font-medium">Lang / Geo</th>
                  <th className="py-2.5 px-3 font-medium">DR</th>
                  <th className="py-2.5 px-3 font-medium">DA</th>
                  <th className="py-2.5 px-3 font-medium">Traffic</th>
                  <th className="py-2.5 px-3 font-medium">Type / TAT</th>
                  <th className="py-2.5 px-3 font-medium text-right">Guest Post</th>
                  <th className="py-2.5 px-3 font-medium text-right">Link Insertion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((s) => (
                  <tr key={s.domain}>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{s.domain}</td>
                    <td className="py-2.5 px-3 text-slate-600">{s.niche}</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {s.language} · {s.country}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900">{s.dr}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">{s.da}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      {(s.traffic || 0).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {s.linkType} · {s.turnaroundDays}d
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-900 text-right">
                      {s.guestPostPrice > 0 ? `${s.currency} ${s.guestPostPrice}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 text-right">
                      {s.linkInsertionPrice > 0 ? `${s.currency} ${s.linkInsertionPrice}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
