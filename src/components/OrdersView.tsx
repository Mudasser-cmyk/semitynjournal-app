import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  MarketplaceOrderBatch,
  OrderBrief,
  OrderCartItem,
  PlatformOrderItemResult,
  UserIntegrationSecrets,
} from '../types';

interface OrdersViewProps {
  cartItems: OrderCartItem[];
  secrets: UserIntegrationSecrets;
  orderBatches: MarketplaceOrderBatch[];
  onRemoveCartItem: (id: string) => void;
  onUpdateCartItemType: (id: string, orderType: 'guest_post' | 'link_insertion') => void;
  onClearCart: () => void;
  onSaveOrderBatch: (params: {
    targetUrl: string;
    anchorText: string;
    completeCheckout: boolean;
    results: PlatformOrderItemResult[];
  }) => Promise<MarketplaceOrderBatch>;
  onGoToCheckPlatforms: () => void;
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
  orderBatches,
  onRemoveCartItem,
  onUpdateCartItemType,
  onClearCart,
  onSaveOrderBatch,
  onGoToCheckPlatforms,
}: OrdersViewProps) {
  const [brief, setBrief] = useState<OrderBrief>(INITIAL_BRIEF);
  const [placing, setPlacing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [latestResults, setLatestResults] = useState<PlatformOrderItemResult[]>([]);
  const [copiedBrief, setCopiedBrief] = useState(false);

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
          secrets: {
            collaboratorApiKey: secrets.collaboratorApiKey || '',
            linkioApiKey: secrets.linkioApiKey || '',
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
                Pick sites from Check From Platform across Collaborator.pro, Growwer, Linkio MCP, or custom platforms and order them together in one batch.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onGoToCheckPlatforms}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
              >
                + Find More Sites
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
                {platformBreakdown
                  .map((p) => `${p.name} (${p.count})`)
                  .join(' · ')}
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                Est. Total: {cartItems[0]?.currency || 'USD'} {cartTotal.toFixed(2)}
              </div>
            </div>
          )}

          {cartItems.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <ShoppingBag className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-900">Your Multi-Platform Order Cart is Empty</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Open <strong>Check From Platform</strong>, search any domain or filter by category/traffic/DR, and click <strong>+ Order</strong> on the platform price you want to buy.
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
                          DR {it.dr} / DA {it.da}
                          {it.traffic > 0 ? ` · ${it.traffic.toLocaleString()} visits` : ''}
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
                        {it.price > 0 ? `${it.currency} ${it.price.toFixed(2)}` : 'Estimate'}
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
                One brief submits orders simultaneously across Collaborator.pro, Growwer, Linkio MCP &amp; custom MCP servers.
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
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Latest Multi-Platform Order Execution Report
            </h3>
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
                  <th className="py-2.5 px-4 text-right">Action</th>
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
                      <td className="py-3 px-3 text-slate-600 max-w-[360px]">{res.message}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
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
              <div key={batch.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="space-y-0.5 min-w-[240px]">
                  <div className="font-mono font-semibold text-slate-900">{batch.targetUrl}</div>
                  <div className="text-slate-500">
                    Anchor: <strong className="text-slate-700">{batch.anchorText}</strong> ·{' '}
                    {batch.results.map((r) => `${r.domain} (${r.platformName})`).join(', ')}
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
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
