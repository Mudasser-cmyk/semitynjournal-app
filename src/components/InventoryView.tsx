import {
  Check,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  applyColumnMappingToRows,
  generateMasterCsv,
  normalizeDomain,
  parseCsvRows,
  parseSmartCsvInventory,
  type CsvColumnMapping,
} from '../data/platformPresets';
import {
  exportGuestPostNowFromSites,
  isGuestPostNowPlatform,
} from '../utils/guestPostNowExport';
import type { GlobalPricingRule, PlatformConfig, PublisherSite } from '../types';

interface InventoryViewProps {
  uid: string;
  syncToken?: string;
  sites: PublisherSite[];
  platforms?: PlatformConfig[];
  loading: boolean;
  globalPricingRule?: GlobalPricingRule;
  linkedSheetUrl?: string;
  linkedSheetName?: string;
  onSaveLinkedSheet: (url: string, name: string) => Promise<void>;
  onSaveSite: (
    draft: Omit<PublisherSite, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onBulkImport: (drafts: Array<Partial<PublisherSite>>) => Promise<number>;
  onDeleteSite: (siteId: string) => Promise<void>;
  onRemoveDuplicateSites?: (siteIds: string[]) => Promise<number>;
  onRemoveDomainFromPlatforms?: (domain: string) => Promise<number>;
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
  siteType: 'Blog',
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
  uid,
  syncToken,
  sites,
  platforms,
  globalPricingRule,
  loading,
  linkedSheetUrl,
  linkedSheetName,
  onSaveLinkedSheet,
  onSaveSite,
  onBulkImport,
  onDeleteSite,
  onRemoveDuplicateSites,
  onRemoveDomainFromPlatforms,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [cleaningDuplicates, setCleaningDuplicates] = useState(false);
  const [dupNotice, setDupNotice] = useState('');
  const [lastDeletedDomain, setLastDeletedDomain] = useState('');
  const [clearingDomain, setClearingDomain] = useState(false);
  const [nicheFilter, setNicheFilter] = useState('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState(EMPTY_SITE);
  const [saving, setSaving] = useState(false);
  const [selectedSiteIds, setSelectedSiteIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    ids: string[];
    label: string;
  } | null>(null);

  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [sheetUrl, setSheetUrl] = useState('');
  const [fetchingSheet, setFetchingSheet] = useState(false);
  const [rawPaste, setRawPaste] = useState('');
  const [parsingAi, setParsingAi] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [parsedPreview, setParsedPreview] = useState<Array<Partial<PublisherSite>>>([]);
  const [aiError, setAiError] = useState('');

  // Persistent Live Google Sheet Connector (Zero Gemini / Minimal Firestore Writes)
  const [liveSheetUrlInput, setLiveSheetUrlInput] = useState(linkedSheetUrl || '');
  const [liveSheetNameInput, setLiveSheetNameInput] = useState(
    linkedSheetName || 'Master Google Sheet'
  );
  const [editingLiveSheet, setEditingLiveSheet] = useState(!linkedSheetUrl);
  const [savingSheetLink, setSavingSheetLink] = useState(false);
  const [refreshingLiveSheet, setRefreshingLiveSheet] = useState(false);
  const [liveSheetError, setLiveSheetError] = useState('');
  const [liveSheetNotice, setLiveSheetNotice] = useState('');
  const [liveSheetSites, setLiveSheetSites] = useState<Array<Partial<PublisherSite>>>([]);
  const [liveLastSyncedAt, setLiveLastSyncedAt] = useState('');
  const [viewMode, setViewMode] = useState<'saved' | 'live_sheet'>('saved');
  const [syncingDiff, setSyncingDiff] = useState(false);

  const [optimizing, setOptimizing] = useState(false);
  const [aiAdvice, setAiAdvice] = useState<AiAdvice | null>(null);

  useEffect(() => {
    setLiveSheetUrlInput(linkedSheetUrl || '');
    setLiveSheetNameInput(linkedSheetName || 'Master Google Sheet');
    setEditingLiveSheet(!linkedSheetUrl);
  }, [linkedSheetUrl, linkedSheetName]);

  useEffect(() => {
    if (!uid) return;
    try {
      const raw = localStorage.getItem(`sj_live_sheet_${uid}`);
      if (raw) {
        const cached = JSON.parse(raw) as {
          rows?: Array<Partial<PublisherSite>>;
          syncedAt?: string;
        };
        if (Array.isArray(cached.rows) && cached.rows.length > 0) {
          setLiveSheetSites(cached.rows);
          setLiveLastSyncedAt(cached.syncedAt || '');
        }
      }
    } catch {
      // Ignore invalid localStorage cache
    }
  }, [uid]);

  function heuristicMapCsvZeroAi(csvText: string): Array<Partial<PublisherSite>> | null {
    const direct = parseSmartCsvInventory(csvText);
    if (direct && direct.length > 0) return direct;

    // Fallback loose deterministic header detection (0 Gemini calls)
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) return null;
    const headers = rows[0].map((h) => h.toLowerCase().trim());
    let urlCol = headers.findIndex((h) => /domain|website|site|url|blog|link|portal/.test(h));
    if (urlCol === -1) {
      // Scan first data row for a domain-looking value
      urlCol = rows[1].findIndex((cell) => /\b[a-z0-9-]+\.[a-z]{2,}\b/i.test(cell));
    }
    if (urlCol === -1) return null;

    const gpCol = headers.findIndex((h) => /gp|guest|post|article|content|price|rate|cost|\$/.test(h));
    const liCol = headers.findIndex((h) => /li|insertion|niche edit|link add/.test(h));
    const nicheIdx = headers.findIndex((h) => /niche|cat|topic|theme/.test(h));
    const mapped = applyColumnMappingToRows(rows, {
      urlCol,
      gpCol: gpCol >= 0 ? gpCol : -1,
      liCol: liCol >= 0 ? liCol : -1,
      nicheCols: nicheIdx >= 0 ? [nicheIdx] : [],
      daCol: headers.findIndex((h) => /\bda\b/.test(h)),
      drCol: headers.findIndex((h) => /\bdr\b/.test(h)),
      trafficCol: headers.findIndex((h) => /traffic|visit|ahrefs|semrush/.test(h)),
      languageCol: headers.findIndex((h) => /lang/.test(h)),
      countryCol: headers.findIndex((h) => /country|geo|nation/.test(h)),
      currencyCol: headers.findIndex((h) => /curr/.test(h)),
      notesCol: headers.findIndex((h) => /note|guideline|comment|req/.test(h)),
    });
    return mapped.length > 0 ? mapped : null;
  }

  async function handleSaveAndLoadLiveSheet(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const cleanUrl = liveSheetUrlInput.trim();
    if (!cleanUrl) return;
    setSavingSheetLink(true);
    setLiveSheetError('');
    setLiveSheetNotice('');
    try {
      await onSaveLinkedSheet(cleanUrl, liveSheetNameInput.trim() || 'Master Google Sheet');
      setEditingLiveSheet(false);
      await handleRefreshLiveSheet(cleanUrl);
    } catch (err) {
      setLiveSheetError(err instanceof Error ? err.message : 'Failed to save sheet link');
    } finally {
      setSavingSheetLink(false);
    }
  }

  async function handleRefreshLiveSheet(overrideUrl?: string) {
    const targetUrl = (overrideUrl || liveSheetUrlInput || linkedSheetUrl || '').trim();
    if (!targetUrl) return;
    setRefreshingLiveSheet(true);
    setLiveSheetError('');
    setLiveSheetNotice('');
    try {
      const resp = await fetch('/api/import/google-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to fetch live Google Sheet');

      const csvText = String(data.csvText || '');
      const parsed = heuristicMapCsvZeroAi(csvText);
      if (!parsed || parsed.length === 0) {
        throw new Error(
          'Could not detect a domain/URL column automatically. Check that Row 1 has column headers like Domain or URL.'
        );
      }

      const nowStr = new Date().toLocaleTimeString();
      setLiveSheetSites(parsed);
      setLiveLastSyncedAt(nowStr);
      setViewMode('live_sheet');
      setLiveSheetNotice(
        `Loaded ${parsed.length} live row(s) directly from Google Sheet (0 AI calls, 0 DB writes).`
      );
      try {
        localStorage.setItem(
          `sj_live_sheet_${uid}`,
          JSON.stringify({ rows: parsed, syncedAt: nowStr })
        );
      } catch {
        // Ignore storage quota errors
      }
    } catch (err) {
      setLiveSheetError(err instanceof Error ? err.message : 'Live Google Sheet refresh failed');
    } finally {
      setRefreshingLiveSheet(false);
    }
  }

  const liveDiff = useMemo(() => {
    const existingByDomain = new Map<string, PublisherSite>();
    for (const s of sites) {
      existingByDomain.set(normalizeDomain(s.domain), s);
    }

    const changedOrNewDrafts: Array<Partial<PublisherSite>> = [];
    let newCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;

    for (const row of liveSheetSites) {
      const dom = normalizeDomain(row.domain || row.url || '');
      if (!dom) continue;
      const prev = existingByDomain.get(dom);
      if (!prev) {
        newCount++;
        changedOrNewDrafts.push(row);
      } else {
        const gpChanged = Number(row.guestPostPrice || 0) !== Number(prev.guestPostPrice || 0);
        const liChanged =
          Number(row.linkInsertionPrice || 0) !== Number(prev.linkInsertionPrice || 0);
        const drChanged = Number(row.dr || 0) > 0 && Number(row.dr) !== Number(prev.dr || 0);
        const daChanged = Number(row.da || 0) > 0 && Number(row.da) !== Number(prev.da || 0);
        const nicheChanged =
          Boolean(row.niche && row.niche !== 'General') && row.niche !== prev.niche;
        if (gpChanged || liChanged || drChanged || daChanged || nicheChanged) {
          updatedCount++;
          changedOrNewDrafts.push({ ...row, id: prev.id });
        } else {
          unchangedCount++;
        }
      }
    }
    return { newCount, updatedCount, unchangedCount, changedOrNewDrafts };
  }, [liveSheetSites, sites]);

  async function handleSyncChangesOnly() {
    if (liveDiff.changedOrNewDrafts.length === 0) return;
    setSyncingDiff(true);
    setLiveSheetError('');
    setLiveSheetNotice('');
    try {
      const count = await onBulkImport(liveDiff.changedOrNewDrafts);
      setLiveSheetNotice(
        `Saved ${count} new/updated site(s) to Master Inventory (skipped ${liveDiff.unchangedCount} unchanged rows to save database quota).`
      );
      setViewMode('saved');
    } catch (err) {
      setLiveSheetError(err instanceof Error ? err.message : 'Failed to sync changes');
    } finally {
      setSyncingDiff(false);
    }
  }

  const duplicateReport = useMemo(() => {
    const groups = new Map<string, PublisherSite[]>();
    for (const s of sites) {
      const norm = normalizeDomain(s.domain || s.url || '');
      if (!norm) continue;
      const list = groups.get(norm) || [];
      list.push(s);
      groups.set(norm, list);
    }
    const duplicateDomains: string[] = [];
    const duplicateIdsToDelete: string[] = [];
    const scoreSite = (s: PublisherSite) =>
      (Number(s.guestPostPrice) > 0 ? 100 : 0) +
      (Number(s.linkInsertionPrice) > 0 ? 40 : 0) +
      (Number(s.dr) || 0) +
      (Number(s.da) || 0) +
      (s.editorialNotes?.trim() ? 20 : 0) +
      (s.niche && s.niche !== 'General' ? 10 : 0);

    for (const [dom, list] of groups.entries()) {
      if (list.length <= 1) continue;
      duplicateDomains.push(dom);
      const sorted = [...list].sort((a, b) => scoreSite(b) - scoreSite(a));
      for (let i = 1; i < sorted.length; i++) {
        duplicateIdsToDelete.push(sorted[i].id);
      }
    }
    return { duplicateDomains, duplicateIdsToDelete };
  }, [sites]);

  async function handleRemoveInventoryDuplicates() {
    if (!onRemoveDuplicateSites || duplicateReport.duplicateIdsToDelete.length === 0) return;
    setCleaningDuplicates(true);
    setDupNotice('');
    try {
      const removed = await onRemoveDuplicateSites(duplicateReport.duplicateIdsToDelete);
      setDupNotice(`Removed ${removed} duplicate website(s) from Master Inventory.`);
    } finally {
      setCleaningDuplicates(false);
    }
  }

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

  const filteredLive = useMemo(() => {
    const q = search.trim().toLowerCase();
    return liveSheetSites.filter((s) => {
      const dom = String(s.domain || '').toLowerCase();
      const niche = String(s.niche || '').toLowerCase();
      return !q || dom.includes(q) || niche.includes(q);
    });
  }, [liveSheetSites, search]);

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
      siteType: site.siteType || 'Blog',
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
      const matchedExisting = !editingId
        ? sites.find((s) => normalizeDomain(s.domain || s.url) === cleanDom)
        : undefined;
      await onSaveSite(
        {
          ...form,
          domain: cleanDom,
          url: form.url.trim() || `https://${cleanDom}`,
        },
        editingId || matchedExisting?.id
      );
      setEditorOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function parseTextToPreview(inputText: string) {
    setParsingAi(true);
    setAiError('');
    try {
      const directCsv = parseSmartCsvInventory(inputText);
      if (directCsv && directCsv.length > 0) {
        setParsedPreview(directCsv);
        return;
      }

      const rows = parseCsvRows(inputText);
      if (rows.length >= 2 && rows[0].length >= 2) {
        const mapResp = await fetch('/api/ai/map-csv', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(syncToken ? { 'x-sync-token': syncToken } : {}),
          },
          body: JSON.stringify({
            headers: rows[0],
            sampleRows: rows.slice(1, 6),
          }),
        });
        const mapData = await mapResp.json();
        if (mapResp.ok && typeof mapData?.urlCol === 'number' && mapData.urlCol >= 0) {
          const mapped = applyColumnMappingToRows(rows, mapData as CsvColumnMapping);
          if (mapped.length > 0) {
            setParsedPreview(mapped);
            return;
          }
        }
      }

      const resp = await fetch('/api/ai/parse-sites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(syncToken ? { 'x-sync-token': syncToken } : {}),
        },
        body: JSON.stringify({ rawText: inputText }),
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

  async function handleAiParse() {
    await parseTextToPreview(rawPaste);
  }

  async function handleFetchGoogleSheet() {
    if (!sheetUrl.trim()) return;
    setFetchingSheet(true);
    setAiError('');
    try {
      const resp = await fetch('/api/import/google-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: sheetUrl.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to fetch Google Sheet');
      const csvText = String(data.csvText || '');
      setRawPaste(csvText);
      await parseTextToPreview(csvText);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Google Sheet fetch failed');
    } finally {
      setFetchingSheet(false);
    }
  }

  async function handleEnrichPreviewWithAi() {
    if (parsedPreview.length === 0) return;
    setEnriching(true);
    setAiError('');
    try {
      const next = [...parsedPreview];
      for (let i = 0; i < next.length; i += 20) {
        const chunk = next.slice(i, i + 20);
        const resp = await fetch('/api/ai/enrich-sites', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(syncToken ? { 'x-sync-token': syncToken } : {}),
          },
          body: JSON.stringify({ sites: chunk }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'AI enrichment failed');
        const mapByDom = new Map<string, Record<string, string>>();
        for (const item of data.enriched || []) {
          mapByDom.set(normalizeDomain(item.domain || ''), item);
        }
        for (let j = i; j < i + chunk.length; j++) {
          const dom = normalizeDomain(next[j].domain || next[j].url || '');
          const hit = mapByDom.get(dom);
          if (hit) {
            next[j] = {
              ...next[j],
              niche: next[j].niche && next[j].niche !== 'General' ? next[j].niche : hit.niche || 'General',
              country: next[j].country && next[j].country !== 'US' ? next[j].country : hit.country || 'US',
              language: next[j].language || hit.language || 'English',
              linkType: next[j].linkType || hit.linkType || 'Dofollow',
              editorialNotes: next[j].editorialNotes || hit.editorialNotes || '',
            };
          }
        }
      }
      setParsedPreview(next);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI enrichment failed');
    } finally {
      setEnriching(false);
    }
  }

  async function handleEnrichIncompleteInventory() {
    const candidates = sites.filter((s) => !s.editorialNotes || s.niche === 'General').slice(0, 20);
    if (candidates.length === 0) return;
    setEnriching(true);
    setAiError('');
    try {
      const resp = await fetch('/api/ai/enrich-sites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(syncToken ? { 'x-sync-token': syncToken } : {}),
        },
        body: JSON.stringify({ sites: candidates }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI enrichment failed');
      const mapByDom = new Map<string, Record<string, string>>();
      for (const item of data.enriched || []) {
        mapByDom.set(normalizeDomain(item.domain || ''), item);
      }
      for (const s of candidates) {
        const hit = mapByDom.get(normalizeDomain(s.domain));
        if (!hit) continue;
        await onSaveSite(
          {
            domain: s.domain,
            url: s.url,
            niche: s.niche === 'General' ? hit.niche || s.niche : s.niche,
            language: s.language || hit.language || 'English',
            country: s.country || hit.country || 'US',
            guestPostPrice: s.guestPostPrice,
            linkInsertionPrice: s.linkInsertionPrice,
            currency: s.currency,
            da: s.da,
            dr: s.dr,
            traffic: s.traffic,
            turnaroundDays: s.turnaroundDays,
            linkType: s.linkType || hit.linkType || 'Dofollow',
            siteType: s.siteType || 'Blog',
            editorialNotes: s.editorialNotes || hit.editorialNotes || '',
            samplePostUrl: s.samplePostUrl,
          },
          s.id
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI enrichment failed');
    } finally {
      setEnriching(false);
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const txt = String(reader.result || '');
      setRawPaste(txt);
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
      setSheetUrl('');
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
        headers: {
          'Content-Type': 'application/json',
          ...(syncToken ? { 'x-sync-token': syncToken } : {}),
        },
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
          {sites.some((s) => !s.editorialNotes || s.niche === 'General') && (
            <button
              type="button"
              onClick={handleEnrichIncompleteInventory}
              disabled={enriching}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-40 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {enriching ? 'Researching...' : 'AI Fill Missing Info'}
            </button>
          )}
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
              const target =
                selectedSiteIds.size > 0
                  ? sites.filter((s) => selectedSiteIds.has(s.id))
                  : filtered;
              const gpnRule = (platforms || []).find((p) =>
                isGuestPostNowPlatform(p.slug || p.name)
              );
              const { exportedCount, fileCount, markupPercent, flatMarkup, usedGlobal } =
                exportGuestPostNowFromSites(target, gpnRule, globalPricingRule);
              const marginLabel = usedGlobal
                ? 'General Pricing Rules'
                : gpnRule?.customPricingRule?.mode === 'tiered'
                  ? 'Custom Value Slabs'
                  : flatMarkup
                    ? `Custom +${markupPercent}% / +$${flatMarkup}`
                    : `Custom +${markupPercent}%`;
              setDupNotice(
                exportedCount > 0
                  ? `Exported ${exportedCount} site(s) in exact GuestPostNow template (${fileCount} CSV file${fileCount > 1 ? 's' : ''}, ${marginLabel} applied).`
                  : 'No eligible sites with a valid domain and Guest Post price to export.'
              );
            }}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-40 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            GuestPostNow CSV{selectedSiteIds.size > 0 ? ` (${selectedSiteIds.size})` : ''}
          </button>
          {sites.length > 0 && onRemoveDuplicateSites && (
            <button
              type="button"
              onClick={() =>
                setConfirmDelete({
                  ids: sites.map((s) => s.id),
                  label: `ALL ${sites.length} website(s)`,
                })
              }
              disabled={bulkDeleting}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-40 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete All ({sites.length})
            </button>
          )}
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
            CSV / Sheet / AI Import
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

      {/* Persistent Connected Google Sheet Card (Zero Gemini / Diff-Only DB Writes) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Connected Google Sheet (Live View · 0 AI Credits)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Link your main Google Sheet once to open it directly, browse live changes without spending Gemini or Firestore reads, and save only new or edited prices.
              </p>
            </div>
          </div>

          {linkedSheetUrl && !editingLiveSheet && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={linkedSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                Open Sheet <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={() => handleRefreshLiveSheet()}
                disabled={refreshingLiveSheet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingLiveSheet ? 'animate-spin' : ''}`}
                />
                {refreshingLiveSheet ? 'Loading Sheet...' : 'Refresh Live Sheet'}
              </button>
              <button
                type="button"
                onClick={() => setEditingLiveSheet(true)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Change Link
              </button>
            </div>
          )}
        </div>

        {editingLiveSheet ? (
          <form onSubmit={handleSaveAndLoadLiveSheet} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={liveSheetNameInput}
              onChange={(e) => setLiveSheetNameInput(e.target.value)}
              placeholder="Sheet Name (e.g. Master Sites)"
              className="w-44 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-600"
            />
            <div className="relative flex-1 min-w-[240px]">
              <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                required
                value={liveSheetUrlInput}
                onChange={(e) => setLiveSheetUrlInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/.../edit#gid=0"
                className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              disabled={savingSheetLink || !liveSheetUrlInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              {savingSheetLink ? 'Connecting...' : 'Connect & Load Live'}
            </button>
            {linkedSheetUrl && (
              <button
                type="button"
                onClick={() => setEditingLiveSheet(false)}
                className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            )}
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
            <div className="text-slate-600 truncate max-w-2xl">
              <span className="font-semibold text-slate-900">{linkedSheetName || 'Master Google Sheet'}</span>
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-mono text-slate-500">{linkedSheetUrl}</span>
              {liveLastSyncedAt && (
                <>
                  <span className="mx-2 text-slate-300">·</span>
                  <span>Last loaded {liveLastSyncedAt}</span>
                </>
              )}
            </div>

            {liveSheetSites.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setViewMode('saved')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      viewMode === 'saved'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Saved Inventory ({sites.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('live_sheet')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      viewMode === 'live_sheet'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Live Sheet ({liveSheetSites.length})
                  </button>
                </div>

                {liveDiff.changedOrNewDrafts.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSyncChangesOnly}
                    disabled={syncingDiff}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    {syncingDiff
                      ? 'Saving...'
                      : `Save ${liveDiff.newCount} New + ${liveDiff.updatedCount} Updated`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {liveSheetError && <div className="text-xs text-red-600">{liveSheetError}</div>}
        {liveSheetNotice && <div className="text-xs text-emerald-700 font-medium">{liveSheetNotice}</div>}
      </div>

      {/* Duplicate Inventory Detector & Cleaner Banner */}
      {duplicateReport.duplicateIdsToDelete.length > 0 && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
          <div>
            <strong>
              {duplicateReport.duplicateIdsToDelete.length} duplicate entry/entries found
            </strong>{' '}
            across {duplicateReport.duplicateDomains.length} domain(s) (e.g.{' '}
            <span className="font-mono">
              {duplicateReport.duplicateDomains.slice(0, 4).join(', ')}
            </span>
            {duplicateReport.duplicateDomains.length > 4 ? '...' : ''}). Keeping the best priced record per domain.
          </div>
          {onRemoveDuplicateSites && (
            <button
              type="button"
              onClick={() => void handleRemoveInventoryDuplicates()}
              disabled={cleaningDuplicates}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {cleaningDuplicates
                ? 'Removing...'
                : `Remove ${duplicateReport.duplicateIdsToDelete.length} Duplicate(s)`}
            </button>
          )}
        </div>
      )}

      {dupNotice && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center justify-between">
          <span>{dupNotice}</span>
          <button
            type="button"
            onClick={() => setDupNotice('')}
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {lastDeletedDomain && onRemoveDomainFromPlatforms && (
        <div className="px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            Removed <strong className="font-mono">{lastDeletedDomain}</strong> from Master Inventory.
            Want to also clear it from saved Platform Listed records?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={clearingDomain}
              onClick={async () => {
                setClearingDomain(true);
                try {
                  const removed = await onRemoveDomainFromPlatforms(lastDeletedDomain);
                  setDupNotice(
                    removed > 0
                      ? `Cleared ${lastDeletedDomain} from ${removed} platform listed record(s).`
                      : `${lastDeletedDomain} had no saved platform listed records.`
                  );
                  setLastDeletedDomain('');
                } finally {
                  setClearingDomain(false);
                }
              }}
              className="px-2.5 py-1 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 disabled:opacity-50"
            >
              {clearingDomain ? 'Clearing...' : 'Also Clear From Platform Lists'}
            </button>
            <button
              type="button"
              onClick={() => setLastDeletedDomain('')}
              className="text-amber-700 hover:text-amber-950"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {viewMode === 'live_sheet' && liveSheetSites.length > 0 ? (
          <div className="overflow-x-auto">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Showing live Google Sheet rows in memory (0 Firestore reads).{' '}
                <strong>{liveDiff.newCount}</strong> new, <strong>{liveDiff.updatedCount}</strong> price/metric updates,{' '}
                <strong>{liveDiff.unchangedCount}</strong> unchanged.
              </span>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Domain</th>
                  <th className="py-2.5 px-4">Niche &amp; Locale</th>
                  <th className="py-2.5 px-4 text-right">GP Price</th>
                  <th className="py-2.5 px-4 text-right">LI Price</th>
                  <th className="py-2.5 px-4 text-right">DA / DR</th>
                  <th className="py-2.5 px-4 text-right">Traffic</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredLive.map((row, idx) => (
                  <tr key={`${row.domain}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {row.domain}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[220px]">
                        {row.linkType || 'Dofollow'} · {row.url}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">
                      <div>{row.niche || 'General'}</div>
                      <div className="text-slate-500">
                        {row.language || 'English'} · {row.country || 'US'}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                      {row.currency || 'USD'} {row.guestPostPrice || 0}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {row.currency || 'USD'} {row.linkInsertionPrice || 0}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {row.da || 0} / {row.dr || 0}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {Number(row.traffic || 0).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : loading ? (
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
            {selectedSiteIds.size > 0 && onRemoveDuplicateSites && (
              <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
                <span>
                  <strong>{selectedSiteIds.size}</strong> website(s) selected
                  {selectedSiteIds.size < filtered.length && (
                    <button
                      type="button"
                      onClick={() => setSelectedSiteIds(new Set(filtered.map((s) => s.id)))}
                      className="ml-2 underline text-red-700 hover:text-red-950 font-medium"
                    >
                      Select all {filtered.length} visible
                    </button>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSiteIds(new Set())}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    Clear Selection
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => {
                      const ids = Array.from(selectedSiteIds).filter((id) =>
                        sites.some((s) => s.id === id)
                      );
                      if (ids.length === 0) return;
                      setConfirmDelete({
                        ids,
                        label: `${ids.length} selected website(s)`,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Selected ({selectedSiteIds.size})
                  </button>
                </div>
              </div>
            )}
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all visible websites"
                      checked={
                        filtered.length > 0 &&
                        filtered.every((s) => selectedSiteIds.has(s.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedSiteIds(new Set(filtered.map((s) => s.id)));
                        } else {
                          setSelectedSiteIds((prev) => {
                            const next = new Set(prev);
                            filtered.forEach((s) => next.delete(s.id));
                            return next;
                          });
                        }
                      }}
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-500 cursor-pointer"
                    />
                  </th>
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
                {filtered.map((site) => {
                  const isChecked = selectedSiteIds.has(site.id);
                  return (
                  <tr
                    key={site.id}
                    className={`${isChecked ? 'bg-red-50/50' : 'hover:bg-slate-50/80'} transition-colors`}
                  >
                    <td className="py-2.5 pl-4 pr-2 w-9">
                      <input
                        type="checkbox"
                        aria-label={`Select ${site.domain}`}
                        checked={isChecked}
                        onChange={(e) => {
                          setSelectedSiteIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(site.id);
                            else next.delete(site.id);
                            return next;
                          });
                        }}
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-500 cursor-pointer"
                      />
                    </td>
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
                        onClick={async () => {
                          await onDeleteSite(site.id);
                          setSelectedSiteIds((prev) => {
                            const next = new Set(prev);
                            next.delete(site.id);
                            return next;
                          });
                          setLastDeletedDomain(site.domain);
                        }}
                        aria-label={`Delete ${site.domain}`}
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

      {/* Safe In-App Confirmation Modal for Bulk / Delete All */}
      {confirmDelete && onRemoveDuplicateSites && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Delete {confirmDelete.label}?
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  This permanently removes {confirmDelete.ids.length} website(s) from your Master Inventory. This cannot be undone.
                </p>
              </div>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmDelete(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={async () => {
                  setBulkDeleting(true);
                  try {
                    const removed = await onRemoveDuplicateSites(confirmDelete.ids);
                    setSelectedSiteIds(new Set());
                    setConfirmDelete(null);
                    setDupNotice(`Deleted ${removed} website(s) from Master Inventory.`);
                  } finally {
                    setBulkDeleting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {bulkDeleting ? 'Deleting...' : `Confirm Delete (${confirmDelete.ids.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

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
                <div className="grid grid-cols-3 gap-2">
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
                  <label className="block text-xs font-medium text-slate-700">
                    Site Type
                    <select
                      value={form.siteType || 'Blog'}
                      onChange={(e) => setForm({ ...form, siteType: e.target.value })}
                      className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                    >
                      <option value="Blog">Blog</option>
                      <option value="SaaS">SaaS</option>
                      <option value="News">News / Media</option>
                      <option value="Magazine">Magazine</option>
                      <option value="Business">Business</option>
                      <option value="Ecommerce">Ecommerce</option>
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
              {/* Google Sheets Link Fetch */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Import Directly from Google Sheets URL
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[220px]">
                    <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={sheetUrl}
                      onChange={(e) => setSheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleFetchGoogleSheet}
                    disabled={fetchingSheet || !sheetUrl.trim()}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    {fetchingSheet ? 'Fetching...' : 'Fetch Sheet'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Set Google Sheet share access to &ldquo;Anyone with the link can view&rdquo;. Exact prices and currencies are locked cleanly without rounding errors.
                </p>
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-100">
                  <Upload className="w-3.5 h-3.5" />
                  Load .CSV / .TSV / .TXT File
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
                  {parsingAi ? 'Mapping Sheet...' : 'Parse Sheet / AI'}
                </button>
              </div>

              <textarea
                rows={5}
                value={rawPaste}
                onChange={(e) => setRawPaste(e.target.value)}
                placeholder={'Upload any random CSV/Google Sheet or paste site rows here...\ntechjournal.com, 80, 50, Tech\nhealthdaily.net | $65 guest post | DR 42 | English'}
                className="w-full p-3 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-blue-600"
              />

              {aiError && <p className="text-xs text-red-600">{aiError}</p>}

              {parsedPreview.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Extracted {parsedPreview.length} Unique Sites — Prices Locked
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleEnrichPreviewWithAi}
                        disabled={enriching || parsingAi}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-40"
                      >
                        <Sparkles className="w-3 h-3" />
                        {enriching ? 'Researching...' : 'Auto-Fill Missing Info (AI)'}
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmBulkImport}
                        disabled={parsingAi || enriching}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
                      >
                        Import All {parsedPreview.length} Sites
                      </button>
                    </div>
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
