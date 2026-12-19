import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { normalizeDomain } from '../data/platformPresets';
import { downloadCsv } from '../utils/exportCsv';
import type {
  CustomLookupApiConfig,
  MarketplaceOrderBatch,
  OrderBrief,
  OrderCartItem,
  PlatformConfig,
  PlatformLiveDetailsResult,
  PlatformOrderItemResult,
  PublisherSite,
  UserIntegrationSecrets,
} from '../types';

interface OrdersViewProps {
  cartItems: OrderCartItem[];
  secrets: UserIntegrationSecrets;
  platforms: PlatformConfig[];
  sites?: PublisherSite[];
  orderBatches: MarketplaceOrderBatch[];
  onAddToOrderCart: (item: OrderCartItem) => void;
  onRemoveCartItem: (id: string) => void;
  onUpdateCartItemType: (id: string, orderType: 'guest_post' | 'link_insertion') => void;
  onClearCart: () => void;
  onSaveOrderBatch: (params: {
    targetUrl: string;
    anchorText: string;
    completeCheckout: boolean;
    results: PlatformOrderItemResult[];
  }) => Promise<MarketplaceOrderBatch>;
  onSaveSecrets: (next: {
    growwerApiKey: string;
    linkioApiKey: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
    geminiApiKeys?: UserIntegrationSecrets['geminiApiKeys'];
  }) => Promise<void>;
  onGoToCheckPlatforms: () => void;
}

interface UnifiedPlatformOption {
  id: string;
  name: string;
  kindLabel: string;
  hasApi: boolean;
  portalUrl?: string;
}

const INITIAL_BRIEF: OrderBrief = {
  targetUrl: '',
  anchorText: '',
  articleTitle: '',
  articleHtml: '',
  writingMode: 'platform_writes',
  linkingFromUrl: '',
  notes: '',
  completeCheckout: false,
};

function statusLabel(status: PlatformOrderItemResult['status']): {
  text: string;
  className: string;
} {
  switch (status) {
    case 'submitted':
      return { text: 'Order Placed', className: 'text-emerald-700 font-semibold' };
    case 'in_cart':
      return { text: 'In Platform Cart', className: 'text-blue-700 font-semibold' };
    case 'estimated':
      return { text: 'Price Verified', className: 'text-blue-700 font-medium' };
    case 'manual_checkout':
      return { text: 'Open Site Checkout', className: 'text-amber-700 font-medium' };
    default:
      return { text: 'Failed', className: 'text-red-600 font-medium' };
  }
}

export function OrdersView({
  cartItems,
  secrets,
  platforms,
  sites = [],
  orderBatches,
  onAddToOrderCart,
  onRemoveCartItem,
  onUpdateCartItemType,
  onClearCart,
  onSaveOrderBatch,
  onSaveSecrets,
  onGoToCheckPlatforms,
}: OrdersViewProps) {
  const [brief, setBrief] = useState<OrderBrief>(INITIAL_BRIEF);
  const [placing, setPlacing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [latestResults, setLatestResults] = useState<PlatformOrderItemResult[]>([]);
  const [copiedBrief, setCopiedBrief] = useState(false);

  // Unified platform selector for Direct Order & Live Details
  const unifiedPlatforms = useMemo<UnifiedPlatformOption[]>(() => {
    const list: UnifiedPlatformOption[] = [];
    const seenNames = new Set<string>();

    const addOpt = (opt: UnifiedPlatformOption) => {
      const key = opt.name.toLowerCase().trim();
      if (seenNames.has(key)) return;
      seenNames.add(key);
      list.push(opt);
    };

    addOpt({
      id: 'collaborator',
      name: 'Collaborator.pro',
      kindLabel: secrets.collaboratorApiKey?.trim() ? 'API v2 Connected' : 'API Key Needed',
      hasApi: Boolean(secrets.collaboratorApiKey?.trim()),
      portalUrl: 'https://collaborator.pro/deal',
    });
    addOpt({
      id: 'growwer',
      name: 'Growwer',
      kindLabel: secrets.growwerApiKey?.trim() ? 'API v1 Connected' : 'API Key Needed',
      hasApi: Boolean(secrets.growwerApiKey?.trim()),
      portalUrl: 'https://tool.growwer.com',
    });
    const linkioIsFullApi =
      Boolean(secrets.linkioApiKey?.trim()) &&
      (secrets.linkioAccessMode === 'full_api' ||
        (secrets.linkioAccessMode !== 'mcp' && secrets.linkioApiKey.trim().startsWith('acc_')));
    addOpt({
      id: 'linkio',
      name: 'Linkio',
      kindLabel: secrets.linkioApiKey?.trim()
        ? linkioIsFullApi
          ? 'Full Access API'
          : 'MCP Connected'
        : 'API / MCP Key Needed',
      hasApi: Boolean(secrets.linkioApiKey?.trim()),
      portalUrl: 'https://app.linkio.com',
    });
    addOpt({
      id: 'linkwatcher',
      name: 'Linkwatcher',
      kindLabel: secrets.linkwatcherApiKey?.trim() ? 'API/MCP Connected' : 'API Key Needed',
      hasApi: Boolean(secrets.linkwatcherApiKey?.trim()),
      portalUrl: 'https://app.linkwatcher.io',
    });

    for (const c of secrets.customLookupApis || []) {
      if (!c.enabled) continue;
      addOpt({
        id: c.id,
        name: c.name,
        kindLabel:
          c.protocol === 'full_api'
            ? 'Full Access API'
            : c.protocol === 'mcp'
              ? 'Custom MCP'
              : 'Custom REST API',
        hasApi: true,
        portalUrl: c.websiteUrl || c.endpointUrl,
      });
    }

    for (const p of platforms) {
      addOpt({
        id: p.id,
        name: p.name,
        kindLabel: 'Added Platform',
        hasApi: false,
        portalUrl: p.mySitesUrl || p.addSiteUrl,
      });
    }

    return list;
  }, [secrets, platforms]);

  // Direct Quick Order State
  const [quickPlatformId, setQuickPlatformId] = useState<string>('collaborator');
  const [quickDomain, setQuickDomain] = useState('');
  const [quickOrderType, setQuickOrderType] = useState<'guest_post' | 'link_insertion'>('guest_post');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickCurrency, setQuickCurrency] = useState('USD');

  // Inline Quick Add Custom API / MCP Platform
  const [showAddApiPlatform, setShowAddApiPlatform] = useState(false);
  const [newPlatName, setNewPlatName] = useState('');
  const [newPlatProtocol, setNewPlatProtocol] = useState<'full_api' | 'mcp' | 'rest_get'>('full_api');
  const [newPlatAuth, setNewPlatAuth] = useState<'bearer' | 'x_api_key'>('bearer');
  const [newPlatEndpoint, setNewPlatEndpoint] = useState('');
  const [newPlatOrderUrl, setNewPlatOrderUrl] = useState('');
  const [newPlatDetailsUrl, setNewPlatDetailsUrl] = useState('');
  const [newPlatWebsiteUrl, setNewPlatWebsiteUrl] = useState('');
  const [newPlatKey, setNewPlatKey] = useState('');
  const [savingNewPlat, setSavingNewPlat] = useState(false);
  const [newPlatNotice, setNewPlatNotice] = useState('');

  // Live Platform & Order Details Checker State
  const [detailsPlatformId, setDetailsPlatformId] = useState<string>('all');
  const [detailsDomainFilter, setDetailsDomainFilter] = useState('');
  const [detailsOrderIdFilter, setDetailsOrderIdFilter] = useState('');
  const [checkingDetails, setCheckingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [liveDetails, setLiveDetails] = useState<PlatformLiveDetailsResult[]>([]);

  const platformSummariesPayload = useMemo(
    () =>
      platforms.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        mode: p.mode,
        mySitesUrl: p.mySitesUrl,
        addSiteUrl: p.addSiteUrl,
        knownExistingDomainsCount: p.knownExistingDomainsCount,
      })),
    [platforms]
  );

  const platformBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number }>();
    for (const it of cartItems) {
      const prev = map.get(it.platformId) || { name: it.platformName, count: 0, total: 0 };
      prev.count += 1;
      prev.total += Number(it.price || 0);
      map.set(it.platformId, prev);
    }
    return Array.from(map.entries()).map(([id, info]) => ({ id, ...info }));
  }, [cartItems]);

  const cartTotal = useMemo(
    () => Math.round(cartItems.reduce((acc, it) => acc + Number(it.price || 0), 0) * 100) / 100,
    [cartItems]
  );

  const hasLinkInsertion = cartItems.some((i) => i.orderType === 'link_insertion');

  function handleQuickAddToCart(e: React.FormEvent) {
    e.preventDefault();
    const dom = normalizeDomain(quickDomain);
    if (!dom || !dom.includes('.')) {
      setErrorMsg('Enter a valid target publisher domain (e.g. techblog.com).');
      return;
    }
    const chosen = unifiedPlatforms.find((p) => p.id === quickPlatformId) || unifiedPlatforms[0];
    if (!chosen) return;

    const matchedSite = sites.find((s) => normalizeDomain(s.domain) === dom);
    const parsedPrice = Number(quickPrice);
    const fallbackPrice =
      quickOrderType === 'link_insertion'
        ? matchedSite?.linkInsertionPrice || 0
        : matchedSite?.guestPostPrice || 0;

    setErrorMsg('');
    onAddToOrderCart({
      id: `${chosen.id}_${dom}_${Date.now().toString(36)}`,
      domain: dom,
      platformId: chosen.id,
      platformName: chosen.name,
      orderType: quickOrderType,
      price: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : fallbackPrice,
      currency: quickCurrency || matchedSite?.currency || 'USD',
      dr: matchedSite?.dr || 0,
      da: matchedSite?.da || 0,
      traffic: matchedSite?.traffic || 0,
      listingUrl: chosen.portalUrl,
    });
    setQuickDomain('');
    setQuickPrice('');
  }

  async function handleSaveInlineCustomPlatform(e: React.FormEvent) {
    e.preventDefault();
    if (!newPlatName.trim() || !newPlatEndpoint.trim()) return;
    setSavingNewPlat(true);
    setNewPlatNotice('');
    try {
      const nextId = `custom_${Date.now().toString(36)}`;
      const newCfg: CustomLookupApiConfig = {
        id: nextId,
        name: newPlatName.trim().slice(0, 80),
        endpointUrl: newPlatEndpoint.trim().slice(0, 500),
        orderEndpointUrl: newPlatOrderUrl.trim().slice(0, 500),
        detailsEndpointUrl: newPlatDetailsUrl.trim().slice(0, 500),
        websiteUrl: newPlatWebsiteUrl.trim().slice(0, 500),
        apiKey: newPlatKey.trim().slice(0, 256),
        protocol: newPlatProtocol,
        authScheme: newPlatAuth,
        enabled: true,
      };
      const nextList = [...(secrets.customLookupApis || []), newCfg].slice(0, 40);
      await onSaveSecrets({
        growwerApiKey: secrets.growwerApiKey || '',
        linkioApiKey: secrets.linkioApiKey || '',
        linkioAccessMode: secrets.linkioAccessMode,
        collaboratorApiKey: secrets.collaboratorApiKey || '',
        linkwatcherApiKey: secrets.linkwatcherApiKey || '',
        customLookupApis: nextList,
        geminiApiKeys: secrets.geminiApiKeys || [],
      });
      setQuickPlatformId(nextId);
      setDetailsPlatformId(nextId);
      setNewPlatName('');
      setNewPlatEndpoint('');
      setNewPlatOrderUrl('');
      setNewPlatDetailsUrl('');
      setNewPlatWebsiteUrl('');
      setNewPlatKey('');
      setShowAddApiPlatform(false);
      setNewPlatNotice(`Saved "${newCfg.name}" — ready for direct ordering & live status checks!`);
    } finally {
      setSavingNewPlat(false);
    }
  }

  async function runLiveDetailsCheck(opts?: {
    platformId?: string;
    domain?: string;
    orderId?: string;
  }) {
    const targetPlatform = opts?.platformId ?? detailsPlatformId;
    const targetDomain = opts?.domain ?? detailsDomainFilter;
    const targetOrderId = opts?.orderId ?? detailsOrderIdFilter;

    if (opts?.platformId) setDetailsPlatformId(opts.platformId);
    if (opts?.domain !== undefined) setDetailsDomainFilter(opts.domain);
    if (opts?.orderId !== undefined) setDetailsOrderIdFilter(opts.orderId);

    setCheckingDetails(true);
    setDetailsError('');
    try {
      const resp = await fetch('/api/platforms/details', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platformId: targetPlatform,
          filterDomain: targetDomain.trim(),
          filterOrderId: targetOrderId.trim(),
          platforms: platformSummariesPayload,
          secrets: {
            collaboratorApiKey: secrets.collaboratorApiKey || '',
            linkioApiKey: secrets.linkioApiKey || '',
            linkioAccessMode: secrets.linkioAccessMode,
            growwerApiKey: secrets.growwerApiKey || '',
            linkwatcherApiKey: secrets.linkwatcherApiKey || '',
            customLookupApis: secrets.customLookupApis || [],
          },
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        details?: PlatformLiveDetailsResult[];
      };
      if (!resp.ok || !Array.isArray(data.details)) {
        throw new Error(data.error || 'Could not fetch live platform details');
      }
      setLiveDetails(data.details);
    } catch (err) {
      setDetailsError(err instanceof Error ? err.message : 'Platform details lookup failed');
    } finally {
      setCheckingDetails(false);
    }
  }

  function copyBriefToClipboard() {
    const lines = [
      `Target URL: ${brief.targetUrl}`,
      `Anchor Text: ${brief.anchorText}`,
      brief.articleTitle ? `Article Title: ${brief.articleTitle}` : '',
      brief.linkingFromUrl ? `Insert Into URL: ${brief.linkingFromUrl}` : '',
      brief.notes ? `Instructions: ${brief.notes}` : '',
      brief.articleHtml ? `\nArticle Content:\n${brief.articleHtml}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard.writeText(lines);
    setCopiedBrief(true);
    setTimeout(() => setCopiedBrief(false), 2000);
  }

  async function handleSubmitOrders(e: React.FormEvent) {
    e.preventDefault();
    if (cartItems.length === 0) return;
    if (!brief.targetUrl.trim() || !brief.anchorText.trim()) {
      setErrorMsg('Enter both your Target URL and Anchor Text before placing orders.');
      return;
    }

    setPlacing(true);
    setErrorMsg('');
    setLatestResults([]);
    try {
      const resp = await fetch('/api/platforms/place-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brief,
          items: cartItems,
          platforms: platformSummariesPayload,
          secrets: {
            collaboratorApiKey: secrets.collaboratorApiKey || '',
            linkioApiKey: secrets.linkioApiKey || '',
            linkioAccessMode: secrets.linkioAccessMode,
            growwerApiKey: secrets.growwerApiKey || '',
            linkwatcherApiKey: secrets.linkwatcherApiKey || '',
            customLookupApis: secrets.customLookupApis || [],
          },
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        results?: PlatformOrderItemResult[];
      };
      if (!resp.ok || !Array.isArray(data.results)) {
        throw new Error(data.error || 'Multi-platform order request failed');
      }
      setLatestResults(data.results);
      await onSaveOrderBatch({
        targetUrl: brief.targetUrl.trim(),
        anchorText: brief.anchorText.trim(),
        completeCheckout: brief.completeCheckout,
        results: data.results,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to place orders');
    } finally {
      setPlacing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Direct Quick Order Bar for ANY Platform Added */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Direct Order From Any Added Platform ({unifiedPlatforms.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pick any connected API/MCP or website platform you added, enter any domain, add it directly to your order cart, or connect a new platform API right here.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddApiPlatform((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddApiPlatform ? 'Close Platform Form' : 'Add New Platform (API / MCP)'}
          </button>
        </div>

        {newPlatNotice && (
          <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
            {newPlatNotice}
          </div>
        )}

        {showAddApiPlatform && (
          <form
            onSubmit={handleSaveInlineCustomPlatform}
            className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3"
          >
            <div className="text-xs font-semibold text-slate-900">
              Connect Any External Platform API / MCP for Direct Ordering &amp; Live Order Details
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newPlatName}
                onChange={(e) => setNewPlatName(e.target.value)}
                placeholder="Platform Name (e.g. WhitePress)"
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              />
              <select
                value={newPlatProtocol}
                onChange={(e) =>
                  setNewPlatProtocol(e.target.value as 'full_api' | 'mcp' | 'rest_get')
                }
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              >
                <option value="full_api">Full Access API</option>
                <option value="mcp">MCP JSON-RPC Server</option>
                <option value="rest_get">REST JSON API</option>
              </select>
              <select
                value={newPlatAuth}
                onChange={(e) => setNewPlatAuth(e.target.value as 'bearer' | 'x_api_key')}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              >
                <option value="bearer">Authorization: Bearer</option>
                <option value="x_api_key">Header: X-Api-Key</option>
              </select>
              <input
                type="password"
                value={newPlatKey}
                onChange={(e) => setNewPlatKey(e.target.value)}
                placeholder="API Key / Personal Token"
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="url"
                required
                value={newPlatEndpoint}
                onChange={(e) => setNewPlatEndpoint(e.target.value)}
                placeholder={
                  newPlatProtocol === 'mcp'
                    ? 'MCP Server URL * (e.g. https://mcp.example.com/mcp)'
                    : 'Catalog Search GET URL * (e.g. https://api.example.com/sites)'
                }
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
              />
              <input
                type="url"
                value={newPlatWebsiteUrl}
                onChange={(e) => setNewPlatWebsiteUrl(e.target.value)}
                placeholder="Platform Website / Portal URL (optional)"
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
              />
            </div>
            {(newPlatProtocol === 'rest_get' || newPlatProtocol === 'full_api') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="url"
                  value={newPlatOrderUrl}
                  onChange={(e) => setNewPlatOrderUrl(e.target.value)}
                  placeholder="Direct Order POST URL (optional, e.g. https://api.example.com/orders)"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                />
                <input
                  type="url"
                  value={newPlatDetailsUrl}
                  onChange={(e) => setNewPlatDetailsUrl(e.target.value)}
                  placeholder="Order / Deal Status GET URL (optional, e.g. https://api.example.com/orders)"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                />
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingNewPlat || !newPlatName.trim() || !newPlatEndpoint.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40"
              >
                {savingNewPlat ? 'Saving...' : 'Save Platform & Connect'}
              </button>
            </div>
          </form>
        )}

        <form onSubmit={handleQuickAddToCart} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <label className="sm:col-span-3 block text-xs font-medium text-slate-700">
            Platform
            <select
              value={quickPlatformId}
              onChange={(e) => setQuickPlatformId(e.target.value)}
              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
            >
              {unifiedPlatforms.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.kindLabel})
                </option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-4 block text-xs font-medium text-slate-700">
            Target Website Domain *
            <input
              type="text"
              list="inventory-domain-suggestions"
              value={quickDomain}
              onChange={(e) => setQuickDomain(e.target.value)}
              placeholder="e.g. techcrunch.com or yoursite.com"
              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
            />
            <datalist id="inventory-domain-suggestions">
              {sites.slice(0, 150).map((s) => (
                <option key={s.id} value={s.domain} />
              ))}
            </datalist>
          </label>
          <label className="sm:col-span-2 block text-xs font-medium text-slate-700">
            Order Type
            <select
              value={quickOrderType}
              onChange={(e) =>
                setQuickOrderType(e.target.value as 'guest_post' | 'link_insertion')
              }
              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
            >
              <option value="guest_post">Guest Post</option>
              <option value="link_insertion">Link Insertion</option>
            </select>
          </label>
          <div className="sm:col-span-1">
            <label className="block text-xs font-medium text-slate-700">
              Price
              <input
                type="number"
                min={0}
                step="0.01"
                value={quickPrice}
                onChange={(e) => setQuickPrice(e.target.value)}
                placeholder="Auto"
                className="mt-1 w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums"
              />
            </label>
          </div>
          <div className="sm:col-span-2 flex gap-2">
            <select
              value={quickCurrency}
              onChange={(e) => setQuickCurrency(e.target.value)}
              className="px-2 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              aria-label="Currency"
            >
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
            </select>
            <button
              type="submit"
              className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
            >
              + Add Order
            </button>
          </div>
        </form>
      </div>

      {/* Top Multi-Platform Order Cart + Brief Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Cart Items Across Platforms */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Multi-Platform Order Cart ({cartItems.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Mix sites from any added platform or Check From Platform search and place all orders with one brief.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onGoToCheckPlatforms}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
              >
                + Search Catalog
              </button>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={onClearCart}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  Clear Cart
                </button>
              )}
            </div>
          </div>

          {platformBreakdown.length > 0 && (
            <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-slate-600">
                <span className="font-medium text-slate-900 mr-2">Platforms in Cart:</span>
                {platformBreakdown.map((p) => `${p.name} (${p.count})`).join(' · ')}
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                Est. Total: {cartItems[0]?.currency || 'USD'} {cartTotal.toFixed(2)}
              </div>
            </div>
          )}

          {cartItems.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <ShoppingBag className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-900">
                Your Multi-Platform Order Cart is Empty
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Use <strong>Direct Order Above</strong> for any platform you added, or search live catalogs in <strong>Check From Platform</strong>.
              </p>
              <button
                type="button"
                onClick={onGoToCheckPlatforms}
                className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Search Sites Across Platforms
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-4">Domain</th>
                    <th className="py-2.5 px-3">Platform</th>
                    <th className="py-2.5 px-3">Order Type</th>
                    <th className="py-2.5 px-3 text-right">Est. Price</th>
                    <th className="py-2.5 px-4 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cartItems.map((it) => (
                    <tr key={it.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{it.domain}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {it.dr > 0 || it.da > 0
                            ? `DR ${it.dr} / DA ${it.da}${
                                it.traffic > 0 ? ` · ${it.traffic.toLocaleString()} visits` : ''
                              }`
                            : 'Direct Order Entry'}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800">{it.platformName}</td>
                      <td className="py-3 px-3">
                        <select
                          value={it.orderType}
                          onChange={(e) =>
                            onUpdateCartItemType(
                              it.id,
                              e.target.value as 'guest_post' | 'link_insertion'
                            )
                          }
                          className="px-2 py-1 bg-white border border-slate-200 rounded text-xs"
                        >
                          <option value="guest_post">Guest Post</option>
                          <option value="link_insertion">Link Insertion</option>
                        </select>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {it.price > 0 ? `${it.currency} ${it.price.toFixed(2)}` : 'Auto / Check'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onRemoveCartItem(it.id)}
                          className="text-slate-400 hover:text-red-600"
                          aria-label={`Remove ${it.domain}`}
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
        </div>

        {/* Right: Single Campaign Brief & Multi-Platform Submit */}
        <form
          onSubmit={handleSubmitOrders}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Shared Order Brief &amp; Checkout
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Submits across Collaborator, Growwer, Linkio MCP, custom REST/MCPs &amp; portal links.
              </p>
            </div>
            <button
              type="button"
              onClick={copyBriefToClipboard}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shrink-0"
            >
              {copiedBrief ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
              {copiedBrief ? 'Copied' : 'Copy Brief'}
            </button>
          </div>

          <label className="block text-xs font-medium text-slate-700">
            Target URL (Your Client / Money Page) *
            <input
              type="url"
              required
              value={brief.targetUrl}
              onChange={(e) => setBrief((b) => ({ ...b, targetUrl: e.target.value }))}
              placeholder="https://yourwebsite.com/best-guide"
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
            />
          </label>

          <label className="block text-xs font-medium text-slate-700">
            Anchor Text *
            <input
              type="text"
              required
              value={brief.anchorText}
              onChange={(e) => setBrief((b) => ({ ...b, anchorText: e.target.value }))}
              placeholder="best seo software"
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-700">
              Content Option
              <select
                value={brief.writingMode}
                onChange={(e) =>
                  setBrief((b) => ({
                    ...b,
                    writingMode: e.target.value as 'platform_writes' | 'supply_article',
                  }))
                }
                className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
              >
                <option value="platform_writes">Publisher / Platform Writes</option>
                <option value="supply_article">I Supply My Own Article</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Article Title (Optional)
              <input
                type="text"
                value={brief.articleTitle}
                onChange={(e) => setBrief((b) => ({ ...b, articleTitle: e.target.value }))}
                placeholder="Top 10 Tools for 2026"
                className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </label>
          </div>

          {brief.writingMode === 'supply_article' && (
            <label className="block text-xs font-medium text-slate-700">
              Article Content (HTML or Plain Text, min 100 chars for Collaborator upload)
              <textarea
                rows={4}
                value={brief.articleHtml}
                onChange={(e) => setBrief((b) => ({ ...b, articleHtml: e.target.value }))}
                placeholder="<p>Paste your article HTML or paragraphs here...</p>"
                className="mt-1 w-full p-2.5 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </label>
          )}

          {hasLinkInsertion && (
            <label className="block text-xs font-medium text-slate-700">
              Existing Article URL (For Link Insertion items)
              <input
                type="url"
                value={brief.linkingFromUrl}
                onChange={(e) => setBrief((b) => ({ ...b, linkingFromUrl: e.target.value }))}
                placeholder="https://publisher.com/existing-post-url"
                className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </label>
          )}

          <label className="block text-xs font-medium text-slate-700">
            Task Brief / Publisher Notes
            <textarea
              rows={2}
              value={brief.notes}
              onChange={(e) => setBrief((b) => ({ ...b, notes: e.target.value }))}
              placeholder="Natural dofollow placement, avoid sponsored tag if possible..."
              className="mt-1 w-full p-2.5 border border-slate-200 rounded-lg text-xs"
            />
          </label>

          <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={brief.completeCheckout}
              onChange={(e) =>
                setBrief((b) => ({ ...b, completeCheckout: e.target.checked }))
              }
              className="mt-0.5 rounded border-slate-300 text-slate-900"
            />
            <div>
              <div className="font-semibold text-slate-900">
                Confirm &amp; Pay Immediately via Platform Wallet
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Unchecked (Safer): Adds &amp; configures items inside each platform&apos;s Cart / Estimate first. Checked: Executes final payment &amp; creates live deals immediately.
              </div>
            </div>
          </label>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={placing || cartItems.length === 0}
            className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40"
          >
            {placing
              ? 'Sending Orders Across Platforms...'
              : brief.completeCheckout
                ? `Place & Pay Orders (${cartItems.length})`
                : `Send to Platform Carts / Estimate (${cartItems.length})`}
          </button>
        </form>
      </div>

      {/* Live Execution Results */}
      {latestResults.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Latest Multi-Platform Order Execution Report
            </h3>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  `orders-report-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Domain', 'Platform', 'Type', 'Price', 'Currency', 'Status', 'Order ID', 'Message'],
                  latestResults.map((r) => [
                    r.domain,
                    r.platformName,
                    r.orderType,
                    r.price,
                    r.currency,
                    r.status,
                    r.externalOrderId || '',
                    r.message,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Domain</th>
                  <th className="py-2.5 px-3">Platform</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Order / Cart ID</th>
                  <th className="py-2.5 px-3">Platform Response</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {latestResults.map((res) => {
                  const st = statusLabel(res.status);
                  return (
                    <tr key={res.cartItemId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                        {res.domain}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800">{res.platformName}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 ${st.className}`}>
                          {res.status === 'submitted' || res.status === 'in_cart' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : res.status === 'failed' ? (
                            <XCircle className="w-3.5 h-3.5" />
                          ) : null}
                          {st.text}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700">
                        {res.externalOrderId || '—'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 max-w-[340px]">{res.message}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() =>
                            runLiveDetailsCheck({
                              platformId: res.platformId,
                              domain: res.domain,
                              orderId: res.externalOrderId || '',
                            })
                          }
                          className="font-medium text-slate-700 hover:text-slate-900 hover:underline"
                        >
                          Check Details
                        </button>
                        {res.checkoutUrl && (
                          <a
                            href={res.checkoutUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                          >
                            Open Platform <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Live Platform & Order Details Checker */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Live Platform &amp; Order Details Checker
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Fetch live orders/deals, published article URLs, account balance, active cart, and MCP tools directly from any connected or added platform.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <label className="sm:col-span-4 block text-xs font-medium text-slate-700">
            Platform
            <select
              value={detailsPlatformId}
              onChange={(e) => setDetailsPlatformId(e.target.value)}
              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
            >
              <option value="all">All Connected &amp; Added Platforms ({unifiedPlatforms.length})</option>
              {unifiedPlatforms.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.kindLabel})
                </option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-3 block text-xs font-medium text-slate-700">
            Filter by Domain (Optional)
            <input
              type="text"
              value={detailsDomainFilter}
              onChange={(e) => setDetailsDomainFilter(e.target.value)}
              placeholder="e.g. techblog.com"
              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
            />
          </label>
          <label className="sm:col-span-3 block text-xs font-medium text-slate-700">
            Filter by Order / Deal ID (Optional)
            <input
              type="text"
              value={detailsOrderIdFilter}
              onChange={(e) => setDetailsOrderIdFilter(e.target.value)}
              placeholder="e.g. 12345"
              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
            />
          </label>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={checkingDetails}
              onClick={() => runLiveDetailsCheck()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingDetails ? 'animate-spin' : ''}`} />
              {checkingDetails ? 'Checking...' : 'Check Live Details'}
            </button>
          </div>
        </div>

        {detailsError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {detailsError}
          </div>
        )}

        {liveDetails.length > 0 && (
          <div className="space-y-4">
            {liveDetails.map((det) => (
              <div
                key={det.platformId}
                className="border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-xs">
                      {det.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      )}
                      <span className="font-semibold text-slate-900">{det.platformName}</span>
                      <span className="text-slate-500 uppercase text-[11px]">{det.sourceType}</span>
                    </div>
                    <div className="text-xs text-slate-600">{det.summary}</div>
                    {det.accountInfo && (
                      <div className="text-[11px] text-slate-500 font-mono truncate max-w-2xl">
                        {det.accountInfo}
                      </div>
                    )}
                    {det.availableTools && det.availableTools.length > 0 && (
                      <div className="text-[11px] text-slate-500">
                        Tools: <span className="font-mono">{det.availableTools.join(', ')}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    {det.balanceText && (
                      <span className="font-mono tabular-nums font-semibold text-emerald-800">
                        Balance: {det.balanceText}
                      </span>
                    )}
                    {det.portalUrl && (
                      <a
                        href={det.portalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-blue-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        Open Portal <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                {det.orders.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 bg-white">
                          <th className="py-2 px-4">Order / Deal ID</th>
                          <th className="py-2 px-3">Publisher Domain</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Price</th>
                          <th className="py-2 px-3">Anchor / Target</th>
                          <th className="py-2 px-4 text-right">Published Article</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {det.orders.map((ord) => (
                          <tr key={`${det.platformId}_${ord.id}_${ord.domain}`} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono text-slate-800">{ord.id}</td>
                            <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                              {ord.domain}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-slate-700">{ord.status}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                              {ord.price != null ? `${ord.currency || 'USD'} ${ord.price.toFixed(2)}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 max-w-[240px] truncate">
                              {ord.anchorText || ord.targetUrl || '—'}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              {ord.publishedUrl ? (
                                <a
                                  href={ord.publishedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"
                                >
                                  Live Post <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span className="text-slate-400">Pending</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Persisted Order History from Firestore */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Saved Multi-Platform Order Batches ({orderBatches.length})
          </h3>
        </div>
        {orderBatches.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Placed order batches will appear here for tracking across all platforms.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {orderBatches.map((batch) => (
              <div key={batch.id} className="p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5 min-w-[240px]">
                    <div className="font-mono font-semibold text-slate-900">{batch.targetUrl}</div>
                    <div className="text-slate-500">
                      Anchor: <strong className="text-slate-700">{batch.anchorText}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <span className="text-slate-700">
                      {batch.submittedCount}/{batch.totalItems} confirmed
                    </span>
                    <span className="font-semibold text-slate-900">
                      {batch.currency} {Number(batch.totalEstimatedSpend || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-600">
                  {batch.results.map((r, idx) => (
                    <span key={`${batch.id}_${idx}`} className="inline-flex items-center gap-1.5">
                      <span className="font-mono font-medium text-slate-900">{r.domain}</span>
                      <span>({r.platformName}{r.externalOrderId ? ` · #${r.externalOrderId}` : ''})</span>
                      <button
                        type="button"
                        onClick={() =>
                          runLiveDetailsCheck({
                            platformId: r.platformId,
                            domain: r.domain,
                            orderId: r.externalOrderId || '',
                          })
                        }
                        className="text-blue-700 hover:underline font-medium"
                      >
                        Check Status
                      </button>
                      {idx < batch.results.length - 1 && <span className="text-slate-300">|</span>}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
