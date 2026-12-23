import {
  BadgeDollarSign,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  BUILTIN_PLATFORM_PRESETS,
  generateAdsyCsv,
  generateGrowwerCsv,
  generateLinkwatcherCsv,
  normalizeDomain,
} from '../data/platformPresets';
import {
  exportGuestPostNowFromSites,
  isGuestPostNowPlatform,
} from '../utils/guestPostNowExport';
import { hasCustomAssignedRule, resolvePlatformTaxPercent } from '../utils/pricingRules';
import { AssignRuleModal } from './AssignRuleModal';
import type {
  AutomationStep,
  CustomLookupApiConfig,
  DuplicatePolicy,
  GeminiApiKeyConfig,
  GlobalPricingRule,
  PlatformConfig,
  PlatformCustomPricingRule,
  PlatformKnownSite,
  PlatformMode,
  PlatformSelectors,
  PublisherSite,
  UserIntegrationSecrets,
} from '../types';

type PlatformApiAccessChoice = 'none' | 'full_api' | 'mcp';

interface PlatformsViewProps {
  platforms: PlatformConfig[];
  sites: PublisherSite[];
  knownSites: PlatformKnownSite[];
  secrets: UserIntegrationSecrets;
  globalPricingRule?: GlobalPricingRule;
  eurRate?: number;
  syncToken?: string;
  recordedNotice?: string;
  onClearRecordedNotice?: () => void;
  onPullRecordedSteps?: () => Promise<number>;
  onSavePlatform: (
    draft: Omit<
      PlatformConfig,
      'id' | 'ownerId' | 'knownExistingDomainsCount' | 'createdAt' | 'updatedAt'
    >,
    existingId?: string
  ) => Promise<string>;
  onSavePricingAssignment?: (
    platformId: string,
    assignment: {
      taxPercent?: number;
      customPricingRule?: PlatformCustomPricingRule;
    }
  ) => Promise<void>;
  onDeletePlatform: (platformId: string) => Promise<void>;
  onRecordKnownDomains: (
    platformId: string,
    domains: string[],
    source: 'api_sync' | 'mcp_sync',
    priceByDomain?: Record<string, number>
  ) => Promise<number>;
  onDeleteKnownSite: (platformId: string, recordId: string) => Promise<number>;
  onDeleteKnownSitesBatch?: (
    platformId: string,
    recordIds: string[]
  ) => Promise<{ deletedCount: number; remainingCount: number }>;
  onDeduplicateKnownSites: (
    platformId: string
  ) => Promise<{ removedCount: number; remainingCount: number }>;
  onSaveSecrets: (next: {
    growwerApiKey: string;
    linkioApiKey: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    linkavistaApiKey?: string;
    semjuicePublicKey?: string;
    semjuiceSecretKey?: string;
    semjuiceApiBaseUrl?: string;
    customLookupApis?: CustomLookupApiConfig[];
    geminiApiKeys?: GeminiApiKeyConfig[];
  }) => Promise<void>;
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

function resolveBuiltinKey(slugValue: string, nameValue: string): string {
  const s = `${slugValue} ${nameValue}`.toLowerCase();
  if (s.includes('linkio')) return 'linkio';
  if (s.includes('growwer')) return 'growwer';
  if (s.includes('collaborator')) return 'collaborator';
  if (s.includes('linkavista')) return 'linkavista';
  if (s.includes('semjuice')) return 'semjuice';
  if (s.includes('linkwatcher')) return 'linkwatcher';
  return '';
}

function defaultEndpointFor(builtin: string, accessChoice: PlatformApiAccessChoice): string {
  if (builtin === 'linkio') {
    return accessChoice === 'mcp' ? 'https://mcp.linkio.com/mcp' : 'https://www.linkio.com/api';
  }
  if (builtin === 'growwer') return 'https://tool.growwer.com/api/v1';
  if (builtin === 'collaborator') return 'https://collaborator.pro/api/v2/public';
  if (builtin === 'linkavista') return 'https://linkavista.com/api/v1/publisher';
  if (builtin === 'semjuice') return '';
  if (builtin === 'linkwatcher') {
    return accessChoice === 'mcp'
      ? 'https://app.linkwatcher.io/mcp'
      : 'https://app.linkwatcher.io/api/v1/catalog';
  }
  return '';
}

export function PlatformsView({
  platforms,
  sites,
  knownSites,
  secrets,
  globalPricingRule,
  eurRate = 0.92,
  syncToken,
  recordedNotice,
  onClearRecordedNotice,
  onPullRecordedSteps,
  onSavePlatform,
  onSavePricingAssignment,
  onDeletePlatform,
  onRecordKnownDomains,
  onDeleteKnownSite,
  onDeleteKnownSitesBatch,
  onDeduplicateKnownSites,
  onSaveSecrets,
}: PlatformsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTargetPlatformId, setAssignTargetPlatformId] = useState<string | undefined>(undefined);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [mode, setMode] = useState<PlatformMode>('extension');
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePolicy>('skip_existing');
  const [priceMarkupPercent, setPriceMarkupPercent] = useState(0);
  const [priceFlatMarkup, setPriceFlatMarkup] = useState(0);
  const [taxPercentInput, setTaxPercentInput] = useState<string>('');
  const [addSiteUrl, setAddSiteUrl] = useState('');
  const [mySitesUrl, setMySitesUrl] = useState('');
  const [browserProfile, setBrowserProfile] = useState('Chrome Profile 1');
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [delaySeconds, setDelaySeconds] = useState(4);
  const [selectors, setSelectors] = useState<PlatformSelectors>(EMPTY_SELECTORS);
  const [saving, setSaving] = useState(false);

  // Per-Platform Full Access API vs MCP Config inside Platforms & Rules
  const [apiAccessChoice, setApiAccessChoice] = useState<PlatformApiAccessChoice>('none');
  const [platformApiKey, setPlatformApiKey] = useState('');
  const [platformApiSecret, setPlatformApiSecret] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiEndpointUrl, setApiEndpointUrl] = useState('');
  const [apiOrderUrl, setApiOrderUrl] = useState('');
  const [apiDetailsUrl, setApiDetailsUrl] = useState('');
  const [apiAuthScheme, setApiAuthScheme] = useState<'bearer' | 'x_api_key'>('bearer');
  const [customApiId, setCustomApiId] = useState<string | undefined>(undefined);
  const [testingApi, setTestingApi] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{
    ok: boolean;
    message: string;
    domains?: string[];
    priceByDomain?: Record<string, number>;
  } | null>(null);

  interface StepGuideDraft {
    id: string;
    instruction: string;
    screenshot: { name: string; mimeType: string; data: string } | null;
  }

  const makeInitialStepGuides = (): StepGuideDraft[] => [
    { id: 'sg_1', instruction: '', screenshot: null },
    { id: 'sg_2', instruction: '', screenshot: null },
  ];

  const [setupNotes, setSetupNotes] = useState('');
  const [stepGuides, setStepGuides] = useState<StepGuideDraft[]>(makeInitialStepGuides);
  const [automationSteps, setAutomationSteps] = useState<AutomationStep[]>([]);
  const [aiSetupSummary, setAiSetupSummary] = useState('');
  const [htmlSnippet, setHtmlSnippet] = useState('');
  const [mappingAi, setMappingAi] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [pullingRecorded, setPullingRecorded] = useState(false);

  // Known / Previously Added Sites & Duplicate Cleaner Modal
  const [inspectPlatformId, setInspectPlatformId] = useState<string | null>(null);
  const [inspectTab, setInspectTab] = useState<'listed' | 'compare'>('listed');
  const [inspectSearch, setInspectSearch] = useState('');
  const [compareFilter, setCompareFilter] = useState<'all' | 'added' | 'missing'>('all');
  const [cleaningKnown, setCleaningKnown] = useState(false);
  const [deletingKnownId, setDeletingKnownId] = useState<string | null>(null);
  const [selectedKnownIds, setSelectedKnownIds] = useState<Set<string>>(new Set());
  const [bulkDeletingKnown, setBulkDeletingKnown] = useState(false);
  const [confirmResetAllKnown, setConfirmResetAllKnown] = useState(false);

  const findMatchingCustomApi = (p: { id?: string; slug?: string; name?: string }) => {
    const cleanName = (p.name || '').trim().toLowerCase();
    return (secrets.customLookupApis || []).find(
      (c) =>
        (p.id && (c.platformId === p.id || c.id === p.id)) ||
        (cleanName && c.name.trim().toLowerCase() === cleanName)
    );
  };

  function getPlatformApiBadge(p: PlatformConfig): {
    label: string;
    configured: boolean;
    mode: PlatformApiAccessChoice;
  } {
    const builtin = resolveBuiltinKey(p.slug, p.name);
    if (builtin === 'linkio') {
      const hasKey = Boolean(secrets.linkioApiKey?.trim());
      if (!hasKey) return { label: 'No API Key (Extension Only)', configured: false, mode: 'none' };
      const isFull =
        secrets.linkioAccessMode === 'full_api' ||
        (secrets.linkioAccessMode !== 'mcp' && secrets.linkioApiKey.trim().startsWith('acc_'));
      return {
        label: isFull ? 'Full Access API + MCP' : 'MCP Read-Only',
        configured: true,
        mode: isFull ? 'full_api' : 'mcp',
      };
    }
    if (builtin === 'growwer') {
      return secrets.growwerApiKey?.trim()
        ? { label: 'Full Access API Connected', configured: true, mode: 'full_api' }
        : { label: 'No API Key', configured: false, mode: 'none' };
    }
    if (builtin === 'collaborator') {
      return secrets.collaboratorApiKey?.trim()
        ? { label: 'Full Access API v2', configured: true, mode: 'full_api' }
        : { label: 'No API Key', configured: false, mode: 'none' };
    }
    if (builtin === 'linkavista') {
      return secrets.linkavistaApiKey?.trim()
        ? { label: 'Publisher API v1 Connected', configured: true, mode: 'full_api' }
        : { label: 'No API Key (Paste X-API-Key)', configured: false, mode: 'none' };
    }
    if (builtin === 'semjuice') {
      const hasKeys = Boolean(
        secrets.semjuicePublicKey?.trim() && secrets.semjuiceSecretKey?.trim()
      );
      if (hasKeys && secrets.semjuiceApiBaseUrl?.trim()) {
        return { label: 'Publisher API Ready', configured: true, mode: 'full_api' };
      }
      if (hasKeys) {
        return { label: 'Keys Saved (Add Endpoint URL)', configured: true, mode: 'full_api' };
      }
      return { label: 'No API Keys Saved', configured: false, mode: 'none' };
    }
    if (builtin === 'linkwatcher') {
      return secrets.linkwatcherApiKey?.trim()
        ? { label: 'API / MCP Connected', configured: true, mode: 'full_api' }
        : { label: 'No API Key', configured: false, mode: 'none' };
    }
    const custom = findMatchingCustomApi(p);
    if (custom && custom.enabled && (custom.endpointUrl.trim() || custom.apiKey.trim())) {
      return {
        label: custom.protocol === 'mcp' ? 'MCP Access' : 'Full Access API',
        configured: true,
        mode: custom.protocol === 'mcp' ? 'mcp' : 'full_api',
      };
    }
    return { label: 'Extension Only', configured: false, mode: 'none' };
  }

  const knownSitesByPlatform = useMemo(() => {
    const map = new Map<string, PlatformKnownSite[]>();
    for (const ks of knownSites) {
      const list = map.get(ks.platformId) || [];
      list.push(ks);
      map.set(ks.platformId, list);
    }
    return map;
  }, [knownSites]);

  async function handleManualPullRecorded() {
    if (!onPullRecordedSteps || pullingRecorded) return;
    setPullingRecorded(true);
    try {
      const count = await onPullRecordedSteps();
      if (count === 0) {
        setSyncMessage(
          'No new recorded extension steps waiting right now. Use "Record Steps (Add 1 Site)" in the extension first.'
        );
      }
    } finally {
      setPullingRecorded(false);
    }
  }

  function openNewPlatform() {
    setEditingId(undefined);
    setName('');
    setSlug('');
    setMode('extension');
    setDuplicatePolicy('skip_existing');
    setPriceMarkupPercent(0);
    setPriceFlatMarkup(0);
    setTaxPercentInput('');
    setAddSiteUrl('');
    setMySitesUrl('');
    setBrowserProfile('Chrome Profile 1');
    setAutoSaveEnabled(true);
    setDelaySeconds(4);
    setSelectors(EMPTY_SELECTORS);
    setSetupNotes('');
    setStepGuides(makeInitialStepGuides());
    setAutomationSteps([]);
    setAiSetupSummary('');
    setHtmlSnippet('');
    setApiAccessChoice('none');
    setPlatformApiKey('');
    setPlatformApiSecret('');
    setShowApiKey(false);
    setApiEndpointUrl('');
    setApiOrderUrl('');
    setApiDetailsUrl('');
    setApiAuthScheme('bearer');
    setCustomApiId(undefined);
    setApiTestResult(null);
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
    setTaxPercentInput(typeof p.taxPercent === 'number' ? String(p.taxPercent) : '');
    setAddSiteUrl(p.addSiteUrl);
    setMySitesUrl(p.mySitesUrl);
    setBrowserProfile(p.browserProfile);
    setAutoSaveEnabled(p.autoSaveEnabled);
    setDelaySeconds(p.delaySeconds);
    setSelectors(p.selectors || EMPTY_SELECTORS);
    const savedNotes = p.setupNotes || '';
    setSetupNotes(savedNotes);
    const parsedLines = savedNotes
      .split(/\r?\n/)
      .map((l) => l.replace(/^Step\s*\d+\s*[:.-]\s*/i, '').trim())
      .filter(Boolean);
    if (parsedLines.length > 0) {
      setStepGuides(
        parsedLines.slice(0, 10).map((instr, idx) => ({
          id: `sg_${idx + 1}`,
          instruction: instr,
          screenshot: null,
        }))
      );
    } else {
      setStepGuides(makeInitialStepGuides());
    }
    setAutomationSteps(Array.isArray(p.automationSteps) ? p.automationSteps : []);
    setAiSetupSummary('');
    setHtmlSnippet('');
    setShowApiKey(false);
    setApiTestResult(null);

    const builtin = resolveBuiltinKey(p.slug, p.name);
    if (builtin === 'linkio') {
      const hasKey = Boolean(secrets.linkioApiKey?.trim());
      const choice: PlatformApiAccessChoice = !hasKey
        ? p.mode === 'api'
          ? 'full_api'
          : 'mcp'
        : secrets.linkioAccessMode === 'full_api' ||
            (secrets.linkioAccessMode !== 'mcp' && secrets.linkioApiKey.trim().startsWith('acc_'))
          ? 'full_api'
          : 'mcp';
      setApiAccessChoice(hasKey ? choice : p.mode === 'api' ? 'full_api' : 'mcp');
      setPlatformApiKey(secrets.linkioApiKey || '');
      setApiEndpointUrl(defaultEndpointFor('linkio', choice));
      setApiOrderUrl('');
      setApiDetailsUrl('');
      setApiAuthScheme('bearer');
      setCustomApiId(undefined);
    } else if (builtin === 'growwer') {
      setApiAccessChoice(secrets.growwerApiKey?.trim() || p.mode === 'api' ? 'full_api' : 'none');
      setPlatformApiKey(secrets.growwerApiKey || '');
      setApiEndpointUrl(defaultEndpointFor('growwer', 'full_api'));
      setApiOrderUrl('');
      setApiDetailsUrl('');
      setApiAuthScheme('bearer');
      setCustomApiId(undefined);
    } else if (builtin === 'collaborator') {
      setApiAccessChoice(
        secrets.collaboratorApiKey?.trim() || p.mode === 'api' ? 'full_api' : 'none'
      );
      setPlatformApiKey(secrets.collaboratorApiKey || '');
      setApiEndpointUrl(defaultEndpointFor('collaborator', 'full_api'));
      setApiOrderUrl('');
      setApiDetailsUrl('');
      setApiAuthScheme('x_api_key');
      setCustomApiId(undefined);
    } else if (builtin === 'linkavista') {
      setApiAccessChoice(secrets.linkavistaApiKey?.trim() || p.mode === 'api' ? 'full_api' : 'none');
      setPlatformApiKey(secrets.linkavistaApiKey || '');
      setPlatformApiSecret('');
      setApiEndpointUrl(defaultEndpointFor('linkavista', 'full_api'));
      setApiOrderUrl('');
      setApiDetailsUrl('');
      setApiAuthScheme('x_api_key');
      setCustomApiId(undefined);
    } else if (builtin === 'semjuice') {
      setApiAccessChoice(
        secrets.semjuicePublicKey?.trim() || p.mode === 'api' ? 'full_api' : 'none'
      );
      setPlatformApiKey(secrets.semjuicePublicKey || '');
      setPlatformApiSecret(secrets.semjuiceSecretKey || '');
      setApiEndpointUrl(secrets.semjuiceApiBaseUrl || '');
      setApiOrderUrl('');
      setApiDetailsUrl('');
      setApiAuthScheme('x_api_key');
      setCustomApiId(undefined);
    } else if (builtin === 'linkwatcher') {
      setApiAccessChoice(secrets.linkwatcherApiKey?.trim() ? 'full_api' : 'none');
      setPlatformApiKey(secrets.linkwatcherApiKey || '');
      setApiEndpointUrl(defaultEndpointFor('linkwatcher', 'full_api'));
      setApiOrderUrl('');
      setApiDetailsUrl('');
      setApiAuthScheme('bearer');
      setCustomApiId(undefined);
    } else {
      const custom = findMatchingCustomApi(p);
      if (custom && custom.enabled) {
        setApiAccessChoice(custom.protocol === 'mcp' ? 'mcp' : 'full_api');
        setPlatformApiKey(custom.apiKey || '');
        setApiEndpointUrl(custom.endpointUrl || '');
        setApiOrderUrl(custom.orderEndpointUrl || '');
        setApiDetailsUrl(custom.detailsEndpointUrl || '');
        setApiAuthScheme(custom.authScheme || 'bearer');
        setCustomApiId(custom.id);
      } else {
        setApiAccessChoice('none');
        setPlatformApiKey('');
        setApiEndpointUrl('');
        setApiOrderUrl('');
        setApiDetailsUrl('');
        setApiAuthScheme('bearer');
        setCustomApiId(custom?.id);
      }
    }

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

  async function handleStepScreenshotUpload(
    guideIndex: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressScreenshotToBase64(file);
      setStepGuides((prev) =>
        prev.map((g, idx) => (idx === guideIndex ? { ...g, screenshot: compressed } : g))
      );
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Screenshot processing error');
    }
    e.target.value = '';
  }

  function buildCombinedSetupNotes(): string {
    const stepSummary = stepGuides
      .map((g, idx) =>
        g.instruction.trim() ? `Step ${idx + 1}: ${g.instruction.trim()}` : ''
      )
      .filter(Boolean)
      .join('\n');
    const combined = stepSummary || setupNotes.trim();
    return combined.slice(0, 1000);
  }

  async function handleTestApiInModal() {
    if (apiAccessChoice === 'none') return;
    setTestingApi(true);
    setApiTestResult(null);
    try {
      const activeSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const resp = await fetch('/api/platforms/test-and-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: activeSlug,
          name: name || activeSlug || 'Platform',
          accessMode: apiAccessChoice,
          apiKey: platformApiKey.trim(),
          secretKey: platformApiSecret.trim(),
          endpointUrl: apiEndpointUrl.trim(),
          authScheme: apiAuthScheme,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        message?: string;
        existingDomains?: string[];
        priceByDomain?: Record<string, number>;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || data.message || `HTTP ${resp.status}`);
      }
      const foundDomains = Array.isArray(data.existingDomains) ? data.existingDomains : [];
      if (editingId && foundDomains.length > 0) {
        await onRecordKnownDomains(
          editingId,
          foundDomains,
          apiAccessChoice === 'mcp' ? 'mcp_sync' : 'api_sync',
          data.priceByDomain
        );
      }
      setApiTestResult({
        ok: true,
        message: data.message || `Connected (${foundDomains.length} site(s) synced)`,
        domains: foundDomains,
        priceByDomain: data.priceByDomain,
      });
    } catch (err) {
      setApiTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'API / MCP test failed',
      });
    } finally {
      setTestingApi(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const builtin = resolveBuiltinKey(cleanSlug, name);

      if (!builtin && apiAccessChoice !== 'none' && !apiEndpointUrl.trim()) {
        setApiTestResult({
          ok: false,
          message:
            'Enter the platform Endpoint URL (https://...) before saving Full Access API or MCP Access, or switch to Extension Only.',
        });
        setSaving(false);
        return;
      }

      // Sync platform automationMode if user selected Full API or MCP
      let resolvedMode = mode;
      if (apiAccessChoice === 'full_api') {
        resolvedMode = 'api';
      } else if (apiAccessChoice === 'mcp' && mode !== 'mcp_readonly_ext') {
        resolvedMode = 'mcp_readonly_ext';
      } else if (apiAccessChoice === 'none' && mode === 'api') {
        resolvedMode = 'extension';
      }

      const existingPlat = editingId ? platforms.find((pl) => pl.id === editingId) : undefined;
      const parsedTax =
        taxPercentInput.trim() === ''
          ? undefined
          : Math.max(0, Math.min(100, Number(taxPercentInput) || 0));
      const savedPlatformId = await onSavePlatform(
        {
          slug: cleanSlug,
          name,
          mode: resolvedMode,
          duplicatePolicy,
          priceMarkupPercent,
          priceFlatMarkup,
          taxPercent: parsedTax,
          customPricingRule: existingPlat?.customPricingRule,
          pricingSource: existingPlat?.customPricingRule?.enabled ? 'platform' : 'global',
          addSiteUrl,
          mySitesUrl,
          browserProfile,
          autoSaveEnabled,
          delaySeconds,
          selectors,
          setupNotes: buildCombinedSetupNotes(),
          automationSteps,
        },
        editingId
      );

      // Persist API Key / Access Mode privately into UserIntegrationSecrets
      const trimmedKey = platformApiKey.trim();
      const nextSecrets = {
        growwerApiKey: secrets.growwerApiKey || '',
        linkioApiKey: secrets.linkioApiKey || '',
        linkioAccessMode: secrets.linkioAccessMode,
        collaboratorApiKey: secrets.collaboratorApiKey || '',
        linkwatcherApiKey: secrets.linkwatcherApiKey || '',
        linkavistaApiKey: secrets.linkavistaApiKey || '',
        semjuicePublicKey: secrets.semjuicePublicKey || '',
        semjuiceSecretKey: secrets.semjuiceSecretKey || '',
        semjuiceApiBaseUrl: secrets.semjuiceApiBaseUrl || '',
        customLookupApis: [...(secrets.customLookupApis || [])],
        geminiApiKeys: secrets.geminiApiKeys || [],
      };

      if (builtin === 'linkio') {
        nextSecrets.linkioApiKey = apiAccessChoice === 'none' ? '' : trimmedKey;
        if (apiAccessChoice === 'full_api' || apiAccessChoice === 'mcp') {
          nextSecrets.linkioAccessMode = apiAccessChoice;
        }
      } else if (builtin === 'growwer') {
        nextSecrets.growwerApiKey = apiAccessChoice === 'none' ? '' : trimmedKey;
      } else if (builtin === 'collaborator') {
        nextSecrets.collaboratorApiKey = apiAccessChoice === 'none' ? '' : trimmedKey;
      } else if (builtin === 'linkavista') {
        nextSecrets.linkavistaApiKey = apiAccessChoice === 'none' ? '' : trimmedKey;
      } else if (builtin === 'semjuice') {
        nextSecrets.semjuicePublicKey = apiAccessChoice === 'none' ? '' : trimmedKey;
        nextSecrets.semjuiceSecretKey =
          apiAccessChoice === 'none' ? '' : platformApiSecret.trim();
        nextSecrets.semjuiceApiBaseUrl =
          apiAccessChoice === 'none' ? '' : apiEndpointUrl.trim();
      } else if (builtin === 'linkwatcher') {
        nextSecrets.linkwatcherApiKey = apiAccessChoice === 'none' ? '' : trimmedKey;
      } else {
        const idx = nextSecrets.customLookupApis.findIndex(
          (c) =>
            (customApiId && c.id === customApiId) ||
            (savedPlatformId && c.platformId === savedPlatformId) ||
            c.name.trim().toLowerCase() === name.trim().toLowerCase()
        );
        if (apiAccessChoice === 'none') {
          if (idx >= 0) {
            nextSecrets.customLookupApis[idx] = {
              ...nextSecrets.customLookupApis[idx],
              enabled: false,
            };
          }
        } else if (apiEndpointUrl.trim()) {
          const entry: CustomLookupApiConfig = {
            id: customApiId || (idx >= 0 ? nextSecrets.customLookupApis[idx].id : `custom_${Date.now().toString(36)}`),
            platformId: savedPlatformId || editingId,
            name: name.trim(),
            endpointUrl: apiEndpointUrl.trim(),
            orderEndpointUrl: apiOrderUrl.trim() || undefined,
            detailsEndpointUrl: apiDetailsUrl.trim() || undefined,
            websiteUrl: addSiteUrl.trim() || mySitesUrl.trim() || undefined,
            apiKey: trimmedKey,
            protocol: apiAccessChoice === 'mcp' ? 'mcp' : 'full_api',
            authScheme: apiAuthScheme,
            enabled: true,
          };
          if (idx >= 0) nextSecrets.customLookupApis[idx] = entry;
          else nextSecrets.customLookupApis = [...nextSecrets.customLookupApis, entry].slice(0, 40);
        }
      }

      await onSaveSecrets(nextSecrets);

      // If domains were fetched during modal Test & Sync while creating a new platform, persist them now
      if (!editingId && savedPlatformId && apiTestResult?.ok && apiTestResult.domains?.length) {
        await onRecordKnownDomains(
          savedPlatformId,
          apiTestResult.domains,
          apiAccessChoice === 'mcp' ? 'mcp_sync' : 'api_sync',
          apiTestResult.priceByDomain
        );
      }

      setSyncMessage(
        `${name} saved${
          apiAccessChoice !== 'none' && trimmedKey
            ? ` (${apiAccessChoice === 'mcp' ? 'MCP Access' : 'Full Access API'} connected)`
            : ''
        }.`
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
        taxPercent: p.taxPercent,
        customPricingRule: p.customPricingRule,
        pricingSource: p.customPricingRule?.enabled ? 'platform' : 'global',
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

  const hasAnyStepGuideInput = stepGuides.some(
    (g) => g.instruction.trim().length > 0 || Boolean(g.screenshot)
  );

  async function handleAiAutoSetupPlatform() {
    if (!hasAnyStepGuideInput && setupNotes.trim().length < 4 && htmlSnippet.trim().length < 10) {
      return;
    }
    setMappingAi(true);
    setAiSetupSummary('');
    try {
      const combinedNotes = buildCombinedSetupNotes();
      const resp = await fetch('/api/ai/setup-platform', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(syncToken ? { 'x-sync-token': syncToken } : {}),
        },
        body: JSON.stringify({
          platformName: name || 'Custom Platform',
          addSiteUrl,
          mySitesUrl,
          stepsText: combinedNotes,
          htmlSnippet,
          stepGuides: stepGuides
            .filter((g) => g.instruction.trim() || g.screenshot)
            .map((g, idx) => ({
              stepNumber: idx + 1,
              instruction: g.instruction.trim(),
              screenshot: g.screenshot
                ? { mimeType: g.screenshot.mimeType, data: g.screenshot.data }
                : undefined,
            })),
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
      const builtin = resolveBuiltinKey(p.slug, p.name);
      const custom = findMatchingCustomApi(p);

      let accessMode: 'full_api' | 'mcp' | 'rest_get' = 'full_api';
      let apiKey = '';
      let endpointUrl = '';
      let authScheme: 'bearer' | 'x_api_key' = 'bearer';

      if (builtin === 'linkio') {
        apiKey = secrets.linkioApiKey?.trim() || '';
        if (!apiKey) {
          openEditPlatform(p);
          throw new Error('Paste your Linkio Full Access API Key (acc_...) or MCP key (pub_...) first.');
        }
        accessMode =
          secrets.linkioAccessMode === 'mcp' || (!apiKey.startsWith('acc_') && secrets.linkioAccessMode !== 'full_api')
            ? 'mcp'
            : 'full_api';
      } else if (builtin === 'growwer') {
        apiKey = secrets.growwerApiKey?.trim() || '';
        if (!apiKey) {
          openEditPlatform(p);
          throw new Error('Paste your Growwer API Key (gw_sk_...) first.');
        }
      } else if (builtin === 'collaborator') {
        apiKey = secrets.collaboratorApiKey?.trim() || '';
        if (!apiKey) {
          openEditPlatform(p);
          throw new Error('Paste your Collaborator API Key first.');
        }
      } else if (builtin === 'linkavista') {
        apiKey = secrets.linkavistaApiKey?.trim() || '';
        authScheme = 'x_api_key';
        if (!apiKey) {
          openEditPlatform(p);
          throw new Error('Paste your Linkavista Publisher API Key (X-API-Key) first.');
        }
      } else if (builtin === 'semjuice') {
        apiKey = secrets.semjuicePublicKey?.trim() || '';
        endpointUrl = secrets.semjuiceApiBaseUrl?.trim() || '';
        authScheme = 'x_api_key';
        if (!apiKey || !secrets.semjuiceSecretKey?.trim() || !endpointUrl) {
          openEditPlatform(p);
          throw new Error('Paste your SEMJuice Public Key, Secret Key, and API Endpoint URL first.');
        }
      } else if (builtin === 'linkwatcher') {
        apiKey = secrets.linkwatcherApiKey?.trim() || '';
        if (!apiKey) {
          openEditPlatform(p);
          throw new Error('Paste your Linkwatcher API / MCP Key first.');
        }
      } else if (custom && custom.enabled) {
        apiKey = custom.apiKey;
        endpointUrl = custom.endpointUrl;
        accessMode = custom.protocol === 'mcp' ? 'mcp' : custom.protocol === 'rest_get' ? 'rest_get' : 'full_api';
        authScheme = custom.authScheme || 'bearer';
      } else {
        openEditPlatform(p);
        throw new Error(`Add a Full Access API or MCP key inside "${p.name}" settings to sync live.`);
      }

      const resp = await fetch('/api/platforms/test-and-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: p.slug,
          name: p.name,
          accessMode,
          apiKey,
          secretKey: builtin === 'semjuice' ? secrets.semjuiceSecretKey?.trim() || '' : undefined,
          endpointUrl,
          authScheme,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `${p.name} sync failed`);

      const domains = Array.isArray(data.existingDomains) ? data.existingDomains : [];
      if (domains.length > 0) {
        const count = await onRecordKnownDomains(
          p.id,
          domains,
          accessMode === 'mcp' ? 'mcp_sync' : 'api_sync',
          data.priceByDomain
        );
        setSyncMessage(`${p.name}: synced ${count} existing website(s).`);
      } else {
        setSyncMessage(data.message || `${p.name} connected successfully.`);
      }
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingId(null);
    }
  }

  function downloadPlatformCsv(p: PlatformConfig) {
    if (isGuestPostNowPlatform(p.slug || p.name)) {
      const { exportedCount, fileCount, usedGlobal } = exportGuestPostNowFromSites(
        sites,
        p,
        globalPricingRule
      );
      setSyncMessage(
        exportedCount > 0
          ? `GuestPostNow sheet exported (${exportedCount} sites, ${fileCount} CSV file${fileCount > 1 ? 's' : ''}, ${usedGlobal ? 'General Pricing Rules' : 'Custom Rule'} + Tax applied).`
          : 'No eligible sites with a valid domain and Guest Post price to export.'
      );
      return;
    }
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
    if (m === 'mcp_readonly_ext') return 'MCP + Extension';
    if (m === 'csv_extension') return 'Bulk CSV + Extension';
    return 'Chrome Extension';
  }

  // Compute data for the inspected platform ("Listed Sites & Duplicate Cleaner" Modal)
  const inspectPlatform = useMemo(
    () => platforms.find((p) => p.id === inspectPlatformId) || null,
    [platforms, inspectPlatformId]
  );

  const inspectRecords = useMemo(() => {
    if (!inspectPlatform) return [];
    return (knownSitesByPlatform.get(inspectPlatform.id) || []).slice().sort((a, b) =>
      a.domain.localeCompare(b.domain)
    );
  }, [inspectPlatform, knownSitesByPlatform]);

  const inspectDuplicateCount = useMemo(() => {
    const seen = new Set<string>();
    let dups = 0;
    for (const r of inspectRecords) {
      const norm = normalizeDomain(r.domain);
      if (!norm) continue;
      if (seen.has(norm)) dups++;
      else seen.add(norm);
    }
    return dups;
  }, [inspectRecords]);

  const filteredInspectRecords = useMemo(() => {
    const q = inspectSearch.trim().toLowerCase();
    if (!q) return inspectRecords;
    return inspectRecords.filter(
      (r) =>
        r.domain.toLowerCase().includes(q) ||
        r.source.toLowerCase().includes(q)
    );
  }, [inspectRecords, inspectSearch]);

  const inventoryCompareRows = useMemo(() => {
    if (!inspectPlatform) return [];
    const knownSet = new Set(inspectRecords.map((r) => normalizeDomain(r.domain)));
    const q = inspectSearch.trim().toLowerCase();
    return sites
      .map((s) => {
        const norm = normalizeDomain(s.domain || s.url);
        const alreadyAdded = knownSet.has(norm);
        return { site: s, norm, alreadyAdded };
      })
      .filter((row) => {
        if (compareFilter === 'added' && !row.alreadyAdded) return false;
        if (compareFilter === 'missing' && row.alreadyAdded) return false;
        if (q && !row.norm.includes(q) && !row.site.niche.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [inspectPlatform, inspectRecords, sites, inspectSearch, compareFilter]);

  async function handleCleanPlatformDuplicates() {
    if (!inspectPlatform || cleaningKnown) return;
    setCleaningKnown(true);
    try {
      const res = await onDeduplicateKnownSites(inspectPlatform.id);
      setSyncMessage(
        res.removedCount > 0
          ? `${inspectPlatform.name}: removed ${res.removedCount} duplicate domain(s); ${res.remainingCount} unique sites remaining.`
          : `${inspectPlatform.name}: zero duplicates found (${res.remainingCount} unique sites).`
      );
    } finally {
      setCleaningKnown(false);
    }
  }

  async function handleBulkDeleteKnown(targetIds: string[], isResetAll: boolean) {
    if (!inspectPlatform || targetIds.length === 0 || bulkDeletingKnown) return;
    setBulkDeletingKnown(true);
    try {
      if (onDeleteKnownSitesBatch) {
        const res = await onDeleteKnownSitesBatch(inspectPlatform.id, targetIds);
        setSyncMessage(
          isResetAll
            ? `${inspectPlatform.name}: Reset complete — deleted ${res.deletedCount} listed site(s). You can now push fresh in Real Mode.`
            : `${inspectPlatform.name}: deleted ${res.deletedCount} selected site(s); ${res.remainingCount} remaining.`
        );
      } else {
        for (const id of targetIds) {
          await onDeleteKnownSite(inspectPlatform.id, id);
        }
        setSyncMessage(
          `${inspectPlatform.name}: deleted ${targetIds.length} listed site(s).`
        );
      }
      setSelectedKnownIds(new Set());
      setConfirmResetAllKnown(false);
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setBulkDeletingKnown(false);
    }
  }

  const currentModalBuiltin = resolveBuiltinKey(
    slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    name
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-slate-600">
            Configure Full Access API or MCP keys inside every platform, inspect previously added websites, remove duplicates, and run extension rules.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onPullRecordedSteps && (
            <button
              type="button"
              onClick={handleManualPullRecorded}
              disabled={pullingRecorded}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pullingRecorded ? 'animate-spin' : ''}`} />
              {pullingRecorded ? 'Checking Recorder...' : 'Pull Recorded Steps'}
            </button>
          )}
          {!platforms.some((p) => isGuestPostNowPlatform(p.slug || p.name)) && (
            <button
              type="button"
              onClick={() => addMissingPreset('guestpostnow')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add GuestPostNow (+90%)
            </button>
          )}
          {!platforms.some((p) => p.slug === 'linkavista') && (
            <button
              type="button"
              onClick={() => addMissingPreset('linkavista')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Linkavista (API)
            </button>
          )}
          {!platforms.some((p) => p.slug === 'semjuice') && (
            <button
              type="button"
              onClick={() => addMissingPreset('semjuice')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add SEMJuice (API)
            </button>
          )}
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
          {onSavePricingAssignment && platforms.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAssignTargetPlatformId(platforms[0]?.id);
                setAssignModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
            >
              <BadgeDollarSign className="w-3.5 h-3.5" />
              Assign Rule to Platform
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

      {/* Quick Link.io Full Access / MCP Helper Banner when Linkio key is missing */}
      {platforms.some((p) => resolveBuiltinKey(p.slug, p.name) === 'linkio') &&
        !secrets.linkioApiKey?.trim() && (
          <div className="px-4 py-3 bg-blue-50 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-blue-950">
            <div>
              <span className="font-semibold">Link.io Full Access API Key Ready?</span> Click{' '}
              <strong>Configure / API &amp; Steps</strong> on the Linkio card below, choose{' '}
              <strong>Full Access API (acc_...)</strong> or <strong>MCP Access (pub_...)</strong>, paste your key, and click <strong>Test &amp; Sync Existing Sites</strong>.
            </div>
            <button
              type="button"
              onClick={() => {
                const linkioPlat = platforms.find(
                  (p) => resolveBuiltinKey(p.slug, p.name) === 'linkio'
                );
                if (linkioPlat) openEditPlatform(linkioPlat);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Add Link.io API Key Now
            </button>
          </div>
        )}

      {recordedNotice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center justify-between">
          <span>{recordedNotice}</span>
          {onClearRecordedNotice && (
            <button
              type="button"
              onClick={onClearRecordedNotice}
              className="text-emerald-700 hover:text-emerald-900"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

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
        {platforms.map((p) => {
          const apiBadge = getPlatformApiBadge(p);
          const platKnownList = knownSitesByPlatform.get(p.id) || [];
          const knownCount = Math.max(platKnownList.length, p.knownExistingDomainsCount || 0);

          return (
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
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">API / MCP Access</span>
                    <button
                      type="button"
                      onClick={() => openEditPlatform(p)}
                      className={`font-semibold hover:underline ${
                        apiBadge.configured ? 'text-emerald-700' : 'text-slate-600'
                      }`}
                    >
                      {apiBadge.label}
                    </button>
                  </div>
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
                    <span className="text-slate-500">Platform Tax (%)</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (onSavePricingAssignment) {
                          setAssignTargetPlatformId(p.id);
                          setAssignModalOpen(true);
                        } else {
                          openEditPlatform(p);
                        }
                      }}
                      className="font-mono tabular-nums font-semibold text-slate-900 hover:text-blue-700 hover:underline"
                    >
                      {(() => {
                        const t = resolvePlatformTaxPercent(p, globalPricingRule);
                        const custom = hasCustomAssignedRule(p);
                        const taxLabel =
                          t.taxSource === 'platform'
                            ? `${t.taxPercent}% Tax`
                            : t.taxSource === 'global'
                              ? `${t.taxPercent}% Tax (General)`
                              : '0% Tax';
                        return custom ? `${taxLabel} · Custom Rule` : taxLabel;
                      })()}
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Previously Added Sites</span>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectPlatformId(p.id);
                        setInspectTab('listed');
                        setInspectSearch('');
                      }}
                      className="font-mono tabular-nums font-semibold text-blue-700 hover:underline"
                    >
                      {knownCount} site(s) · View
                    </button>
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
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditPlatform(p)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100"
                  >
                    API &amp; Steps
                    {Array.isArray(p.automationSteps) && p.automationSteps.length > 0
                      ? ` (${p.automationSteps.length})`
                      : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectPlatformId(p.id);
                      setInspectTab('listed');
                      setInspectSearch('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    <Database className="w-3 h-3" />
                    Listed ({knownCount})
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSyncExisting(p)}
                    disabled={syncingId === p.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingId === p.id ? 'animate-spin' : ''}`} />
                    Sync
                  </button>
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
          );
        })}
      </div>

      {/* Listed / Previously Added Websites & Duplicate Cleaner Modal */}
      {inspectPlatform && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {inspectPlatform.name} — Previously Added Sites &amp; Duplicates
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Check websites already uploaded to {inspectPlatform.name}, sync live via Full Access API / MCP, or remove duplicate entries.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSyncExisting(inspectPlatform)}
                  disabled={syncingId === inspectPlatform.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${syncingId === inspectPlatform.id ? 'animate-spin' : ''}`}
                  />
                  Sync Live From API / MCP
                </button>
                <button
                  type="button"
                  onClick={() => void handleCleanPlatformDuplicates()}
                  disabled={cleaningKnown || inspectRecords.length === 0}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg disabled:opacity-40 ${
                    inspectDuplicateCount > 0
                      ? 'text-white bg-amber-600 hover:bg-amber-700'
                      : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {cleaningKnown
                    ? 'Cleaning...'
                    : inspectDuplicateCount > 0
                      ? `Remove Duplicates (${inspectDuplicateCount})`
                      : 'Check & Clean Duplicates'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInspectPlatformId(null);
                    setSelectedKnownIds(new Set());
                    setConfirmResetAllKnown(false);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setInspectTab('listed')}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                    inspectTab === 'listed'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Listed on {inspectPlatform.name} ({inspectRecords.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectTab('compare')}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                    inspectTab === 'compare'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Compare vs Master Inventory ({sites.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {inspectTab === 'listed' && inspectRecords.length > 0 && (
                  <>
                    {selectedKnownIds.size > 0 && (
                      <button
                        type="button"
                        disabled={bulkDeletingKnown}
                        onClick={() =>
                          void handleBulkDeleteKnown(Array.from(selectedKnownIds), false)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {bulkDeletingKnown
                          ? 'Deleting...'
                          : `Delete Selected (${selectedKnownIds.size})`}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={bulkDeletingKnown}
                      onClick={() => setConfirmResetAllKnown(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Reset All ({inspectRecords.length})
                    </button>
                  </>
                )}
                {inspectTab === 'compare' && (
                  <select
                    value={compareFilter}
                    onChange={(e) =>
                      setCompareFilter(e.target.value as 'all' | 'added' | 'missing')
                    }
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700"
                  >
                    <option value="all">All Inventory Sites</option>
                    <option value="added">Already Added</option>
                    <option value="missing">Not Yet Added</option>
                  </select>
                )}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={inspectSearch}
                    onChange={(e) => setInspectSearch(e.target.value)}
                    placeholder="Filter domain..."
                    className="pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            </div>

            {confirmResetAllKnown && inspectTab === 'listed' && (
              <div className="px-6 py-3 bg-red-50 border-b border-red-200 flex flex-wrap items-center justify-between gap-3 text-xs text-red-900">
                <span>
                  Remove <strong>ALL {inspectRecords.length}</strong> recorded listed site(s) for{' '}
                  <strong>{inspectPlatform.name}</strong>? (Your Master Inventory &amp; other platforms stay completely safe.)
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={bulkDeletingKnown}
                    onClick={() => setConfirmResetAllKnown(false)}
                    className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeletingKnown}
                    onClick={() =>
                      void handleBulkDeleteKnown(
                        inspectRecords.map((r) => r.id),
                        true
                      )
                    }
                    className="px-3 py-1.5 font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-40"
                  >
                    {bulkDeletingKnown ? 'Resetting...' : 'Yes, Reset All'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-6">
              {inspectTab === 'listed' ? (
                filteredInspectRecords.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <div className="text-sm font-medium text-slate-800">
                      No previously added websites recorded for {inspectPlatform.name} yet
                    </div>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Click <strong>Sync Live From API / MCP</strong> above (after adding your API key), or scan your My Sites page with the Chrome Extension to load all previously added domains here.
                    </p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-3 w-9">
                            <input
                              type="checkbox"
                              aria-label="Select all listed sites"
                              checked={
                                filteredInspectRecords.length > 0 &&
                                filteredInspectRecords.every((r) => selectedKnownIds.has(r.id))
                              }
                              onChange={(e) => {
                                setSelectedKnownIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) {
                                    for (const r of filteredInspectRecords) next.add(r.id);
                                  } else {
                                    for (const r of filteredInspectRecords) next.delete(r.id);
                                  }
                                  return next;
                                });
                              }}
                            />
                          </th>
                          <th className="py-2.5 px-3">Domain</th>
                          <th className="py-2.5 px-3">Source</th>
                          <th className="py-2.5 px-3 text-right">Listed Price</th>
                          <th className="py-2.5 px-3 text-right">Last Seen</th>
                          <th className="py-2.5 px-3 text-right">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredInspectRecords.map((rec) => (
                          <tr
                            key={rec.id}
                            className={`hover:bg-slate-50/80 ${
                              selectedKnownIds.has(rec.id) ? 'bg-red-50/40' : ''
                            }`}
                          >
                            <td className="py-2 px-3">
                              <input
                                type="checkbox"
                                aria-label={`Select ${rec.domain}`}
                                checked={selectedKnownIds.has(rec.id)}
                                onChange={(e) => {
                                  setSelectedKnownIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(rec.id);
                                    else next.delete(rec.id);
                                    return next;
                                  });
                                }}
                              />
                            </td>
                            <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                              {rec.domain}
                            </td>
                            <td className="py-2 px-3 text-slate-600">
                              {rec.source === 'api_sync'
                                ? 'Full API Sync'
                                : rec.source === 'mcp_sync'
                                  ? 'MCP Sync'
                                  : rec.source === 'extension_scan'
                                    ? 'Extension Scan'
                                    : 'Campaign Upload'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                              {rec.listedPrice ? `$${rec.listedPrice}` : '—'}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-500">
                              {(() => {
                                const v = rec.lastCheckedAt as
                                  | { toDate?: () => Date; seconds?: number }
                                  | string
                                  | number
                                  | undefined;
                                if (!v) return '—';
                                if (typeof v === 'object' && typeof v.toDate === 'function') {
                                  return v.toDate().toLocaleDateString();
                                }
                                if (typeof v === 'object' && typeof v.seconds === 'number') {
                                  return new Date(v.seconds * 1000).toLocaleDateString();
                                }
                                if (typeof v === 'string' || typeof v === 'number') {
                                  const d = new Date(v);
                                  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
                                }
                                return '—';
                              })()}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                disabled={deletingKnownId === rec.id}
                                onClick={async () => {
                                  setDeletingKnownId(rec.id);
                                  try {
                                    await onDeleteKnownSite(inspectPlatform.id, rec.id);
                                  } finally {
                                    setDeletingKnownId(null);
                                  }
                                }}
                                aria-label={`Delete ${rec.domain}`}
                                className="text-slate-400 hover:text-red-600 disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5 inline" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 px-3">Inventory Domain</th>
                        <th className="py-2.5 px-3">Niche</th>
                        <th className="py-2.5 px-3 text-right">Base GP</th>
                        <th className="py-2.5 px-3 text-right">Status on {inspectPlatform.name}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inventoryCompareRows.map((row) => (
                        <tr key={row.site.id} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                            {row.site.domain}
                          </td>
                          <td className="py-2 px-3 text-slate-600">{row.site.niche}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                            {row.site.currency} {row.site.guestPostPrice}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {row.alreadyAdded ? (
                              <span className="font-semibold text-emerald-700">Already Added</span>
                            ) : (
                              <span className="font-medium text-amber-700">Not Added Yet</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Platform Modal (Includes Full Access API vs MCP Config inside Platforms & Rules) */}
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
                    placeholder="e.g. Linkio, FatJoe, AuthorityBuilders"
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
                    <option value="mcp_readonly_ext">MCP / API Check + Extension</option>
                    <option value="api">Direct Full Access API</option>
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
                <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
                  Platform Tax / Fee (%)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={taxPercentInput}
                    onChange={(e) => setTaxPercentInput(e.target.value)}
                    placeholder={`Blank = follow General Pricing Rules Tax (${globalPricingRule?.taxPercent ?? 0}%)`}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                  <span className="mt-1 block text-[11px] font-normal text-slate-500">
                    Base prices automatically follow the <strong>General Pricing Rules</strong> page. Only set this platform&apos;s own Tax % here (or use &ldquo;Assign Rule to Platform&rdquo; to override).
                  </span>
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

              {/* Platform Full Access API vs MCP Access Selector (For EVERY built-in & custom platform) */}
              <div className="bg-blue-50/60 border border-blue-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-blue-700 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Platform API &amp; MCP Connection (Full Access API vs MCP Access)
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {currentModalBuiltin === 'linkio'
                          ? 'Link.io: Select Full Access API for acc_... keys (REST + MCP Read/Write), or MCP Access for pub_... read-only keys.'
                          : 'Choose whether this platform uses Full Access API, MCP Access, or Chrome Extension only. Keys are stored privately.'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['none', 'Extension Only'],
                      ['full_api', 'Full Access API'],
                      ['mcp', 'MCP Access'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setApiAccessChoice(val);
                        if (val !== 'none' && currentModalBuiltin && !apiEndpointUrl) {
                          setApiEndpointUrl(defaultEndpointFor(currentModalBuiltin, val));
                        }
                      }}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                        apiAccessChoice === val
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {apiAccessChoice !== 'none' && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
                        {currentModalBuiltin === 'linkio'
                          ? apiAccessChoice === 'full_api'
                            ? 'Link.io Full Access API Key (acc_...)'
                            : 'Link.io MCP Key (pub_... or acc_...)'
                          : apiAccessChoice === 'mcp'
                            ? 'MCP Access Token / Key'
                            : 'Full Access API Key'}
                        <div className="mt-1 flex items-center gap-1.5">
                          <input
                            type={showApiKey ? 'text' : 'password'}
                            value={platformApiKey}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setPlatformApiKey(nextVal);
                              if (
                                currentModalBuiltin === 'linkio' &&
                                nextVal.trim().startsWith('acc_')
                              ) {
                                setApiAccessChoice('full_api');
                              }
                            }}
                            placeholder={
                              currentModalBuiltin === 'linkio'
                                ? apiAccessChoice === 'full_api'
                                  ? 'acc_...'
                                  : 'pub_...'
                                : currentModalBuiltin === 'growwer'
                                  ? 'gw_sk_...'
                                  : currentModalBuiltin === 'linkavista'
                                    ? 'lav_... (X-API-Key)'
                                    : currentModalBuiltin === 'semjuice'
                                      ? 'Public API key'
                                      : 'Paste your private API / MCP key'
                            }
                            className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowApiKey((v) => !v)}
                            className="p-2 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-slate-900"
                            aria-label="Toggle API key visibility"
                          >
                            {showApiKey ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTestApiInModal()}
                            disabled={
                              testingApi ||
                              (!platformApiKey.trim() && !apiEndpointUrl.trim())
                            }
                            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${testingApi ? 'animate-spin' : ''}`}
                            />
                            {testingApi ? 'Syncing...' : 'Test & Sync Sites'}
                          </button>
                        </div>
                      </label>

                      {currentModalBuiltin === 'semjuice' && (
                        <div className="space-y-2.5 pt-1">
                          <label className="block text-xs font-medium text-slate-700">
                            SEMJuice Secret API Key
                            <input
                              type={showApiKey ? 'text' : 'password'}
                              value={platformApiSecret}
                              onChange={(e) => setPlatformApiSecret(e.target.value)}
                              placeholder="Secret API key"
                              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                            />
                          </label>
                          <label className="block text-xs font-medium text-slate-700">
                            SEMJuice Private API Endpoint URL (https://*.semjuice.com/...)
                            <input
                              type="url"
                              value={apiEndpointUrl}
                              onChange={(e) => setApiEndpointUrl(e.target.value)}
                              placeholder="https://app.semjuice.com/api/..."
                              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                            />
                          </label>
                          <p className="text-[11px] text-slate-500">
                            Copy the exact API endpoint URL shown inside your logged-in app.semjuice.com dashboard to test or sync directly.
                          </p>
                        </div>
                      )}

                      {!currentModalBuiltin && (
                        <>
                          <label className="block text-xs font-medium text-slate-700">
                            {apiAccessChoice === 'mcp'
                              ? 'MCP Server Endpoint URL'
                              : 'Catalog / Sites GET Endpoint URL'}
                            <input
                              type="url"
                              value={apiEndpointUrl}
                              onChange={(e) => setApiEndpointUrl(e.target.value)}
                              placeholder={
                                apiAccessChoice === 'mcp'
                                  ? 'https://mcp.platform.com/mcp'
                                  : 'https://api.platform.com/v1/sites'
                              }
                              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                            />
                          </label>
                          <label className="block text-xs font-medium text-slate-700">
                            Auth Header Format
                            <select
                              value={apiAuthScheme}
                              onChange={(e) =>
                                setApiAuthScheme(e.target.value as 'bearer' | 'x_api_key')
                              }
                              className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                            >
                              <option value="bearer">Authorization: Bearer &lt;key&gt;</option>
                              <option value="x_api_key">Header: X-Api-Key</option>
                            </select>
                          </label>
                        </>
                      )}
                    </div>

                    {!currentModalBuiltin && apiAccessChoice === 'full_api' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-xs font-medium text-slate-700">
                          Order Submit POST URL (Optional)
                          <input
                            type="url"
                            value={apiOrderUrl}
                            onChange={(e) => setApiOrderUrl(e.target.value)}
                            placeholder="https://api.platform.com/v1/orders"
                            className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                          />
                        </label>
                        <label className="block text-xs font-medium text-slate-700">
                          Order Details GET URL (Optional)
                          <input
                            type="url"
                            value={apiDetailsUrl}
                            onChange={(e) => setApiDetailsUrl(e.target.value)}
                            placeholder="https://api.platform.com/v1/orders"
                            className="mt-1 w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                          />
                        </label>
                      </div>
                    )}

                    {apiTestResult && (
                      <div
                        className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                          apiTestResult.ok
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-red-50 border-red-200 text-red-700'
                        }`}
                      >
                        {apiTestResult.ok ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{apiTestResult.message}</span>
                      </div>
                    )}
                  </div>
                )}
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

              {/* AI Step-by-Step Screenshot + Instruction Auto-Setup */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      AI Step-by-Step Visual Setup (Step 1, Step 2, Step 3...)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Har step ka screenshot upload karein aur saamne likhein ke us step mein kya karna hai—AI poora extension flow bana dega.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAiAutoSetupPlatform}
                    disabled={
                      mappingAi ||
                      (!hasAnyStepGuideInput &&
                        setupNotes.trim().length < 4 &&
                        htmlSnippet.trim().length < 10)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {mappingAi ? 'Analyzing Steps...' : 'Analyze Steps with AI'}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {stepGuides.map((guide, gIdx) => (
                    <div
                      key={guide.id}
                      className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          Step {gIdx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded cursor-pointer hover:bg-slate-100">
                            <ImagePlus className="w-3 h-3" />
                            {guide.screenshot ? 'Replace Screenshot' : `Step ${gIdx + 1} Screenshot`}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={(e) => handleStepScreenshotUpload(gIdx, e)}
                              className="hidden"
                            />
                          </label>
                          {stepGuides.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setStepGuides((prev) => prev.filter((_, idx) => idx !== gIdx))
                              }
                              className="text-slate-400 hover:text-red-600"
                              aria-label={`Remove Step ${gIdx + 1}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2.5 items-start">
                        {guide.screenshot && (
                          <div className="relative shrink-0 border border-slate-200 rounded overflow-hidden bg-slate-50">
                            <img
                              src={`data:${guide.screenshot.mimeType};base64,${guide.screenshot.data}`}
                              alt={`Step ${gIdx + 1}`}
                              className="w-28 h-20 object-cover"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setStepGuides((prev) =>
                                  prev.map((item, idx) =>
                                    idx === gIdx ? { ...item, screenshot: null } : item
                                  )
                                )
                              }
                              className="absolute top-1 right-1 p-0.5 bg-slate-900/75 text-white rounded"
                              aria-label={`Remove Step ${gIdx + 1} image`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                        <textarea
                          rows={2}
                          value={guide.instruction}
                          onChange={(e) =>
                            setStepGuides((prev) =>
                              prev.map((item, idx) =>
                                idx === gIdx ? { ...item, instruction: e.target.value } : item
                              )
                            )
                          }
                          placeholder={
                            gIdx === 0
                              ? 'Step 1 instruction: e.g. Enter website URL, pick Blog or SaaS type, click Next'
                              : `Step ${gIdx + 1} instruction: e.g. Search & select closest Category, click Dofollow -> Yes, fill GP Price & click Save`
                          }
                          className="flex-1 w-full p-2 bg-white border border-slate-200 rounded text-xs focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                  ))}

                  {stepGuides.length < 10 && (
                    <button
                      type="button"
                      onClick={() =>
                        setStepGuides((prev) => [
                          ...prev,
                          {
                            id: `sg_${Date.now()}_${prev.length + 1}`,
                            instruction: '',
                            screenshot: null,
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Next Step (Step {stepGuides.length + 1})
                    </button>
                  )}
                </div>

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
                  {saving ? 'Saving...' : 'Save Platform & API'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {onSavePricingAssignment && (
        <AssignRuleModal
          open={assignModalOpen}
          platforms={platforms}
          initialPlatformId={assignTargetPlatformId}
          globalRule={globalPricingRule}
          eurRate={eurRate}
          onClose={() => setAssignModalOpen(false)}
          onSaveAssignment={async (platId, assignment) => {
            await onSavePricingAssignment(platId, assignment);
            const target = platforms.find((x) => x.id === platId);
            setSyncMessage(
              `Updated pricing rule & tax % for ${target?.name || 'platform'}.`
            );
          }}
        />
      )}
    </div>
  );
}
