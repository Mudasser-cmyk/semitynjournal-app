import { Download, Globe, ImagePlus, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import React, { useState } from 'react';
import {
  BUILTIN_PLATFORM_PRESETS,
  generateAdsyCsv,
  generateGrowwerCsv,
  generateLinkwatcherCsv,
} from '../data/platformPresets';
import type {
  AutomationStep,
  DuplicatePolicy,
  PlatformConfig,
  PlatformMode,
  PlatformSelectors,
  PublisherSite,
  UserIntegrationSecrets,
} from '../types';

interface PlatformsViewProps {
  platforms: PlatformConfig[];
  sites: PublisherSite[];
  secrets: UserIntegrationSecrets;
  onSavePlatform: (
    draft: Omit<
      PlatformConfig,
      'id' | 'ownerId' | 'knownExistingDomainsCount' | 'createdAt' | 'updatedAt'
    >,
    existingId?: string
  ) => Promise<void>;
  onDeletePlatform: (platformId: string) => Promise<void>;
  onRecordKnownDomains: (
    platformId: string,
    domains: string[],
    source: 'api_sync' | 'mcp_sync'
  ) => Promise<number>;
}

const EMPTY_SELECTORS: PlatformSelectors = {
  urlInput: '',
  gpPriceInput: '',
  liPriceInput: '',
  nicheInput: '',
  languageInput: '',
  notesInput: '',
  submitButton: '',
  existingDomainRow: '',
};

export function PlatformsView({
  platforms,
  sites,
  secrets,
  onSavePlatform,
  onDeletePlatform,
  onRecordKnownDomains,
}: PlatformsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [mode, setMode] = useState<PlatformMode>('extension');
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePolicy>('skip_existing');
  const [priceMarkupPercent, setPriceMarkupPercent] = useState(15);
  const [priceFlatMarkup, setPriceFlatMarkup] = useState(0);
  const [addSiteUrl, setAddSiteUrl] = useState('');
  const [mySitesUrl, setMySitesUrl] = useState('');
  const [browserProfile, setBrowserProfile] = useState('Chrome Profile 1');
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [delaySeconds, setDelaySeconds] = useState(4);
  const [selectors, setSelectors] = useState<PlatformSelectors>(EMPTY_SELECTORS);
  const [saving, setSaving] = useState(false);

  const [setupNotes, setSetupNotes] = useState('');
  const [automationSteps, setAutomationSteps] = useState<AutomationStep[]>([]);
  const [screenshots, setScreenshots] = useState<Array<{ name: string; mimeType: string; data: string }>>([]);
  const [aiSetupSummary, setAiSetupSummary] = useState('');
  const [htmlSnippet, setHtmlSnippet] = useState('');
  const [mappingAi, setMappingAi] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncingId, setSyncingId] = useState<string | null>(null);

  function openNewPlatform() {
    setEditingId(undefined);
    setName('');
    setSlug('');
    setMode('extension');
    setDuplicatePolicy('skip_existing');
    setPriceMarkupPercent(15);
    setPriceFlatMarkup(0);
    setAddSiteUrl('');
    setMySitesUrl('');
    setBrowserProfile('Chrome Profile 1');
    setAutoSaveEnabled(true);
    setDelaySeconds(4);
    setSelectors(EMPTY_SELECTORS);
    setSetupNotes('');
    setAutomationSteps([]);
    setScreenshots([]);
    setAiSetupSummary('');
    setHtmlSnippet('');
    setModalOpen(true);
  }

  function openEditPlatform(p: PlatformConfig) {
    setEditingId(p.id);
    setName(p.name);
    setSlug(p.slug);
    setMode(p.mode);
    setDuplicatePolicy(p.duplicatePolicy);
    setPriceMarkupPercent(p.priceMarkupPercent);
    setPriceFlatMarkup(p.priceFlatMarkup);
    setAddSiteUrl(p.addSiteUrl);
    setMySitesUrl(p.mySitesUrl);
    setBrowserProfile(p.browserProfile);
    setAutoSaveEnabled(p.autoSaveEnabled);
    setDelaySeconds(p.delaySeconds);
    setSelectors(p.selectors || EMPTY_SELECTORS);
    setSetupNotes(p.setupNotes || '');
    setAutomationSteps(Array.isArray(p.automationSteps) ? p.automationSteps : []);
    setScreenshots([]);
    setAiSetupSummary('');
    setHtmlSnippet('');
    setModalOpen(true);
  }

  async function compressScreenshotToBase64(
    file: File
  ): Promise<{ name: string; mimeType: string; data: string }> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read screenshot'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file'));
        img.onload = () => {
          const maxDim = 1280;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          resolve({
            name: file.name,
            mimeType: 'image/jpeg',
            data: dataUrl.replace(/^data:image\/jpeg;base64,/, ''),
          });
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleScreenshotUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []).slice(0, Math.max(0, 4 - screenshots.length));
    if (files.length === 0) return;
    try {
      const compressed = await Promise.all(files.map(compressScreenshotToBase64));
      setScreenshots((prev) => [...prev, ...compressed].slice(0, 4));
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Screenshot processing error');
    }
    e.target.value = '';
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSavePlatform(
        {
          slug: slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          name,
          mode,
          duplicatePolicy,
          priceMarkupPercent,
          priceFlatMarkup,
          addSiteUrl,
          mySitesUrl,
          browserProfile,
          autoSaveEnabled,
          delaySeconds,
          selectors,
          setupNotes,
          automationSteps,
        },
        editingId
      );
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickPolicyToggle(p: PlatformConfig) {
    const nextPolicy: DuplicatePolicy =
      p.duplicatePolicy === 'skip_existing' ? 'update_or_readd' : 'skip_existing';
    await onSavePlatform(
      {
        slug: p.slug,
        name: p.name,
        mode: p.mode,
        duplicatePolicy: nextPolicy,
        priceMarkupPercent: p.priceMarkupPercent,
        priceFlatMarkup: p.priceFlatMarkup,
        addSiteUrl: p.addSiteUrl,
        mySitesUrl: p.mySitesUrl,
        browserProfile: p.browserProfile,
        autoSaveEnabled: p.autoSaveEnabled,
        delaySeconds: p.delaySeconds,
        selectors: p.selectors,
        setupNotes: p.setupNotes || '',
        automationSteps: p.automationSteps || [],
      },
      p.id
    );
  }

  async function handleAiAutoSetupPlatform() {
    if (screenshots.length === 0 && setupNotes.trim().length < 4 && htmlSnippet.trim().length < 10) {
      return;
    }
    setMappingAi(true);
    setAiSetupSummary('');
    try {
      const resp = await fetch('/api/ai/setup-platform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platformName: name || 'Custom Platform',
          addSiteUrl,
          mySitesUrl,
          stepsText: setupNotes,
          htmlSnippet,
          screenshots: screenshots.map((s) => ({ mimeType: s.mimeType, data: s.data })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI platform setup failed');

      if (data.selectors) {
        setSelectors({
          urlInput: data.selectors.urlInput || '',
          gpPriceInput: data.selectors.gpPriceInput || '',
          liPriceInput: data.selectors.liPriceInput || '',
          nicheInput: data.selectors.nicheInput || '',
          languageInput: data.selectors.languageInput || '',
          notesInput: data.selectors.notesInput || '',
          submitButton: data.selectors.submitButton || '',
          existingDomainRow: data.selectors.existingDomainRow || '',
        });
      }
      if (Array.isArray(data.automationSteps)) {
        setAutomationSteps(data.automationSteps);
      }
      if (data.recommendedMode) {
        setMode(data.recommendedMode as PlatformMode);
      }
      if (typeof data.delaySeconds === 'number' && data.delaySeconds >= 1) {
        setDelaySeconds(data.delaySeconds);
      }
      setAiSetupSummary(
        data.setupSummary ||
          `Configured ${Array.isArray(data.automationSteps) ? data.automationSteps.length : 0} automation step(s).`
      );
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'AI setup error');
    } finally {
      setMappingAi(false);
    }
  }

  async function handleSyncExisting(p: PlatformConfig) {
    setSyncingId(p.id);
    setSyncMessage('');
    try {
      if (p.slug === 'linkio') {
        if (!secrets.linkioApiKey) {
          throw new Error('Add your Linkio Publisher API Key (pub_...) in Extension & Keys first.');
        }
        const resp = await fetch('/api/platforms/linkio/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey: secrets.linkioApiKey }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Linkio MCP sync failed');
        const count = await onRecordKnownDomains(p.id, data.existingDomains || [], 'mcp_sync');
        setSyncMessage(`Linkio MCP synced: ${count} existing sites recorded.`);
      } else if (p.slug === 'growwer') {
        if (!secrets.growwerApiKey) {
          throw new Error('Add your Growwer API Key (gw_sk_...) in Extension & Keys first.');
        }
        if (sites.length === 0) {
          throw new Error('Add at least one site to your inventory first.');
        }
        const resp = await fetch('/api/platforms/growwer/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            apiKey: secrets.growwerApiKey,
            sites: sites.slice(0, 1),
            duplicatePolicy: 'skip_existing',
            priceMarkupPercent: p.priceMarkupPercent,
            priceFlatMarkup: p.priceFlatMarkup,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Growwer API check failed');
        const count = await onRecordKnownDomains(p.id, data.existingDomains || [], 'api_sync');
        setSyncMessage(`Growwer API synced: ${count} existing sites detected.`);
      }
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingId(null);
    }
  }

  function downloadPlatformCsv(p: PlatformConfig) {
    const csv =
      p.slug === 'growwer'
        ? generateGrowwerCsv(sites, p)
        : p.slug === 'linkwatcher'
          ? generateLinkwatcherCsv(sites, p)
          : generateAdsyCsv(sites, p);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.slug}-bulk-upload.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function addMissingPreset(slugToAdd: string) {
    const preset = BUILTIN_PLATFORM_PRESETS.find((b) => b.slug === slugToAdd);
    if (!preset) return;
    await onSavePlatform(preset);
    setSyncMessage(`${preset.name} added to your platforms.`);
  }

  function modeLabel(m: PlatformMode): string {
    if (m === 'api') return 'Direct REST API';
    if (m === 'mcp_readonly_ext') return 'MCP Read-Only + Extension';
    if (m === 'csv_extension') return 'Bulk CSV + Extension';
    return 'Chrome Extension';
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-slate-600">
            Configure duplicate rules, price markups, and assigned browser profiles per marketplace—or add any new custom platform.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!platforms.some((p) => p.slug === 'linkwatcher') && (
            <button
              type="button"
              onClick={() => addMissingPreset('linkwatcher')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Linkwatcher
            </button>
          )}
          <button
            type="button"
            onClick={openNewPlatform}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Custom Platform
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="px-4 py-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 flex items-center justify-between">
          <span>{syncMessage}</span>
          <button
            type="button"
            onClick={() => setSyncMessage('')}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {platforms.map((p) => (
          <div
            key={p.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{p.name}</h3>
                  <div className="mt-1 text-xs text-slate-500">
                    {modeLabel(p.mode)} · {p.browserProfile}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeletePlatform(p.id)}
                  aria-label={`Remove ${p.name}`}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Duplicate Rule</span>
                  <button
                    type="button"
                    onClick={() => handleQuickPolicyToggle(p)}
                    className={`font-semibold hover:underline ${
                      p.duplicatePolicy === 'skip_existing' ? 'text-amber-700' : 'text-blue-700'
                    }`}
                  >
                    {p.duplicatePolicy === 'skip_existing'
                      ? 'Skip if Already Exists'
                      : 'Update Price / Re-Add'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Price Adjustment</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    +{p.priceMarkupPercent}% / +${p.priceFlatMarkup}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Known Existing Sites</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {p.knownExistingDomainsCount}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Auto-Save &amp; Delay</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {p.autoSaveEnabled ? 'Auto-Save ON' : 'Fill Only'} · {p.delaySeconds}s
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => openEditPlatform(p)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100"
              >
                Setup Steps &amp; AI
                {Array.isArray(p.automationSteps) && p.automationSteps.length > 0
                  ? ` (${p.automationSteps.length})`
                  : ''}
              </button>

              <div className="flex items-center gap-2">
                {(p.slug === 'linkio' || p.slug === 'growwer') && (
                  <button
                    type="button"
                    onClick={() => handleSyncExisting(p)}
                    disabled={syncingId === p.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingId === p.id ? 'animate-spin' : ''}`} />
                    Check Existing
                  </button>
                )}
                {(p.mode === 'csv_extension' || p.slug === 'growwer' || p.slug === 'linkwatcher') && (
                  <button
                    type="button"
                    onClick={() => downloadPlatformCsv(p)}
                    disabled={sites.length === 0}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Download className="w-3 h-3" />
                    CSV
                  </button>
                )}
                {p.addSiteUrl && (
                  <a
                    href={p.addSiteUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${p.name}`}
                    className="p-1.5 text-slate-400 hover:text-slate-700"
                  >
                    <Globe className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Platform Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                {editingId ? `Configure ${name}` : 'Add Custom Link-Building Platform'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block text-xs font-medium text-slate-700">
                  Platform Name
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. FatJoe, AuthorityBuilders, Custom Portal"
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Automation Mode
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as PlatformMode)}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="extension">Chrome Extension Auto-Fill</option>
                    <option value="csv_extension">Bulk CSV + Chrome Extension</option>
                    <option value="mcp_readonly_ext">MCP Check + Chrome Extension</option>
                    <option value="api">Direct REST API</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Duplicate Policy
                  <select
                    value={duplicatePolicy}
                    onChange={(e) => setDuplicatePolicy(e.target.value as DuplicatePolicy)}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="skip_existing">Skip if Already Exists (Status: Already Listed)</option>
                    <option value="update_or_readd">Update Price / Re-Add Anyway</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Assigned Browser / Profile
                  <input
                    type="text"
                    value={browserProfile}
                    onChange={(e) => setBrowserProfile(e.target.value)}
                    placeholder="Chrome Main, Brave Account B, AdsPower #2"
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Price Markup (%)
                  <input
                    type="number"
                    min={-90}
                    max={1000}
                    value={priceMarkupPercent}
                    onChange={(e) => setPriceMarkupPercent(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Flat Markup (+$)
                  <input
                    type="number"
                    min={-10000}
                    max={100000}
                    value={priceFlatMarkup}
                    onChange={(e) => setPriceFlatMarkup(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Add Site Page URL
                  <input
                    type="url"
                    value={addSiteUrl}
                    onChange={(e) => setAddSiteUrl(e.target.value)}
                    placeholder="https://platform.com/publisher/add-site"
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  My Sites List URL
                  <input
                    type="url"
                    value={mySitesUrl}
                    onChange={(e) => setMySitesUrl(e.target.value)}
                    placeholder="https://platform.com/publisher/sites"
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 py-2 border-y border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSaveEnabled}
                    onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                  />
                  Auto-click Save / Submit button in Extension
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  Delay between sites (sec)
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={delaySeconds}
                    onChange={(e) => setDelaySeconds(Number(e.target.value))}
                    className="w-16 px-2 py-1 border border-slate-200 rounded text-xs font-mono tabular-nums"
                  />
                </label>
              </div>

              {/* AI Screenshot + 1-by-1 Steps Auto-Setup */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      AI Auto-Setup (Screenshots + 1-by-1 Steps)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Upload 1–4 screenshots of the Add Site form or type the 1-by-1 steps—AI configures selectors and multi-step clicks automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAiAutoSetupPlatform}
                    disabled={
                      mappingAi ||
                      (screenshots.length === 0 &&
                        setupNotes.trim().length < 4 &&
                        htmlSnippet.trim().length < 10)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {mappingAi ? 'Analyzing Flow...' : 'Auto-Setup Platform with AI'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md cursor-pointer hover:bg-slate-100">
                    <ImagePlus className="w-3.5 h-3.5" />
                    Add Screenshots ({screenshots.length}/4)
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      disabled={screenshots.length >= 4}
                      onChange={handleScreenshotUpload}
                      className="hidden"
                    />
                  </label>
                  {screenshots.map((shot, idx) => (
                    <div
                      key={`${shot.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2 py-1 bg-white border border-slate-200 rounded text-[11px] text-slate-700"
                    >
                      <span className="truncate max-w-[110px]">{shot.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setScreenshots((prev) => prev.filter((_, sIdx) => sIdx !== idx))
                        }
                        className="text-slate-400 hover:text-red-600"
                        aria-label={`Remove ${shot.name}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>

                <label className="block text-xs font-medium text-slate-700">
                  1-by-1 Add Site Steps on This Platform
                  <textarea
                    rows={3}
                    value={setupNotes}
                    onChange={(e) => setSetupNotes(e.target.value)}
                    placeholder={'Example (Linkio / WhitePress / Linkwatcher):\n1. Enter Root URL\n2. Select Site Type (Blog or SaaS)\n3. Search & pick closest relevant Category / Niche\n4. Click Dofollow -> Yes (Price box appears) & enter GP/LI Price\n5. Click Next / Save'}
                    className="mt-1 w-full p-2 bg-white border border-slate-200 rounded text-xs"
                  />
                </label>

                <details className="text-xs">
                  <summary className="cursor-pointer text-slate-500 hover:text-slate-800">
                    Optional: Paste Form HTML Snippet (Advanced)
                  </summary>
                  <textarea
                    rows={2}
                    value={htmlSnippet}
                    onChange={(e) => setHtmlSnippet(e.target.value)}
                    placeholder="Optional outerHTML snippet..."
                    className="mt-1.5 w-full p-2 bg-white border border-slate-200 rounded text-xs font-mono"
                  />
                </details>

                {aiSetupSummary && (
                  <div className="p-2.5 bg-blue-50 border border-blue-200 rounded text-xs text-blue-900">
                    {aiSetupSummary}
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                    <span>Extension Sequence ({automationSteps.length} Steps)</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setAutomationSteps((prev) => [
                            ...prev,
                            {
                              id: `step_${prev.length + 1}_${Date.now()}`,
                              action: 'select_site_type',
                              labelOrSelector: 'Site Type',
                              valueHint: 'Blog',
                              waitMs: 300,
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-white border border-blue-200 rounded hover:bg-blue-50"
                      >
                        <Plus className="w-3 h-3" />
                        Add Step
                      </button>
                      {automationSteps.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setAutomationSteps([])}
                          className="text-[11px] font-medium text-red-600 hover:underline"
                        >
                          Clear Steps
                        </button>
                      )}
                    </div>
                  </div>
                  {automationSteps.length > 0 && (
                    <div className="max-h-48 overflow-y-auto bg-white border border-slate-200 rounded divide-y divide-slate-100">
                      {automationSteps.map((st, idx) => (
                        <div
                          key={st.id || idx}
                          className="px-2 py-1.5 flex flex-wrap items-center gap-1.5 text-[11px]"
                        >
                          <span className="font-mono font-semibold text-slate-500 w-5">
                            #{idx + 1}
                          </span>
                          <select
                            value={st.action}
                            onChange={(e) =>
                              setAutomationSteps((prev) =>
                                prev.map((item, sIdx) =>
                                  sIdx === idx
                                    ? { ...item, action: e.target.value as AutomationStep['action'] }
                                    : item
                                )
                              )
                            }
                            className="px-1.5 py-1 border border-slate-200 rounded bg-slate-50 font-mono text-[11px]"
                          >
                            <option value="fill_url">fill_url</option>
                            <option value="select_site_type">select_site_type (Blog/SaaS)</option>
                            <option value="select_niche">select_niche (Category)</option>
                            <option value="select_language">select_language</option>
                            <option value="select_country">select_country</option>
                            <option value="select_link_type">select_link_type</option>
                            <option value="click_toggle_or_radio">click_toggle_or_radio</option>
                            <option value="fill_gp_price">fill_gp_price</option>
                            <option value="fill_li_price">fill_li_price</option>
                            <option value="fill_notes">fill_notes</option>
                            <option value="click_button">click_button (Next/Save)</option>
                            <option value="wait">wait</option>
                          </select>
                          <input
                            type="text"
                            value={st.labelOrSelector}
                            onChange={(e) =>
                              setAutomationSteps((prev) =>
                                prev.map((item, sIdx) =>
                                  sIdx === idx ? { ...item, labelOrSelector: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Field label or CSS selector"
                            className="flex-1 min-w-[120px] px-2 py-1 border border-slate-200 rounded text-[11px]"
                          />
                          <input
                            type="text"
                            value={st.valueHint || ''}
                            onChange={(e) =>
                              setAutomationSteps((prev) =>
                                prev.map((item, sIdx) =>
                                  sIdx === idx ? { ...item, valueHint: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Hint (e.g. Yes, Blog, Next)"
                            className="w-28 px-2 py-1 border border-slate-200 rounded text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setAutomationSteps((prev) => prev.filter((_, sIdx) => sIdx !== idx))
                            }
                            className="text-slate-400 hover:text-red-600 shrink-0"
                            aria-label="Delete step"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {(
                  [
                    ['urlInput', 'Domain / URL Input Selector'],
                    ['gpPriceInput', 'Guest Post Price Selector'],
                    ['liPriceInput', 'Link Insertion Price Selector'],
                    ['nicheInput', 'Niche / Category Selector'],
                    ['languageInput', 'Language Selector'],
                    ['notesInput', 'Editorial Notes Selector'],
                    ['submitButton', 'Save / Submit Button Selector'],
                    ['existingDomainRow', 'Existing Sites Table Row Selector'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block font-medium text-slate-700">
                    {label}
                    <input
                      type="text"
                      value={selectors[key]}
                      onChange={(e) => setSelectors({ ...selectors, [key]: e.target.value })}
                      placeholder="Auto-detected if blank"
                      className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded font-mono text-xs"
                    />
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Platform'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
