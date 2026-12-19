import {
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Plus,
  ScanSearch,
  Settings2,
  ShoppingBag,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { normalizeDomain } from '../data/platformPresets';
import type {
  CustomLookupApiConfig,
  DomainPlatformComparison,
  OrderCartItem,
  PlatformCheckDiagnostic,
  PlatformConfig,
  PlatformOfferMatch,
  PublisherSite,
  UserIntegrationSecrets,
} from '../types';

interface CheckPlatformViewProps {
  secrets: UserIntegrationSecrets;
  sites: PublisherSite[];
  platforms?: PlatformConfig[];
  orderCartItems?: OrderCartItem[];
  onAddToOrderCart?: (item: OrderCartItem) => void;
  onOpenOrders?: () => void;
  onSaveSecrets: (next: {
    growwerApiKey: string;
    linkioApiKey: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
    geminiApiKeys?: UserIntegrationSecrets['geminiApiKeys'];
  }) => Promise<void>;
  onSaveSite: (
    draft: Omit<PublisherSite, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
}

export function CheckPlatformView({
  secrets,
  sites,
  platforms = [],
  orderCartItems = [],
  onAddToOrderCart,
  onOpenOrders,
  onSaveSecrets,
  onSaveSite,
}: CheckPlatformViewProps) {
  const [batchMode, setBatchMode] = useState(false);
  const [queryInput, setQueryInput] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [minDrFilter, setMinDrFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [minTrafficFilter, setMinTrafficFilter] = useState('');
  const [trafficSource, setTrafficSource] = useState<'any' | 'similarweb' | 'ahrefs'>('any');
  const [searchScope, setSearchScope] = useState<'all' | 'selected'>('all');
  const [selectedPlatformIds, setSelectedPlatformIds] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [comparisons, setComparisons] = useState<DomainPlatformComparison[]>([]);
  const [diagnostics, setDiagnostics] = useState<PlatformCheckDiagnostic[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  // Price Comparison Popup State
  const [selectedComparison, setSelectedComparison] = useState<DomainPlatformComparison | null>(
    null
  );
  const [savingToInventory, setSavingToInventory] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState('');

  // Connected Platform Keys & Custom MCP Manager
  const hasAnyKey = Boolean(
    secrets.collaboratorApiKey?.trim() ||
      secrets.linkioApiKey?.trim() ||
      secrets.growwerApiKey?.trim() ||
      secrets.linkwatcherApiKey?.trim() ||
      (secrets.customLookupApis || []).some((c) => c.enabled && c.endpointUrl.trim())
  );
  const [configOpen, setConfigOpen] = useState(!hasAnyKey);

  const [collabKey, setCollabKey] = useState(secrets.collaboratorApiKey || '');
  const [linkioKey, setLinkioKey] = useState(secrets.linkioApiKey || '');
  const [growwerKey, setGrowwerKey] = useState(secrets.growwerApiKey || '');
  const [linkwatcherKey, setLinkwatcherKey] = useState(secrets.linkwatcherApiKey || '');
  const [customApis, setCustomApis] = useState<CustomLookupApiConfig[]>(
    secrets.customLookupApis || []
  );

  // Add custom MCP/REST platform form
  const [addingCustom, setAddingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customOrderUrl, setCustomOrderUrl] = useState('');
  const [customDetailsUrl, setCustomDetailsUrl] = useState('');
  const [customWebsiteUrl, setCustomWebsiteUrl] = useState('');
  const [customProtocol, setCustomProtocol] = useState<'full_api' | 'mcp' | 'rest_get'>('full_api');
  const [customAuthScheme, setCustomAuthScheme] = useState<'bearer' | 'x_api_key'>('bearer');
  const [customApiKey, setCustomApiKey] = useState('');

  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState('');
  const [testingCollab, setTestingCollab] = useState(false);
  const [collabTestResult, setCollabTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setCollabKey(secrets.collaboratorApiKey || '');
    setLinkioKey(secrets.linkioApiKey || '');
    setGrowwerKey(secrets.growwerApiKey || '');
    setLinkwatcherKey(secrets.linkwatcherApiKey || '');
    setCustomApis(secrets.customLookupApis || []);
  }, [secrets]);

  const isLinkioFullApi =
    secrets.linkioAccessMode === 'full_api' ||
    (secrets.linkioAccessMode !== 'mcp' && linkioKey.trim().startsWith('acc_'));

  const activePlatforms = useMemo(() => {
    const list: Array<{ id: string; name: string }> = [];
    if (collabKey.trim()) list.push({ id: 'collaborator', name: 'Collaborator.pro' });
    if (linkioKey.trim())
      list.push({ id: 'linkio', name: isLinkioFullApi ? 'Linkio Full API' : 'Linkio MCP' });
    if (growwerKey.trim()) list.push({ id: 'growwer', name: 'Growwer' });
    if (linkwatcherKey.trim()) list.push({ id: 'linkwatcher', name: 'Linkwatcher' });
    for (const c of customApis) {
      if (c.enabled && c.endpointUrl.trim()) list.push({ id: c.id, name: c.name });
    }
    return list;
  }, [collabKey, linkioKey, isLinkioFullApi, growwerKey, linkwatcherKey, customApis]);

  const activePlatformNames = useMemo(
    () => activePlatforms.map((p) => p.name),
    [activePlatforms]
  );

  function togglePlatformSelection(id: string) {
    setSelectedPlatformIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  const existingSiteByDomain = useMemo(() => {
    const map = new Map<string, PublisherSite>();
    for (const s of sites) {
      map.set(normalizeDomain(s.domain), s);
    }
    return map;
  }, [sites]);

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
        message: err instanceof Error ? err.message : 'Test request failed',
      });
    } finally {
      setTestingCollab(false);
    }
  }

  function handleAddCustomApi() {
    if (!customName.trim() || !customUrl.trim()) return;
    const next: CustomLookupApiConfig = {
      id: `custom_${Date.now().toString(36)}`,
      name: customName.trim().slice(0, 80),
      endpointUrl: customUrl.trim().slice(0, 500),
      orderEndpointUrl: customOrderUrl.trim().slice(0, 500),
      detailsEndpointUrl: customDetailsUrl.trim().slice(0, 500),
      websiteUrl: customWebsiteUrl.trim().slice(0, 500),
      apiKey: customApiKey.trim().slice(0, 256),
      protocol: customProtocol,
      authScheme: customAuthScheme,
      enabled: true,
    };
    setCustomApis((prev) => [...prev, next].slice(0, 40));
    setCustomName('');
    setCustomUrl('');
    setCustomOrderUrl('');
    setCustomDetailsUrl('');
    setCustomWebsiteUrl('');
    setCustomApiKey('');
    setAddingCustom(false);
  }

  async function handleSaveAllConfigs(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSavingConfig(true);
    setConfigNotice('');
    try {
      await onSaveSecrets({
        collaboratorApiKey: collabKey.trim(),
        linkioApiKey: linkioKey.trim(),
        linkioAccessMode: linkioKey.trim().startsWith('acc_')
          ? 'full_api'
          : secrets.linkioAccessMode,
        growwerApiKey: growwerKey.trim(),
        linkwatcherApiKey: linkwatcherKey.trim(),
        customLookupApis: customApis,
        geminiApiKeys: secrets.geminiApiKeys || [],
      });
      setConfigNotice('Read API & MCP credentials saved privately.');
    } finally {
      setSavingConfig(false);
    }
  }

  const canRunSearch = Boolean(
    queryInput.trim() ||
      categoryFilter.trim() ||
      countryFilter.trim() ||
      Number(minDrFilter) > 0 ||
      Number(maxPriceFilter) > 0 ||
      Number(minTrafficFilter) > 0
  );

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!canRunSearch) return;
    if (activePlatformNames.length === 0) {
      setConfigOpen(true);
      setSearchError('Add at least one platform Read API or MCP key below first.');
      return;
    }
    if (searchScope === 'selected' && selectedPlatformIds.length === 0) {
      setSearchError('Select at least one platform or switch scope to "All Platforms".');
      return;
    }

    setSearching(true);
    setSearchError('');
    setInventoryNotice('');
    try {
      const resp = await fetch('/api/platforms/check-site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: queryInput.trim(),
          category: categoryFilter.trim(),
          country: countryFilter.trim(),
          minDr: Number(minDrFilter) || undefined,
          maxPrice: Number(maxPriceFilter) || undefined,
          minTraffic: Number(minTrafficFilter) || undefined,
          trafficSource,
          selectedPlatforms: searchScope === 'selected' ? selectedPlatformIds : undefined,
          secrets: {
            collaboratorApiKey: collabKey.trim(),
            linkioApiKey: linkioKey.trim(),
            linkioAccessMode: secrets.linkioAccessMode,
            growwerApiKey: growwerKey.trim(),
            linkwatcherApiKey: linkwatcherKey.trim(),
            customLookupApis: customApis,
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Platform check failed');

      const nextComparisons: DomainPlatformComparison[] = Array.isArray(data.comparisons)
        ? data.comparisons
        : [];
      const nextDiagnostics: PlatformCheckDiagnostic[] = Array.isArray(data.diagnostics)
        ? data.diagnostics
        : [];

      setComparisons(nextComparisons);
      setDiagnostics(nextDiagnostics);
      setHasSearched(true);

      // Automatically open multi-platform price comparison popup when matched on >= 2 platforms
      const multiMatch = nextComparisons.find((c) => c.offers.length >= 2);
      if (multiMatch) {
        setSelectedComparison(multiMatch);
      } else if (!batchMode && queryInput.trim() && nextComparisons.length === 1) {
        setSelectedComparison(nextComparisons[0]);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Platform lookup failed');
    } finally {
      setSearching(false);
    }
  }

  function handleExportResultsCsv() {
    if (comparisons.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Domain',
      'Platform',
      'Guest Post Price',
      'Link Insertion Price',
      'Writing Fee',
      'Currency',
      'DR',
      'DA',
      'Traffic (Picked)',
      'Similarweb Traffic',
      'Ahrefs Traffic',
      'Category / Niche',
      'Country',
      'Language',
      'Link Type',
      'TAT Days',
      'Listing URL',
    ];
    const rows: string[] = [];
    for (const comp of comparisons) {
      for (const offer of comp.offers) {
        rows.push(
          [
            comp.domain,
            offer.platformName,
            offer.guestPostPrice || '',
            offer.linkInsertionPrice || '',
            offer.writingPrice || '',
            offer.currency,
            offer.dr || '',
            offer.da || '',
            offer.traffic || '',
            offer.similarwebTraffic || '',
            offer.ahrefsTraffic || '',
            offer.niche || '',
            offer.country || '',
            offer.language || '',
            offer.linkType || '',
            offer.turnaroundDays || '',
            offer.listingUrl || '',
          ]
            .map(esc)
            .join(',')
        );
      }
    }
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'platform-availability-export.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSaveOfferToInventory(comp: DomainPlatformComparison, offer: PlatformOfferMatch) {
    setSavingToInventory(true);
    setInventoryNotice('');
    try {
      const cleanDom = normalizeDomain(comp.domain);
      const existing = existingSiteByDomain.get(cleanDom);
      await onSaveSite(
        {
          domain: cleanDom,
          url: existing?.url || `https://${cleanDom}`,
          niche: offer.niche || existing?.niche || 'General',
          language: offer.language || existing?.language || 'English',
          country: offer.country || existing?.country || 'US',
          guestPostPrice: offer.guestPostPrice || existing?.guestPostPrice || 0,
          linkInsertionPrice: offer.linkInsertionPrice || existing?.linkInsertionPrice || 0,
          currency: offer.currency || existing?.currency || 'USD',
          da: Math.max(offer.da || 0, existing?.da || 0),
          dr: Math.max(offer.dr || 0, existing?.dr || 0),
          traffic: Math.max(offer.traffic || 0, existing?.traffic || 0),
          turnaroundDays: offer.turnaroundDays || existing?.turnaroundDays || 3,
          linkType: offer.linkType
            ? offer.linkType.charAt(0).toUpperCase() + offer.linkType.slice(1).toLowerCase()
            : existing?.linkType || 'Dofollow',
          siteType: existing?.siteType || 'Blog',
          editorialNotes: existing?.editorialNotes || `Found via ${offer.platformName}`,
          samplePostUrl: existing?.samplePostUrl || '',
        },
        existing?.id
      );
      setInventoryNotice(
        `${existing ? 'Updated' : 'Saved'} ${cleanDom} (${offer.currency} ${offer.guestPostPrice}) in Master Inventory.`
      );
    } finally {
      setSavingToInventory(false);
    }
  }

  function isInOrderCart(domain: string, platformId: string): boolean {
    const cleanDom = normalizeDomain(domain);
    return orderCartItems.some(
      (x) => normalizeDomain(x.domain) === cleanDom && x.platformId === platformId
    );
  }

  function handleAddOfferToOrderCart(
    comp: DomainPlatformComparison,
    offer: PlatformOfferMatch
  ) {
    if (!onAddToOrderCart) return;
    const defaultType =
      offer.guestPostPrice > 0 || offer.linkInsertionPrice === 0
        ? 'guest_post'
        : 'link_insertion';
    const pickedPrice =
      defaultType === 'guest_post'
        ? offer.guestPostPrice || offer.totalPrice || 0
        : offer.linkInsertionPrice || 0;
    onAddToOrderCart({
      id: `${offer.platformId}_${normalizeDomain(comp.domain)}`,
      domain: normalizeDomain(comp.domain),
      platformId: offer.platformId,
      platformName: offer.platformName,
      orderType: defaultType,
      price: pickedPrice,
      currency: offer.currency || 'USD',
      dr: offer.dr || comp.dr || 0,
      da: offer.da || comp.da || 0,
      traffic: offer.traffic || comp.traffic || 0,
      listingUrl: offer.listingUrl,
      remoteSiteId: offer.remoteSiteId,
      remoteProjectId: offer.remoteProjectId,
    });
  }

  return (
    <div className="space-y-6">
      {orderCartItems.length > 0 && onOpenOrders && (
        <div className="bg-slate-900 text-white rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <ShoppingBag className="w-4 h-4 text-blue-300 shrink-0" />
            <span>
              <strong className="font-mono tabular-nums">{orderCartItems.length}</strong> site(s) in Multi-Platform Order Cart ({Array.from(new Set(orderCartItems.map((i) => i.platformName))).join(', ')})
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenOrders}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-900 bg-white rounded-lg hover:bg-slate-100 whitespace-nowrap"
          >
            Open Multi-Platform Checkout
          </button>
        </div>
      )}
      {/* Main Search Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Check Site Availability &amp; Compare Platform Prices
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Searches your connected platform Read APIs &amp; MCP servers in real time (0 AI credits, 0 database quota). If a website is listed on multiple platforms, all prices open in a side-by-side popup.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" />
            {configOpen ? 'Hide API / MCP Setup' : `Configure Platforms (${activePlatformNames.length})`}
          </button>
        </div>

        {/* Active Platforms Text Summary (Zero-Pill Clean Typographic Strip) */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs border-y border-slate-100 py-2.5">
          <div className="text-slate-600 space-y-0.5">
            <div>
              <span className="font-medium text-slate-900 mr-2">Active Read Sources:</span>
              {activePlatformNames.length > 0 ? (
                <span>{activePlatformNames.join(' · ')}</span>
              ) : (
                <span className="text-amber-700">None configured yet — add a key below</span>
              )}
            </div>
            {platforms.length > 0 && (
              <div className="text-[11px] text-slate-500">
                <span className="font-medium text-slate-700 mr-1.5">Added Website Platforms ({platforms.length}):</span>
                {platforms.map((p) => p.name).join(' · ')}
                {onOpenOrders && (
                  <button
                    type="button"
                    onClick={onOpenOrders}
                    className="ml-2 text-blue-700 hover:underline font-medium"
                  >
                    Direct Order / Check Details →
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setBatchMode(false)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                !batchMode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single Site
            </button>
            <button
              type="button"
              onClick={() => setBatchMode(true)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                batchMode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Multi-Site Batch
            </button>
          </div>
        </div>

        {/* Search & Filter Form */}
        <form onSubmit={handleSearch} className="space-y-4">
          {/* Platform Scope Selector: All Platforms vs Select Specific Platforms */}
          {activePlatforms.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-700">Search Scope:</span>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setSearchScope('all')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      searchScope === 'all'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Connected ({activePlatforms.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchScope('selected')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      searchScope === 'selected'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Select Platforms
                  </button>
                </div>
              </div>

              {searchScope === 'selected' && (
                <div className="flex flex-wrap items-center gap-3">
                  {activePlatforms.map((p) => {
                    const checked = selectedPlatformIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="inline-flex items-center gap-1.5 cursor-pointer text-xs text-slate-700"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePlatformSelection(p.id)}
                          className="rounded border-slate-300 text-slate-900"
                        />
                        <span>{p.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Category, Country, DR, Traffic & Max Price Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <label className="block text-xs font-medium text-slate-700">
              Category / Niche (Optional)
              <input
                type="text"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                placeholder="e.g. Technology, Business"
                className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Country (Optional)
              <input
                type="text"
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                placeholder="e.g. United States, UK"
                className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Min DR (Optional)
              <input
                type="number"
                min={0}
                max={100}
                value={minDrFilter}
                onChange={(e) => setMinDrFilter(e.target.value)}
                placeholder="e.g. 30"
                className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Min Traffic / mo (Optional)
              <input
                type="number"
                min={0}
                value={minTrafficFilter}
                onChange={(e) => setMinTrafficFilter(e.target.value)}
                placeholder="e.g. 5000"
                className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Traffic Metric
              <select
                value={trafficSource}
                onChange={(e) =>
                  setTrafficSource(e.target.value as 'any' | 'similarweb' | 'ahrefs')
                }
                className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              >
                <option value="any">Any (Similarweb or Ahrefs)</option>
                <option value="similarweb">Similarweb Only</option>
                <option value="ahrefs">Ahrefs Organic Only</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Max GP Price (Optional)
              <input
                type="number"
                min={0}
                value={maxPriceFilter}
                onChange={(e) => setMaxPriceFilter(e.target.value)}
                placeholder="e.g. 150"
                className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </label>
          </div>

          {!batchMode ? (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[260px]">
                <ScanSearch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="Domain or keyword (leave blank to search by Category / Country)"
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-lg text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !canRunSearch}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                {searching ? 'Searching Platforms...' : 'Search Platforms'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <textarea
                rows={4}
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder={'Paste up to 15 domains (one per line or comma-separated):\nforbesposts.com\ntechjournal.com\nbusinessinsider.com'}
                className="w-full p-3 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Checks up to 15 domains across selected platforms in parallel.
                </span>
                <button
                  type="submit"
                  disabled={searching || !canRunSearch}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  {searching ? 'Checking Batch...' : 'Check All Domains'}
                </button>
              </div>
            </div>
          )}

          {searchError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {searchError}
            </div>
          )}
        </form>
      </div>

      {/* Platform Read API & Custom MCP Config Panel */}
      {configOpen && (
        <form
          onSubmit={handleSaveAllConfigs}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-4 h-4 text-slate-700" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Platform Read APIs &amp; MCP Connections
                </h3>
                <p className="text-xs text-slate-500">
                  Tokens are stored privately in your account and used only for server-side catalog lookups.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAddingCustom((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Custom MCP / API Platform
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Collaborator.pro API v2 */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  Collaborator.pro API v2 Personal Token
                </label>
                <button
                  type="button"
                  onClick={handleTestCollaborator}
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
                placeholder="Collaborator personal API token (X-Api-Key)"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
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

            {/* Linkio API / MCP */}
            <label className="block text-xs font-medium text-slate-700 space-y-1.5">
              <span>
                {isLinkioFullApi
                  ? 'Linkio Full Access API Key (acc_... · REST + MCP)'
                  : 'Linkio MCP / API Key (https://mcp.linkio.com/mcp)'}
              </span>
              <input
                type="password"
                value={linkioKey}
                onChange={(e) => setLinkioKey(e.target.value)}
                placeholder={isLinkioFullApi ? 'acc_...' : 'acc_... or pub_...'}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
              />
            </label>

            {/* Growwer API */}
            <label className="block text-xs font-medium text-slate-700 space-y-1.5">
              <span>Growwer API v1 Key (Buyer &amp; Seller Medias)</span>
              <input
                type="password"
                value={growwerKey}
                onChange={(e) => setGrowwerKey(e.target.value)}
                placeholder="gw_sk_..."
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
              />
            </label>

            {/* Linkwatcher API */}
            <label className="block text-xs font-medium text-slate-700 space-y-1.5">
              <span>Linkwatcher Partner API / MCP Key</span>
              <input
                type="password"
                value={linkwatcherKey}
                onChange={(e) => setLinkwatcherKey(e.target.value)}
                placeholder="lw_live_..."
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
              />
            </label>
          </div>

          {/* Add Custom Platform Form */}
          {addingCustom && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                Add Any External Platform (MCP Server or Read JSON API)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Platform Name (e.g. WhitePress)"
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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  type="url"
                  value={customWebsiteUrl}
                  onChange={(e) => setCustomWebsiteUrl(e.target.value)}
                  placeholder="Portal / Checkout URL (optional)"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                />
                {(customProtocol === 'rest_get' || customProtocol === 'full_api') && (
                  <>
                    <input
                      type="url"
                      value={customOrderUrl}
                      onChange={(e) => setCustomOrderUrl(e.target.value)}
                      placeholder="Order POST API URL (optional)"
                      className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                    />
                    <input
                      type="url"
                      value={customDetailsUrl}
                      onChange={(e) => setCustomDetailsUrl(e.target.value)}
                      placeholder="Order Status GET API URL (optional)"
                      className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </>
                )}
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

          {/* Custom Platforms Table */}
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
                          aria-label={`Remove ${cfg.name}`}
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
            <span className="text-xs text-emerald-700 font-medium">{configNotice}</span>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {savingConfig ? 'Saving Keys...' : 'Save Platform Read Keys'}
            </button>
          </div>
        </form>
      )}

      {/* Per-Platform Diagnostics Strip */}
      {diagnostics.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          {diagnostics.map((d) => (
            <div key={d.platformId} className="flex items-center gap-1.5">
              {d.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
              )}
              <span className="font-semibold text-slate-900">{d.platformName}:</span>
              <span className={d.ok ? 'text-slate-600' : 'text-red-600'}>{d.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Lookup Results Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {searching ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : !hasSearched ? (
          <div className="p-12 text-center">
            <h3 className="text-sm font-semibold text-slate-900">
              Ready to Search Websites Across Connected Platforms
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 max-w-md mx-auto">
              Search any domain above to check availability and compare Guest Post &amp; Link Insertion rates side-by-side across Collaborator.pro, Linkio, Growwer, Linkwatcher, and custom MCP APIs.
            </p>
          </div>
        ) : comparisons.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-sm font-semibold text-slate-900">
              No matching sites returned by your connected platforms
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 max-w-md mx-auto">
              Check the platform status strip above or verify that your query domain is listed publicly in the connected catalog.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-700">
                Found <strong className="font-mono tabular-nums">{comparisons.length}</strong>{' '}
                website(s) matching your query &amp; filters
              </span>
              <button
                type="button"
                onClick={handleExportResultsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV ({comparisons.length})
              </button>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Website Domain</th>
                  <th className="py-2.5 px-4">Available Platforms</th>
                  <th className="py-2.5 px-4 text-right">Guest Post Price</th>
                  <th className="py-2.5 px-4 text-right">Link Insertion</th>
                  <th className="py-2.5 px-4 text-right">DR / DA</th>
                  <th className="py-2.5 px-4 text-right">Traffic</th>
                  <th className="py-2.5 px-4 text-right">Comparison</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {comparisons.map((comp) => {
                  const isMulti = comp.offers.length >= 2;
                  const firstCurr = comp.offers[0]?.currency || 'USD';
                  return (
                    <tr key={comp.domain} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {comp.domain}
                        </div>
                        <div className="text-xs text-slate-500">
                          {isMulti
                            ? `Listed on ${comp.offers.length} platforms · Best: ${comp.bestPlatformName}`
                            : `Listed on ${comp.offers[0]?.platformName}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {comp.offers.map((o) => o.platformName).join(' · ')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                        {comp.minGpPrice > 0
                          ? comp.maxGpPrice > comp.minGpPrice
                            ? `${firstCurr} ${comp.minGpPrice} – ${comp.maxGpPrice}`
                            : `${firstCurr} ${comp.minGpPrice}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                        {comp.minLiPrice > 0 ? `${firstCurr} ${comp.minLiPrice}` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                        {comp.dr} / {comp.da}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                        <div>{comp.traffic > 0 ? comp.traffic.toLocaleString() : '—'}</div>
                        {(comp.similarwebTraffic || comp.ahrefsTraffic) && (
                          <div className="text-[11px] text-slate-400">
                            {comp.similarwebTraffic ? `SW ${comp.similarwebTraffic.toLocaleString()}` : ''}
                            {comp.similarwebTraffic && comp.ahrefsTraffic ? ' · ' : ''}
                            {comp.ahrefsTraffic ? `AH ${comp.ahrefsTraffic.toLocaleString()}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {onAddToOrderCart && comp.offers[0] && (
                          <button
                            type="button"
                            onClick={() => handleAddOfferToOrderCart(comp, comp.offers[0])}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                              isInOrderCart(comp.domain, comp.offers[0].platformId)
                                ? 'text-emerald-800 bg-emerald-50 border border-emerald-200'
                                : 'text-slate-800 bg-slate-100 hover:bg-slate-200'
                            }`}
                          >
                            {isInOrderCart(comp.domain, comp.offers[0].platformId)
                              ? 'In Order Cart'
                              : `+ Order (${comp.offers[0].platformName})`}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setInventoryNotice('');
                            setSelectedComparison(comp);
                          }}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                            isMulti
                              ? 'text-white bg-blue-700 hover:bg-blue-800'
                              : 'text-slate-700 bg-white border border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {isMulti ? `Compare ${comp.offers.length} Prices` : 'View Details'}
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

      {/* Multi-Platform Price Comparison Popup */}
      {selectedComparison && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="text-xs font-medium text-blue-700">
                  Platform Availability &amp; Price Comparison
                </div>
                <h3 className="text-lg font-mono font-bold text-slate-900 mt-0.5">
                  {selectedComparison.domain}
                </h3>
                <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-2">
                  <span>Available on {selectedComparison.offers.length} platform(s)</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">
                    DR {selectedComparison.dr} / DA {selectedComparison.da}
                  </span>
                  {selectedComparison.traffic > 0 && (
                    <>
                      <span>·</span>
                      <span className="font-mono tabular-nums">
                        {selectedComparison.traffic.toLocaleString()} visits/mo
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedComparison(null)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Close comparison modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedComparison.offers.length >= 2 && selectedComparison.minGpPrice > 0 && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-emerald-900">
                  Lowest Price Found: {selectedComparison.offers[0].currency}{' '}
                  {selectedComparison.minGpPrice} on {selectedComparison.bestPlatformName}
                </span>
                {selectedComparison.maxGpPrice > selectedComparison.minGpPrice && (
                  <span className="font-mono tabular-nums font-semibold text-emerald-800">
                    Save {selectedComparison.offers[0].currency}{' '}
                    {(selectedComparison.maxGpPrice - selectedComparison.minGpPrice).toFixed(2)} vs highest platform
                  </span>
                )}
              </div>
            )}

            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-3">Platform</th>
                    <th className="py-2.5 px-3 text-right">Guest Post</th>
                    <th className="py-2.5 px-3 text-right">Link Insertion</th>
                    <th className="py-2.5 px-3 text-right">Writing Fee</th>
                    <th className="py-2.5 px-3">Type &amp; TAT</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedComparison.offers.map((offer, idx) => {
                    const isLowest = idx === 0 && selectedComparison.offers.length >= 2;
                    return (
                      <tr key={`${offer.platformId}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900">{offer.platformName}</div>
                          {isLowest && (
                            <div className="text-[11px] font-medium text-emerald-700">
                              Lowest Rate
                            </div>
                          )}
                          {offer.niche && (
                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                              {offer.niche}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {offer.guestPostPrice > 0
                            ? `${offer.currency} ${offer.guestPostPrice.toFixed(2)}`
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {offer.linkInsertionPrice > 0
                            ? `${offer.currency} ${offer.linkInsertionPrice.toFixed(2)}`
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                          {offer.writingPrice
                            ? `${offer.currency} ${offer.writingPrice.toFixed(2)}`
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          {offer.linkType}
                          {offer.turnaroundDays ? ` · ${offer.turnaroundDays}d` : ''}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap space-x-2.5">
                          {onAddToOrderCart && (
                            <button
                              type="button"
                              onClick={() => handleAddOfferToOrderCart(selectedComparison, offer)}
                              className={`px-2.5 py-1 text-xs font-medium rounded ${
                                isInOrderCart(selectedComparison.domain, offer.platformId)
                                  ? 'text-emerald-800 bg-emerald-50 border border-emerald-200'
                                  : 'text-white bg-slate-900 hover:bg-slate-800'
                              }`}
                            >
                              {isInOrderCart(selectedComparison.domain, offer.platformId)
                                ? 'Added to Order'
                                : '+ Order Here'}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={savingToInventory}
                            onClick={() => handleSaveOfferToInventory(selectedComparison, offer)}
                            className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-40"
                          >
                            Save to Inventory
                          </button>
                          {offer.listingUrl && (
                            <a
                              href={offer.listingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Open <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {inventoryNotice && (
              <div className="text-xs font-medium text-emerald-700">{inventoryNotice}</div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedComparison(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
