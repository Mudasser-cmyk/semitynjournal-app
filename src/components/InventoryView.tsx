import { Download, Plus, Search, Sparkles, Trash2, Upload, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { generateMasterCsv, normalizeDomain } from '../data/platformPresets';
import type { PublisherSite } from '../types';

interface InventoryViewProps {
  sites: PublisherSite[];
  loading: boolean;
  onSaveSite: (
    draft: Omit<PublisherSite, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onBulkImport: (drafts: Array<Partial<PublisherSite>>) => Promise<number>;
  onDeleteSite: (siteId: string) => Promise<void>;
}

const EMPTY_SITE: Omit<PublisherSite, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
  domain: '',
  url: '',
  niche: 'Technology & SaaS',
  language: 'English',
  country: 'United States',
  guestPostPrice: 60,
  linkInsertionPrice: 40,
  currency: 'USD',
  da: 45,
  dr: 48,
  traffic: 12000,
  turnaroundDays: 3,
  linkType: 'Dofollow',
  editorialNotes: 'No casino, CBD, crypto, or adult links. Max 2 dofollow links.',
  samplePostUrl: '',
};

interface AiAdvice {
  recommendedGpPrice: number;
  recommendedLiPrice: number;
  suggestedMarketplaceMarkupPercent: number;
  suggestedCategories: string[];
  editorialGuidelines: string;
  rationale: string;
}

export function InventoryView({
  sites,
  loading,
  onSaveSite,
  onBulkImport,
  onDeleteSite,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [nicheFilter, setNicheFilter] = useState('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState(EMPTY_SITE);
  const [saving, setSaving] = useState(false);

  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [rawPaste, setRawPaste] = useState('');
  const [parsingAi, setParsingAi] = useState(false);
  const [parsedPreview, setParsedPreview] = useState<Array<Partial<PublisherSite>>>([]);
  const [aiError, setAiError] = useState('');

  const [optimizing, setOptimizing] = useState(false);
  const [aiAdvice, setAiAdvice] = useState<AiAdvice | null>(null);

  const niches = useMemo(() => {
    const set = new Set(sites.map((s) => s.niche).filter(Boolean));
    return ['all', ...Array.from(set).sort()];
  }, [sites]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((s) => {
      const matchesNiche = nicheFilter === 'all' || s.niche === nicheFilter;
      const matchesQuery =
        !q ||
        s.domain.toLowerCase().includes(q) ||
        s.niche.toLowerCase().includes(q) ||
        s.language.toLowerCase().includes(q);
      return matchesNiche && matchesQuery;
    });
  }, [sites, search, nicheFilter]);

  function openNewModal() {
    setEditingId(undefined);
    setForm(EMPTY_SITE);
    setAiAdvice(null);
    setEditorOpen(true);
  }

  function openEditModal(site: PublisherSite) {
    setEditingId(site.id);
    setForm({
      domain: site.domain,
      url: site.url,
      niche: site.niche,
      language: site.language,
      country: site.country,
      guestPostPrice: site.guestPostPrice,
      linkInsertionPrice: site.linkInsertionPrice,
      currency: site.currency,
      da: site.da,
      dr: site.dr,
      traffic: site.traffic,
      turnaroundDays: site.turnaroundDays,
      linkType: site.linkType,
      editorialNotes: site.editorialNotes,
      samplePostUrl: site.samplePostUrl,
    });
    setAiAdvice(null);
    setEditorOpen(true);
  }

  async function handleSubmitSite(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanDom = normalizeDomain(form.domain || form.url);
      await onSaveSite(
        {
          ...form,
          domain: cleanDom,
          url: form.url.trim() || `https://${cleanDom}`,
        },
        editingId
      );
      setEditorOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleAiParse() {
    setParsingAi(true);
    setAiError('');
    try {
      const resp = await fetch('/api/ai/parse-sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: rawPaste }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI parse failed');
      setParsedPreview(Array.isArray(data.sites) ? data.sites : []);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to parse sites');
    } finally {
      setParsingAi(false);
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawPaste(String(reader.result || ''));
    };
    reader.readAsText(file);
  }

  async function handleConfirmBulkImport() {
    if (parsedPreview.length === 0) return;
    setParsingAi(true);
    try {
      await onBulkImport(parsedPreview);
      setParsedPreview([]);
      setRawPaste('');
      setAiImportOpen(false);
    } finally {
      setParsingAi(false);
    }
  }

  async function handleOptimizeWithAi() {
    if (!form.domain && !form.url) return;
    setOptimizing(true);
    setAiError('');
    try {
      const resp = await fetch('/api/ai/optimize-site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: form.domain || form.url,
          niche: form.niche,
          da: form.da,
          dr: form.dr,
          traffic: form.traffic,
          currentGpPrice: form.guestPostPrice,
          currentLiPrice: form.linkInsertionPrice,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI pricing advisor failed');
      setAiAdvice(data as AiAdvice);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI optimization error');
    } finally {
      setOptimizing(false);
    }
  }

  function downloadMasterCsv() {
    const csv = generateMasterCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'semitynjournal-master-inventory.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[280px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search domain, niche, or language..."
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
          </div>
          <select
            value={nicheFilter}
            onChange={(e) => setNicheFilter(e.target.value)}
            aria-label="Filter by niche"
            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-700 focus:outline-none focus:border-blue-600"
          >
            {niches.map((n) => (
              <option key={n} value={n}>
                {n === 'all' ? 'All Niches' : n}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={downloadMasterCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setAiError('');
              setParsedPreview([]);
              setAiImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            AI Bulk Import
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Site
          </button>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-base font-semibold text-slate-900">
              {sites.length === 0 ? 'No publisher sites in inventory yet' : 'No matching sites'}
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
              Add sites once with your base Guest Post &amp; Link Insertion prices, or paste an entire spreadsheet using AI Bulk Import.
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setAiImportOpen(true)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                AI Bulk Import
              </button>
              <button
                type="button"
                onClick={openNewModal}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Add First Site
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Domain</th>
                  <th className="py-2.5 px-4">Niche &amp; Locale</th>
                  <th className="py-2.5 px-4 text-right">GP Price</th>
                  <th className="py-2.5 px-4 text-right">LI Price</th>
                  <th className="py-2.5 px-4 text-right">DA / DR</th>
                  <th className="py-2.5 px-4 text-right">Traffic</th>
                  <th className="py-2.5 px-4 text-right">TAT</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((site) => (
                  <tr key={site.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {site.domain}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[220px]">
                        {site.linkType} · {site.url}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">
                      <div>{site.niche}</div>
                      <div className="text-slate-500">
                        {site.language} · {site.country}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                      {site.currency} {site.guestPostPrice}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {site.currency} {site.linkInsertionPrice}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {site.da} / {site.dr}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {site.traffic.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                      {site.turnaroundDays}d
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditModal(site)}
                        className="text-xs font-medium text-blue-700 hover:underline mr-3"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSite(site.id)}
                        aria-label={`Delete ${site.domain}`}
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
      </div>

      {/* Add / Edit Site Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                {editingId ? 'Edit Publisher Site' : 'Add Publisher Site'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitSite} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block text-xs font-medium text-slate-700">
                  Domain
                  <input
                    required
                    type="text"
                    value={form.domain}
                    onChange={(e) => setForm({ ...form, domain: e.target.value })}
                    placeholder="techjournal.com"
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Full URL
                  <input
                    type="text"
                    value={form.url}
                    onChange={(e) => setForm({ ...form, url: e.target.value })}
                    placeholder="https://techjournal.com"
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Guest Post Price ({form.currency})
                  <input
                    required
                    type="number"
                    min={0}
                    value={form.guestPostPrice}
                    onChange={(e) => setForm({ ...form, guestPostPrice: Number(e.target.value) })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Link Insertion Price ({form.currency})
                  <input
                    required
                    type="number"
                    min={0}
                    value={form.linkInsertionPrice}
                    onChange={(e) =>
                      setForm({ ...form, linkInsertionPrice: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:border-blue-600"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Niche / Category
                  <input
                    type="text"
                    value={form.niche}
                    onChange={(e) => setForm({ ...form, niche: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-blue-600"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Language
                    <input
                      type="text"
                      value={form.language}
                      onChange={(e) => setForm({ ...form, language: e.target.value })}
                      className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-blue-600"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Currency
                    <select
                      value={form.currency}
                      onChange={(e) => setForm({ ...form, currency: e.target.value })}
                      className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:border-blue-600"
                    >
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    DA
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.da}
                      onChange={(e) => setForm({ ...form, da: Number(e.target.value) })}
                      className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    DR
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.dr}
                      onChange={(e) => setForm({ ...form, dr: Number(e.target.value) })}
                      className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    TAT (d)
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={form.turnaroundDays}
                      onChange={(e) => setForm({ ...form, turnaroundDays: Number(e.target.value) })}
                      className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Monthly Traffic
                    <input
                      type="number"
                      min={0}
                      value={form.traffic}
                      onChange={(e) => setForm({ ...form, traffic: Number(e.target.value) })}
                      className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Link Type
                    <select
                      value={form.linkType}
                      onChange={(e) => setForm({ ...form, linkType: e.target.value })}
                      className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                    >
                      <option value="Dofollow">Dofollow</option>
                      <option value="Nofollow">Nofollow</option>
                      <option value="Sponsored">Sponsored</option>
                    </select>
                  </label>
                </div>
              </div>

              <label className="block text-xs font-medium text-slate-700">
                Editorial Notes &amp; Guidelines
                <textarea
                  rows={2}
                  value={form.editorialNotes}
                  onChange={(e) => setForm({ ...form, editorialNotes: e.target.value })}
                  className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-blue-600"
                />
              </label>

              {/* AI Pricing & Guidelines Optimizer */}
              <div className="pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    Need benchmark marketplace pricing or clean editorial rules?
                  </span>
                  <button
                    type="button"
                    onClick={handleOptimizeWithAi}
                    disabled={optimizing || (!form.domain && !form.url)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {optimizing ? 'Analyzing...' : 'AI Price & Pitch Advisor'}
                  </button>
                </div>
                {aiError && <p className="mt-2 text-xs text-red-600">{aiError}</p>}
                {aiAdvice && (
                  <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        Recommended: GP ${aiAdvice.recommendedGpPrice} · LI $
                        {aiAdvice.recommendedLiPrice} · Markup +{aiAdvice.suggestedMarketplaceMarkupPercent}%
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            guestPostPrice: aiAdvice.recommendedGpPrice,
                            linkInsertionPrice: aiAdvice.recommendedLiPrice,
                            editorialNotes: aiAdvice.editorialGuidelines,
                          })
                        }
                        className="text-blue-700 font-semibold hover:underline"
                      >
                        Apply Recommendation
                      </button>
                    </div>
                    <p className="text-slate-600">{aiAdvice.rationale}</p>
                    <p className="text-slate-500">
                      Suggested Categories: {aiAdvice.suggestedCategories.join(' · ')}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Site'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Bulk Import Modal */}
      {aiImportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  AI Bulk Inventory Importer
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload a CSV or paste any raw site list (Sheets, Excel, WhatsApp text) with prices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiImportOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-100">
                  <Upload className="w-3.5 h-3.5" />
                  Load .CSV / .TXT File
                  <input
                    type="file"
                    accept=".csv,.txt,.tsv"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleAiParse}
                  disabled={parsingAi || rawPaste.trim().length < 4}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {parsingAi ? 'Extracting...' : 'Parse with AI'}
                </button>
              </div>

              <textarea
                rows={6}
                value={rawPaste}
                onChange={(e) => setRawPaste(e.target.value)}
                placeholder={'Example:\ntechcrunchclone.io - GP $80, LI $50, DA 55, Tech\nhealthdaily.net | $65 guest post | DR 42 | English'}
                className="w-full p-3 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
              />

              {aiError && <p className="text-xs text-red-600">{aiError}</p>}

              {parsedPreview.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">
                      Extracted {parsedPreview.length} Sites — Review Before Import
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmBulkImport}
                      disabled={parsingAi}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
                    >
                      Import All {parsedPreview.length} Sites
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 px-3">Domain</th>
                          <th className="py-2 px-3">Niche</th>
                          <th className="py-2 px-3 text-right">GP</th>
                          <th className="py-2 px-3 text-right">LI</th>
                          <th className="py-2 px-3 text-right">DA / DR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedPreview.map((item, idx) => (
                          <tr key={`${item.domain}-${idx}`}>
                            <td className="py-1.5 px-3 font-mono font-medium">{item.domain}</td>
                            <td className="py-1.5 px-3 text-slate-600">{item.niche}</td>
                            <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                              {item.currency} {item.guestPostPrice}
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                              {item.currency} {item.linkInsertionPrice}
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                              {item.da} / {item.dr}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
