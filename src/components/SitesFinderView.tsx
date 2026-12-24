import {
  Check,
  Download,
  ExternalLink,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { normalizeDomain } from '../data/platformPresets';
import {
  fetchSiteProspects,
  removeSiteProspect,
  removeSiteProspectsBatch,
  saveSingleSiteProspect,
  saveSiteProspectsBatch,
  updateSiteProspect,
} from '../services/firestoreService';
import { downloadCsv } from '../utils/exportCsv';
import type {
  PublisherSite,
  SiteProspect,
  SiteProspectLinkType,
  SiteProspectStatus,
  UserIntegrationSecrets,
} from '../types';

interface SitesFinderViewProps {
  uid: string;
  syncToken: string;
  sites: PublisherSite[];
  secrets: UserIntegrationSecrets;
}

const COUNTRY_OPTIONS = [
  'Global',
  'Australia',
  'United States',
  'United Kingdom',
  'Canada',
  'Germany',
  'France',
  'Spain',
  'Netherlands',
  'Singapore',
];

const COUNTRY_TLD_MAP: Record<string, string> = {
  Australia: 'site:.com.au',
  'United Kingdom': 'site:.co.uk',
  Canada: 'site:.ca',
  Germany: 'site:.de',
  France: 'site:.fr',
  Spain: 'site:.es',
  Netherlands: 'site:.nl',
  Singapore: 'site:.sg',
};

const STATUS_STYLES: Record<SiteProspectStatus, string> = {
  new: 'bg-slate-100 text-slate-700',
  shortlisted: 'bg-blue-50 text-blue-700',
  contacted: 'bg-amber-50 text-amber-700',
  saved: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-red-50 text-red-700',
};

const LINK_TYPE_LABELS: Record<SiteProspectLinkType, string> = {
  guest_post: 'Guest Post',
  link_insertion: 'Link Insertion',
  both: 'Both',
};

function safeHttpHref(url?: string): string {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

export function SitesFinderView({ uid, syncToken, sites, secrets }: SitesFinderViewProps) {
  const [tab, setTab] = useState<'discover' | 'pipeline' | 'footprints'>('discover');

  // Search form state
  const [keyword, setKeyword] = useState('SOC 2');
  const [country, setCountry] = useState('Global');
  const [niche, setNiche] = useState('B2B SaaS');
  const [linkType, setLinkType] = useState<SiteProspectLinkType>('both');
  const [saasOnly, setSaasOnly] = useState(true);
  const [batchSize, setBatchSize] = useState(8);

  // Discovery execution state
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchNotes, setSearchNotes] = useState('');
  const [latestResults, setLatestResults] = useState<SiteProspect[]>([]);

  // Manual URL verify state
  const [manualUrl, setManualUrl] = useState('');
  const [verifyingManual, setVerifyingManual] = useState(false);

  // Pipeline state
  const [prospects, setProspects] = useState<SiteProspect[]>([]);
  const [loadingPipeline, setLoadingPipeline] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | SiteProspectStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | SiteProspectLinkType>('all');
  const [saasOnlyFilter, setSaasOnlyFilter] = useState(false);
  const [pipelineSearch, setPipelineSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [drDraft, setDrDraft] = useState('');
  const [trafficDraft, setTrafficDraft] = useState('');

  const inventoryByDomain = useMemo(() => {
    const map = new Map<string, PublisherSite>();
    for (const s of sites) {
      const dom = normalizeDomain(s.domain);
      if (dom) map.set(dom, s);
    }
    return map;
  }, [sites]);

  useEffect(() => {
    let active = true;
    setLoadingPipeline(true);
    fetchSiteProspects(uid)
      .then((rows) => {
        if (active) setProspects(rows);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load saved sites.');
      })
      .finally(() => {
        if (active) setLoadingPipeline(false);
      });
    return () => {
      active = false;
    };
  }, [uid]);

  const savedDomainsSet = useMemo(() => {
    const set = new Set<string>();
    for (const p of prospects) {
      const d = normalizeDomain(p.domain);
      if (d) set.add(d);
    }
    return set;
  }, [prospects]);

  function getGeminiHeaders(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (syncToken) headers['x-sync-token'] = syncToken;
    return headers;
  }

  function getInlineGeminiKeys() {
    return (secrets.geminiApiKeys || [])
      .filter((k) => k.enabled && k.apiKey?.trim())
      .map((k) => ({
        id: k.id,
        label: k.label,
        apiKey: k.apiKey,
        enabled: true,
        dailyLimit: k.dailyLimit,
      }));
  }

  async function runDiscoveryBatch() {
    const cleanKw = keyword.trim();
    if (!cleanKw) {
      setError('Enter a target keyword first (e.g., SOC 2).');
      return;
    }
    setSearching(true);
    setError('');
    setNotice('');
    setSearchNotes('');

    try {
      const excludeDomains = Array.from(savedDomainsSet).slice(0, 250);
      const res = await fetch('/api/prospects/discover', {
        method: 'POST',
        headers: getGeminiHeaders(),
        body: JSON.stringify({
          keyword: cleanKw,
          country,
          niche: niche.trim() || 'SaaS',
          linkType,
          saasOnly,
          batchSize,
          excludeDomains,
          geminiApiKeys: getInlineGeminiKeys(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Discovery failed (HTTP ${res.status})`);
      }

      const today = new Date().toISOString().slice(0, 10);
      const rawProspects = Array.isArray(data.prospects) ? data.prospects : [];
      const toSave: Array<Omit<SiteProspect, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>> =
        rawProspects.map((p: Record<string, unknown>) => ({
          domain: String(p.domain || ''),
          name: String(p.name || p.domain || 'SaaS Site'),
          url: String(p.url || ''),
          targetPageUrl: String(p.targetPageUrl || ''),
          writeForUsUrl: String(p.writeForUsUrl || ''),
          contactUrl: String(p.contactUrl || ''),
          keyword: cleanKw,
          country,
          niche: String(p.niche || niche || 'SaaS'),
          linkType:
            p.linkType === 'guest_post' || p.linkType === 'link_insertion' || p.linkType === 'both'
              ? p.linkType
              : linkType,
          isSaasVerified: Boolean(p.isSaasVerified),
          saasScore: Number(p.saasScore) || 0,
          saasSignals: Array.isArray(p.saasSignals) ? p.saasSignals.map(String) : [],
          keywordMatched: Boolean(p.keywordMatched),
          liveStatus:
            p.liveStatus === 'verified' ||
            p.liveStatus === 'blocked' ||
            p.liveStatus === 'unreachable'
              ? p.liveStatus
              : 'unverified',
          status: 'new',
          source: 'ai_search',
          discoveredAt: today,
        }));

      const saved = await saveSiteProspectsBatch(uid, toSave, savedDomainsSet);
      if (saved.length > 0) {
        setProspects((prev) => [...saved, ...prev]);
        setLatestResults(saved);
      } else {
        setLatestResults([]);
      }

      const filteredOut = Number(data.filteredOutCount) || 0;
      const modeText =
        data.searchMode === 'google_search_grounded'
          ? 'Live Google Search + SaaS check'
          : 'AI + live website verification';
      const summaryParts = [
        `${saved.length} new verified site(s) saved (${modeText})`,
        filteredOut > 0 ? `${filteredOut} non-SaaS/unreachable filtered out` : '',
        rawProspects.length > saved.length
          ? `${rawProspects.length - saved.length} duplicate(s) skipped`
          : '',
      ].filter(Boolean);
      setNotice(summaryParts.join(' · '));
      setSearchNotes(data.groundingNotice || data.searchNotes || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to discover SaaS websites.');
    } finally {
      setSearching(false);
    }
  }

  async function handleManualVerify(e: React.FormEvent) {
    e.preventDefault();
    const cleanUrl = manualUrl.trim();
    if (!cleanUrl) return;
    setVerifyingManual(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/prospects/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: cleanUrl,
          keyword: keyword.trim(),
          country,
          niche: niche.trim() || 'SaaS',
          linkType,
          saasOnly: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.prospect) {
        throw new Error(data.error || 'Could not verify this website.');
      }
      const p = data.prospect;
      const saved = await saveSingleSiteProspect(uid, {
        domain: String(p.domain || ''),
        name: String(p.name || p.domain || 'SaaS Site'),
        url: String(p.url || ''),
        targetPageUrl: String(p.targetPageUrl || ''),
        writeForUsUrl: String(p.writeForUsUrl || ''),
        contactUrl: String(p.contactUrl || ''),
        keyword: keyword.trim(),
        country,
        niche: niche.trim() || 'SaaS',
        linkType,
        isSaasVerified: Boolean(p.isSaasVerified),
        saasScore: Number(p.saasScore) || 0,
        saasSignals: Array.isArray(p.saasSignals) ? p.saasSignals.map(String) : [],
        keywordMatched: Boolean(p.keywordMatched),
        liveStatus: p.liveStatus || 'unverified',
        status: 'new',
        source: 'manual_check',
        discoveredAt: new Date().toISOString().slice(0, 10),
      });
      setProspects((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
      setManualUrl('');
      setNotice(
        `Checked & saved ${saved.domain}: SaaS Score ${saved.saasScore}/100 · ${
          saved.isSaasVerified ? 'SaaS verified' : 'Low SaaS signal'
        } · Keyword ${saved.keywordMatched ? 'matched' : 'not found on fetched HTML'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual check failed.');
    } finally {
      setVerifyingManual(false);
    }
  }

  async function handleStatusChange(item: SiteProspect, nextStatus: SiteProspectStatus) {
    try {
      const updated = await updateSiteProspect(uid, item, { status: nextStatus });
      setProspects((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
      setLatestResults((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  }

  async function handleSaveInlineDetails(item: SiteProspect) {
    try {
      const drNum = drDraft.trim() === '' ? undefined : Number(drDraft);
      const trafficNum = trafficDraft.trim() === '' ? undefined : Number(trafficDraft);
      const updated = await updateSiteProspect(uid, item, {
        notes: noteDraft,
        ...(drNum !== undefined && Number.isFinite(drNum) ? { dr: drNum } : {}),
        ...(trafficNum !== undefined && Number.isFinite(trafficNum)
          ? { estimatedTraffic: trafficNum }
          : {}),
      });
      setProspects((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
      setEditingNoteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save details.');
    }
  }

  async function handleDeleteOne(id: string) {
    try {
      await removeSiteProspect(uid, id);
      setProspects((prev) => prev.filter((x) => x.id !== id));
      setLatestResults((prev) => prev.filter((x) => x.id !== id));
      setSelectedIds((prev) => prev.filter((x) => x !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete site.');
    }
  }

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    setDeletingBulk(true);
    try {
      await removeSiteProspectsBatch(uid, selectedIds);
      const removed = new Set(selectedIds);
      setProspects((prev) => prev.filter((x) => !removed.has(x.id)));
      setLatestResults((prev) => prev.filter((x) => !removed.has(x.id)));
      setSelectedIds([]);
      setConfirmBulkDelete(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed.');
    } finally {
      setDeletingBulk(false);
    }
  }

  const filteredProspects = useMemo(() => {
    const q = pipelineSearch.trim().toLowerCase();
    return prospects.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (typeFilter !== 'all' && item.linkType !== typeFilter) return false;
      if (saasOnlyFilter && !item.isSaasVerified) return false;
      if (q) {
        const hay = `${item.domain} ${item.name} ${item.keyword} ${item.country} ${item.niche} ${item.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [prospects, statusFilter, typeFilter, saasOnlyFilter, pipelineSearch]);

  function exportCsv() {
    downloadCsv(
      `saas-sites-${(keyword || 'prospects').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Domain',
        'Name',
        'Keyword',
        'Country',
        'Niche',
        'Link Type',
        'SaaS Verified',
        'SaaS Score',
        'SaaS Signals',
        'Keyword Matched',
        'Live Status',
        'Target Article URL',
        'Write For Us URL',
        'Contact URL',
        'DR',
        'Est Traffic',
        'In Inventory',
        'Inventory GP Price',
        'Status',
        'Notes',
        'Discovered At',
      ],
      filteredProspects.map((p) => {
        const inv = inventoryByDomain.get(normalizeDomain(p.domain));
        return [
          p.domain,
          p.name,
          p.keyword,
          p.country,
          p.niche,
          LINK_TYPE_LABELS[p.linkType] || p.linkType,
          p.isSaasVerified ? 'Yes' : 'No',
          p.saasScore,
          (p.saasSignals || []).join(', '),
          p.keywordMatched ? 'Yes' : 'No',
          p.liveStatus,
          p.targetPageUrl || '',
          p.writeForUsUrl || '',
          p.contactUrl || '',
          p.dr ?? '',
          p.estimatedTraffic ?? '',
          inv ? 'Yes' : 'No',
          inv ? `${inv.currency} ${inv.guestPostPrice}` : '',
          p.status,
          p.notes || '',
          p.discoveredAt,
        ];
      })
    );
  }

  const footprintQueries = useMemo(() => {
    const kw = keyword.trim() || 'SOC 2';
    const tld = COUNTRY_TLD_MAP[country] || '';
    const countryHint = country !== 'Global' && !tld ? `"${country}"` : '';
    const prefix = [tld, countryHint].filter(Boolean).join(' ');
    const withPrefix = (q: string) => (prefix ? `${prefix} ${q}` : q);
    return [
      {
        label: 'Guest Post — Write For Us (SaaS)',
        query: withPrefix(`"${kw}" "write for us" saas`),
      },
      {
        label: 'Guest Post — Contribute / Guest Article',
        query: withPrefix(`"${kw}" ("guest post" OR "contribute" OR "submit article") software`),
      },
      {
        label: 'Link Insertion — Existing Guides & Checklists',
        query: withPrefix(`inurl:blog "${kw}" (checklist OR guide OR framework) saas`),
      },
      {
        label: 'Link Insertion — Best Tools / Alternatives',
        query: withPrefix(`inurl:blog "${kw}" (tools OR software OR alternatives OR comparison)`),
      },
      {
        label: 'Direct SaaS Compliance Blogs',
        query: withPrefix(`"${kw}" "pricing" "book a demo" inurl:blog`),
      },
    ];
  }, [keyword, country]);

  function getSearchEngineUrl(engine: 'google' | 'bing' | 'ddg' | 'brave', queryStr: string): string {
    const enc = encodeURIComponent(queryStr);
    if (engine === 'bing') return `https://www.bing.com/search?q=${enc}`;
    if (engine === 'ddg') return `https://duckduckgo.com/?q=${enc}`;
    if (engine === 'brave') return `https://search.brave.com/search?q=${enc}`;
    return `https://www.google.com/search?q=${enc}`;
  }

  const existingForKeywordCount = useMemo(() => {
    const k = keyword.trim().toLowerCase();
    if (!k) return prospects.length;
    return prospects.filter((p) => p.keyword.toLowerCase() === k).length;
  }, [prospects, keyword]);

  const allFilteredSelected =
    filteredProspects.length > 0 && filteredProspects.every((p) => selectedIds.includes(p.id));

  function toggleSelectAllFiltered() {
    if (allFilteredSelected) {
      const fSet = new Set(filteredProspects.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filteredProspects.map((p) => p.id)]);
      setSelectedIds(Array.from(merged));
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            SaaS &amp; Keyword Sites Finder
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Find real B2B SaaS websites for Guest Post or Link Insertion in batches — no Ahrefs required. Automatically verifies live pages, SaaS signals, keyword match, and skips duplicates.
          </p>
        </div>
        <div className="inline-flex border border-slate-200 rounded-lg p-0.5 bg-slate-50">
          {[
            { id: 'discover' as const, label: 'Find SaaS Sites' },
            { id: 'pipeline' as const, label: `Saved Pipeline (${prospects.length})` },
            { id: 'footprints' as const, label: 'Free Footprints (0 Credits)' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900">
          {notice}
        </div>
      )}
      {searchNotes && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900">
          {searchNotes}
        </div>
      )}

      {/* Tab 1: Discover */}
      {tab === 'discover' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Client Keyword
                </label>
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="e.g. SOC 2, ISO 27001, cybersecurity"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Outreach Type</label>
                <select
                  value={linkType}
                  onChange={(e) => setLinkType(e.target.value as SiteProspectLinkType)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="both">Both (GP &amp; LI)</option>
                  <option value="guest_post">Guest Post Only</option>
                  <option value="link_insertion">Link Insertion Only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Batch Size</label>
                <select
                  value={batchSize}
                  onChange={(e) => setBatchSize(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value={6}>Small (6 sites)</option>
                  <option value={8}>Medium (8 sites)</option>
                  <option value={12}>Large (12 sites)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-slate-700">Niche:</label>
                  <input
                    type="text"
                    value={niche}
                    onChange={(e) => setNiche(e.target.value)}
                    placeholder="B2B SaaS"
                    className="w-40 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saasOnly}
                    onChange={(e) => setSaasOnly(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Strict SaaS Only (skip Reddit, G2, directories, news)
                </label>
              </div>

              <div className="flex items-center gap-2">
                {existingForKeywordCount > 0 && (
                  <span className="text-xs text-slate-500">
                    {existingForKeywordCount} already saved for &ldquo;{keyword.trim()}&rdquo;
                  </span>
                )}
                <button
                  type="button"
                  disabled={searching || !keyword.trim()}
                  onClick={runDiscoveryBatch}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {searching
                    ? 'Searching & verifying sites...'
                    : existingForKeywordCount > 0
                      ? 'Find Next Batch'
                      : 'Find SaaS Batch'}
                </button>
              </div>
            </div>
          </div>

          {/* Quick Manual Check */}
          <form
            onSubmit={handleManualVerify}
            className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3"
          >
            <div className="text-xs font-medium text-slate-700 shrink-0">
              Verify &amp; Add Any Site (0 Credits):
            </div>
            <input
              type="text"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="Paste any SaaS URL or blog article (e.g. https://example.com/blog/soc-2)"
              className="flex-1 min-w-[240px] px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              disabled={verifyingManual || !manualUrl.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {verifyingManual ? 'Checking...' : 'Check & Save'}
            </button>
          </form>

          {/* Latest Batch Results */}
          {latestResults.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Latest Batch ({latestResults.length} newly saved)
                </h3>
                <button
                  type="button"
                  onClick={() => setTab('pipeline')}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  Open Full Pipeline →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3">Website</th>
                      <th className="py-2 px-3">SaaS Check</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3">Found Pages</th>
                      <th className="py-2 pl-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {latestResults.map((item) => {
                      const inv = inventoryByDomain.get(normalizeDomain(item.domain));
                      const targetHref = safeHttpHref(item.targetPageUrl);
                      const wfuHref = safeHttpHref(item.writeForUsUrl);
                      const contactHref = safeHttpHref(item.contactUrl);
                      return (
                        <tr key={item.id}>
                          <td className="py-2.5 pr-3">
                            <div className="font-mono font-medium text-slate-900">{item.domain}</div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                              {item.name}
                            </div>
                            {inv && (
                              <div className="text-[11px] text-emerald-700 font-medium mt-0.5">
                                In Inventory · {inv.currency} {inv.guestPostPrice}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-medium text-slate-900">
                              {item.saasScore}/100{' '}
                              <span className={item.isSaasVerified ? 'text-emerald-700' : 'text-amber-700'}>
                                ({item.isSaasVerified ? 'SaaS' : 'Check'})
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.keywordMatched ? 'Keyword matched' : 'Topic related'} ·{' '}
                              {item.saasSignals.slice(0, 2).join(', ') || item.liveStatus}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                            {LINK_TYPE_LABELS[item.linkType]}
                          </td>
                          <td className="py-2.5 px-3 space-y-1">
                            {targetHref && (
                              <a
                                href={targetHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-700 hover:underline mr-2"
                              >
                                Article <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {wfuHref && (
                              <a
                                href={wfuHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline mr-2"
                              >
                                Write For Us <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {contactHref && (
                              <a
                                href={contactHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-600 hover:underline"
                              >
                                Contact <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {!targetHref && !wfuHref && !contactHref && (
                              <a
                                href={safeHttpHref(item.url) || `https://${item.domain}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-600 hover:underline"
                              >
                                Homepage <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            <select
                              value={item.status}
                              onChange={(e) =>
                                handleStatusChange(item, e.target.value as SiteProspectStatus)
                              }
                              className="text-[11px] px-2 py-1 border border-slate-200 rounded-md bg-white"
                            >
                              <option value="new">New</option>
                              <option value="shortlisted">Shortlisted</option>
                              <option value="contacted">Contacted</option>
                              <option value="saved">Saved</option>
                              <option value="rejected">Rejected</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Saved Pipeline */}
      {tab === 'pipeline' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={pipelineSearch}
                  onChange={(e) => setPipelineSearch(e.target.value)}
                  placeholder="Search domain, keyword, country..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | SiteProspectStatus)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="all">All Status</option>
                <option value="new">New</option>
                <option value="shortlisted">Shortlisted</option>
                <option value="contacted">Contacted</option>
                <option value="saved">Saved</option>
                <option value="rejected">Rejected</option>
              </select>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | SiteProspectLinkType)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="all">All Types</option>
                <option value="guest_post">Guest Post</option>
                <option value="link_insertion">Link Insertion</option>
                <option value="both">Both</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={saasOnlyFilter}
                  onChange={(e) => setSaasOnlyFilter(e.target.checked)}
                />
                SaaS Verified Only
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedIds.length > 0 && !confirmBulkDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected ({selectedIds.length})
                </button>
              )}
              {confirmBulkDelete && (
                <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                  <span className="text-[11px] text-red-800">
                    Delete {selectedIds.length}?
                  </span>
                  <button
                    type="button"
                    disabled={deletingBulk}
                    onClick={handleBulkDelete}
                    className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700 disabled:opacity-50"
                  >
                    {deletingBulk ? 'Deleting...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="px-1.5 py-0.5 text-[11px] text-slate-600 hover:underline"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={filteredProspects.length === 0}
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV ({filteredProspects.length})
              </button>
            </div>
          </div>

          {loadingPipeline ? (
            <div className="py-10 text-center text-xs text-slate-500">Loading saved sites...</div>
          ) : filteredProspects.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No saved sites match this filter. Run a batch in &ldquo;Find SaaS Sites&rdquo; to start collecting.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-2 w-8">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        aria-label="Select all filtered sites"
                      />
                    </th>
                    <th className="py-2 pr-3">Domain / Keyword</th>
                    <th className="py-2 px-3">SaaS Score</th>
                    <th className="py-2 px-3">Outreach Links</th>
                    <th className="py-2 px-3">DR / Traffic</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProspects.map((item) => {
                    const inv = inventoryByDomain.get(normalizeDomain(item.domain));
                    const targetHref = safeHttpHref(item.targetPageUrl);
                    const wfuHref = safeHttpHref(item.writeForUsUrl);
                    const contactHref = safeHttpHref(item.contactUrl);
                    const isEditing = editingNoteId === item.id;

                    return (
                      <tr key={item.id} className="align-top hover:bg-slate-50/60">
                        <td className="py-2.5 pr-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.id)}
                            onChange={() =>
                              setSelectedIds((prev) =>
                                prev.includes(item.id)
                                  ? prev.filter((x) => x !== item.id)
                                  : [...prev, item.id]
                              )
                            }
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-mono font-medium text-slate-900">{item.domain}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.keyword || '—'} · {item.country} · {LINK_TYPE_LABELS[item.linkType]}
                          </div>
                          {inv && (
                            <div className="text-[11px] font-medium text-emerald-700 mt-0.5">
                              In Inventory · {inv.currency} {inv.guestPostPrice}
                              {inv.linkInsertionPrice ? ` / LI ${inv.linkInsertionPrice}` : ''}
                            </div>
                          )}
                          {isEditing ? (
                            <div className="mt-2 space-y-1.5 max-w-xs">
                              <input
                                type="text"
                                value={noteDraft}
                                onChange={(e) => setNoteDraft(e.target.value)}
                                placeholder="Outreach note / price quoted..."
                                className="w-full px-2 py-1 text-[11px] border border-slate-200 rounded"
                              />
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  value={drDraft}
                                  onChange={(e) => setDrDraft(e.target.value)}
                                  placeholder="DR"
                                  className="w-16 px-2 py-1 text-[11px] border border-slate-200 rounded"
                                />
                                <input
                                  type="number"
                                  value={trafficDraft}
                                  onChange={(e) => setTrafficDraft(e.target.value)}
                                  placeholder="Traffic"
                                  className="w-24 px-2 py-1 text-[11px] border border-slate-200 rounded"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveInlineDetails(item)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-slate-900 rounded"
                                >
                                  <Check className="w-3 h-3" /> Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingNoteId(null)}
                                  className="text-[11px] text-slate-500 hover:underline"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            item.notes && (
                              <div className="text-[11px] text-slate-600 mt-1 max-w-xs break-words">
                                {item.notes}
                              </div>
                            )
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-medium text-slate-900">
                            {item.saasScore}/100
                          </div>
                          <div
                            className={`text-[11px] ${
                              item.isSaasVerified ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {item.isSaasVerified ? 'SaaS Verified' : 'Needs Review'}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {item.keywordMatched ? 'Keyword found' : item.liveStatus}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          <div>
                            <a
                              href={safeHttpHref(item.url) || `https://${item.domain}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-slate-700 hover:underline"
                            >
                              Site <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                          {targetHref && (
                            <div>
                              <a
                                href={targetHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                              >
                                Target Article <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                          {wfuHref && (
                            <div>
                              <a
                                href={wfuHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                              >
                                Write For Us <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                          {contactHref && (
                            <div>
                              <a
                                href={contactHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-600 hover:underline"
                              >
                                Contact <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          <div>DR: {item.dr !== undefined ? item.dr : '—'}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.estimatedTraffic !== undefined
                              ? item.estimatedTraffic.toLocaleString()
                              : '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            value={item.status}
                            onChange={(e) =>
                              handleStatusChange(item, e.target.value as SiteProspectStatus)
                            }
                            className={`text-[11px] font-medium px-2 py-1 rounded-md border border-slate-200 ${STATUS_STYLES[item.status]}`}
                          >
                            <option value="new">New</option>
                            <option value="shortlisted">Shortlisted</option>
                            <option value="contacted">Contacted</option>
                            <option value="saved">Saved</option>
                            <option value="rejected">Rejected</option>
                          </select>
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(item.id);
                              setNoteDraft(item.notes || '');
                              setDrDraft(item.dr !== undefined ? String(item.dr) : '');
                              setTrafficDraft(
                                item.estimatedTraffic !== undefined
                                  ? String(item.estimatedTraffic)
                                  : ''
                              );
                            }}
                            className="text-[11px] font-medium text-blue-700 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteOne(item.id)}
                            aria-label={`Delete ${item.domain}`}
                            className="text-slate-400 hover:text-red-600 align-middle"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Free Footprints */}
      {tab === 'footprints' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Keyword</label>
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {footprintQueries.map((fp) => (
              <div
                key={fp.label}
                className="p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">{fp.label}</div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">
                    {fp.query}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {(['google', 'bing', 'ddg', 'brave'] as const).map((eng) => (
                    <a
                      key={eng}
                      href={getSearchEngineUrl(eng, fp.query)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md capitalize"
                    >
                      {eng === 'ddg' ? 'DuckDuckGo' : eng}
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Found a good SaaS website from search? Paste it into &ldquo;Verify &amp; Add Any Site&rdquo; on the Find SaaS Sites tab to auto-check SaaS signals, keyword match, and outreach links.
          </p>
        </div>
      )}
    </div>
  );
}
