import {
  AlertTriangle,
  BookmarkCheck,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Globe2,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  fetchCustomFootprints,
  fetchDiscoveredPlatforms,
  removeCustomFootprint,
  removeDiscoveredPlatform,
  saveCustomFootprint,
  saveDiscoveredPlatform,
  saveDiscoveredPlatformsBatch,
  updateDiscoveredPlatformLead,
} from '../services/firestoreService';
import type {
  CustomFootprint,
  DiscoveredPlatformLead,
  DiscoveryLeadStatus,
  PlatformConfig,
  PortalInspectionResult,
  UserIntegrationSecrets,
} from '../types';

interface DiscoverySource {
  url: string;
  title: string;
}

interface RawAiPlatform {
  name: string;
  domain: string;
  url: string;
  signupUrl?: string;
  country: string;
  roles: string[];
  verification: string;
  uploadType: string;
  aiVisibility: string;
  payoutMethods?: string;
  howToAdd: string;
  footprintMatched: string;
  caution?: string;
}

interface PlatformFinderViewProps {
  uid: string;
  syncToken: string;
  platforms: PlatformConfig[];
  secrets: UserIntegrationSecrets;
  onSavePlatform: (
    draft: Omit<
      PlatformConfig,
      'id' | 'ownerId' | 'knownExistingDomainsCount' | 'createdAt' | 'updatedAt'
    >,
    existingId?: string
  ) => Promise<string>;
}

const LEGACY_STORAGE_KEY = 'sj_discovered_platforms_v1';

const COUNTRIES = [
  'Global',
  'United States',
  'United Kingdom',
  'Germany',
  'France',
  'Spain',
  'Italy',
  'Netherlands',
  'Poland',
  'Portugal / Brazil',
  'India',
  'Pakistan',
  'UAE / MENA',
  'Canada',
  'Australia',
  'Japan',
  'Nordics (SE/NO/DK)',
  'Eastern Europe',
];

const REGION_PRESETS: Array<{ label: string; countries: string[] }> = [
  { label: 'EU Core', countries: ['Germany', 'France', 'Spain', 'Netherlands'] },
  { label: 'Tier-1 EN', countries: ['United States', 'United Kingdom', 'Canada', 'Australia'] },
  { label: 'Growth Markets', countries: ['Poland', 'Portugal / Brazil', 'UAE / MENA', 'India'] },
];

const LOCALIZED_FOOTPRINTS: Record<string, string[]> = {
  Germany: [
    '"Webseite hinzufügen" "Backlinks verkaufen"',
    '"Portal eintragen" "Gastbeiträge" Publisher',
    '"Content-Marketing" "Medien eintragen" Marktplatz',
  ],
  Spain: [
    '"añadir tu web" "publicar artículos patrocinados"',
    '"vender enlaces" "registrar blog" plataforma',
    '"alta de medios" "post patrocinado" publisher',
  ],
  France: [
    '"ajouter votre site" "articles sponsorisés" plateforme',
    '"vendre des backlinks" "inscrire son site" éditeur',
    '"soumettre un blog" "netlinking" éditeur',
  ],
  Italy: [
    '"aggiungi il tuo sito" "guest post" piattaforma',
    '"vendere backlink" "iscrivi il tuo blog" editori',
  ],
  Netherlands: [
    '"website toevoegen" "gastblogs verkopen" platform',
    '"linkbuilding platform" "word uitgever"',
  ],
  Poland: [
    '"dodaj swoją stronę" "artykuły sponsorowane" platforma',
    '"sprzedaż linków" "panel wydawcy"',
  ],
  'Portugal / Brazil': [
    '"adicionar seu site" "artigos patrocinados" plataforma',
    '"vender backlinks" "cadastrar blog" publisher',
  ],
  'Nordics (SE/NO/DK)': [
    '"submit your site" OR "lägg till webbplats" "sponsored posts"',
    '"link building platform" (Sweden OR Norway OR Denmark) publisher',
  ],
  'UAE / MENA': [
    '"add your website" "guest post" (UAE OR Dubai OR Arabic) publisher',
    '"submit website" "sponsored article" MENA',
  ],
  Japan: [
    '"サイト登録" "寄稿" OR "スポンサー記事" プラットフォーム',
    '"guest post marketplace" Japan publisher',
  ],
  'Eastern Europe': [
    '"add your website" "guest post" (Czech OR Romania OR Bulgaria OR Ukraine)',
    '"become a publisher" "link placement" Europe',
  ],
};

const STATUS_OPTIONS: Array<{ value: DiscoveryLeadStatus; label: string; style: string }> = [
  { value: 'new', label: 'New', style: 'bg-slate-100 text-slate-700 border-slate-200' },
  { value: 'testing', label: 'Testing', style: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'approved', label: 'Approved', style: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 'bulk_ready', label: 'Bulk Ready', style: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { value: 'rejected', label: 'Reject / Low Q', style: 'bg-red-50 text-red-700 border-red-200' },
];

type FreshnessOption = 'any' | 'week' | 'month' | 'year';

function normDomain(d: string): string {
  return String(d || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0];
}

function buildEngineUrl(
  engine: 'google' | 'bing' | 'ddg' | 'brave' | 'yandex',
  query: string,
  freshness: FreshnessOption
): string {
  const q = encodeURIComponent(query);
  if (engine === 'google') {
    const tbs =
      freshness === 'week'
        ? '&tbs=qdr:w'
        : freshness === 'month'
          ? '&tbs=qdr:m'
          : freshness === 'year'
            ? '&tbs=qdr:y'
            : '';
    return `https://www.google.com/search?q=${q}${tbs}`;
  }
  if (engine === 'bing') {
    const filters =
      freshness === 'week'
        ? '&filters=ex1%3a%22ez2%22'
        : freshness === 'month'
          ? '&filters=ex1%3a%22ez3%22'
          : freshness === 'year'
            ? '&filters=ex1%3a%22ez5_20000_20365%22'
            : '';
    return `https://www.bing.com/search?q=${q}${filters}`;
  }
  if (engine === 'ddg') {
    const df = freshness === 'week' ? '&df=w' : freshness === 'month' ? '&df=m' : freshness === 'year' ? '&df=y' : '';
    return `https://duckduckgo.com/?q=${q}${df}`;
  }
  if (engine === 'brave') {
    const tf = freshness === 'week' ? '&tf=pw' : freshness === 'month' ? '&tf=pm' : freshness === 'year' ? '&tf=py' : '';
    return `https://search.brave.com/search?q=${q}${tf}`;
  }
  return `https://yandex.com/search/?text=${q}`;
}

function scoreBadgeClass(score?: number): string {
  if (typeof score !== 'number') return 'bg-slate-50 text-slate-600 border-slate-200';
  if (score >= 70) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (score >= 45) return 'bg-blue-50 text-blue-700 border-blue-200';
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

function verificationBadgeClass(ver: string): string {
  const low = String(ver || '').toLowerCase();
  if (low.includes('no admin') || low.includes('self-serve') || low.includes('instant')) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (low.includes('light') || low.includes('email')) {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function PlatformFinderView({
  uid,
  syncToken,
  platforms,
  secrets,
  onSavePlatform,
}: PlatformFinderViewProps) {
  const [tab, setTab] = useState<'discover' | 'inspector' | 'footprints' | 'pipeline'>('discover');

  // Discovery filters
  const [country, setCountry] = useState('Global');
  const [selectedCountries, setSelectedCountries] = useState<string[]>(['Global']);
  const [discoveryMode, setDiscoveryMode] = useState<
    'hidden' | 'bulk' | 'contributor' | 'new_launches' | 'competitors'
  >('hidden');
  const [roleFocus, setRoleFocus] = useState('any');
  const [verificationFocus, setVerificationFocus] = useState('no_admin');
  const [uploadFocus, setUploadFocus] = useState('any');
  const [freshness, setFreshness] = useState<FreshnessOption>('month');
  const [competitorDomain, setCompetitorDomain] = useState('');
  const [customKeyword, setCustomKeyword] = useState('');

  // Live AI Discovery state
  const [searching, setSearching] = useState(false);
  const [aiResults, setAiResults] = useState<RawAiPlatform[]>([]);
  const [sources, setSources] = useState<DiscoverySource[]>([]);
  const [searchNotes, setSearchNotes] = useState('');
  const [keyUsedLabel, setKeyUsedLabel] = useState('');

  // URL Inspector (0 AI) state
  const [inspectInput, setInspectInput] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectResults, setInspectResults] = useState<PortalInspectionResult[]>([]);
  const [inlineInspectMap, setInlineInspectMap] = useState<Record<string, PortalInspectionResult>>({});
  const [inspectingDomain, setInspectingDomain] = useState('');

  // Cloud pipeline & custom footprints state
  const [leads, setLeads] = useState<DiscoveredPlatformLead[]>([]);
  const [loadingPipeline, setLoadingPipeline] = useState(false);
  const [pipelineSearch, setPipelineSearch] = useState('');
  const [pipelineStatusFilter, setPipelineStatusFilter] = useState<'all' | DiscoveryLeadStatus>('all');
  const [pipelineSort, setPipelineSort] = useState<'newest' | 'opportunity' | 'trust'>('opportunity');
  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null);
  const [leadNoteDraft, setLeadNoteDraft] = useState<Record<string, { notes: string; payout: string; commission: string }>>({});
  const [savingLeadId, setSavingLeadId] = useState('');

  const [customFootprints, setCustomFootprints] = useState<CustomFootprint[]>([]);
  const [newFpLabel, setNewFpLabel] = useState('');
  const [newFpQuery, setNewFpQuery] = useState('');
  const [savingFp, setSavingFp] = useState(false);

  // Common UI state
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedQuery, setCopiedQuery] = useState('');
  const [addingDomain, setAddingDomain] = useState('');

  const existingDomains = useMemo(() => {
    const set = new Set<string>();
    for (const p of platforms) {
      const a = normDomain(p.addSiteUrl);
      const m = normDomain(p.mySitesUrl);
      const s = normDomain(p.name);
      if (a) set.add(a);
      if (m) set.add(m);
      if (s && s.includes('.')) set.add(s);
    }
    return set;
  }, [platforms]);

  // Initial Firestore load + 1-time migration from legacy localStorage
  useEffect(() => {
    if (!uid) return;
    let active = true;
    setLoadingPipeline(true);

    (async () => {
      try {
        const [remoteLeads, remoteFps] = await Promise.all([
          fetchDiscoveredPlatforms(uid),
          fetchCustomFootprints(uid),
        ]);
        if (!active) return;

        let mergedLeads = remoteLeads;
        try {
          const rawLegacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
          if (rawLegacy) {
            const parsed = JSON.parse(rawLegacy) as Array<Record<string, unknown>>;
            if (Array.isArray(parsed) && parsed.length > 0) {
              const remoteDomains = new Set(remoteLeads.map((l) => normDomain(l.domain)));
              const toMigrate = parsed
                .filter((p) => {
                  const d = normDomain(String(p.domain || p.url || ''));
                  return d.length >= 3 && !remoteDomains.has(d);
                })
                .slice(0, 35)
                .map((p) => ({
                  name: String(p.name || p.domain || 'Platform'),
                  domain: normDomain(String(p.domain || p.url || '')),
                  url: String(p.url || `https://${normDomain(String(p.domain || ''))}`),
                  country: String(p.country || 'Global'),
                  roles: Array.isArray(p.roles) ? p.roles.map(String) : ['Publisher'],
                  verification: String(p.verification || 'Unknown'),
                  uploadType: String(p.uploadType || 'Unknown'),
                  aiVisibility: String(p.aiVisibility || 'Medium'),
                  howToAdd: String(p.howToAdd || ''),
                  footprintMatched: String(p.footprintMatched || ''),
                  caution: String(p.caution || ''),
                  status: 'new' as DiscoveryLeadStatus,
                  source: 'ai_search' as const,
                  discoveredAt: String(p.discoveredAt || new Date().toISOString().slice(0, 10)),
                }));
              if (toMigrate.length > 0) {
                const savedMigrated = await saveDiscoveredPlatformsBatch(uid, toMigrate);
                mergedLeads = [...savedMigrated, ...remoteLeads];
              }
            }
            window.localStorage.removeItem(LEGACY_STORAGE_KEY);
          }
        } catch {
          // Ignore localStorage migration issues
        }

        if (active) {
          setLeads(mergedLeads);
          setCustomFootprints(remoteFps);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load cloud pipeline.');
        }
      } finally {
        if (active) setLoadingPipeline(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [uid]);

  function toggleCountryChip(target: string) {
    setSelectedCountries((prev) => {
      if (target === 'Global') return ['Global'];
      const withoutGlobal = prev.filter((c) => c !== 'Global');
      if (withoutGlobal.includes(target)) {
        const next = withoutGlobal.filter((c) => c !== target);
        return next.length > 0 ? next : ['Global'];
      }
      if (withoutGlobal.length >= 4) return withoutGlobal;
      return [...withoutGlobal, target];
    });
    setCountry(target);
  }

  function applyPreset(list: string[]) {
    setSelectedCountries(list.slice(0, 4));
    if (list[0]) setCountry(list[0]);
  }

  const builtInFootprints = useMemo(() => {
    const scope =
      country && country !== 'Global'
        ? `(${country})`
        : '';
    const kw = customKeyword.trim();
    const list: Array<{ label: string; query: string }> = [
      {
        label: 'Add Your Portal / Website',
        query: `("add your portal" OR "add your website" OR "submit your domain") ("guest post" OR "sponsored" OR "publisher") ${scope} ${kw}`.trim(),
      },
      {
        label: 'Webmaster / Publisher Self-Serve',
        query: `("become a publisher" OR "webmaster" OR "list your website") ("earn" OR "sell guest posts" OR "instant") ${scope} ${kw}`.trim(),
      },
      {
        label: 'Author / Contributor Portals',
        query: `("become a contributor" OR "author signup" OR "guest author") ("marketplace" OR "dashboard" OR "submit") ${scope} ${kw}`.trim(),
      },
      {
        label: 'Bulk CSV / Excel Upload Marketplaces',
        query: `("bulk upload" OR "csv template" OR "upload multiple websites") ("guest post" OR "publisher" OR "backlinks") ${scope} ${kw}`.trim(),
      },
      {
        label: 'Link Insertion / Niche Edit Portals',
        query: `("link insertion" OR "niche edit") ("add website" OR "publisher") ("marketplace" OR "portal") ${scope} ${kw}`.trim(),
      },
      {
        label: 'Fast / No-Admin-Gate Mentions',
        query: `("no verification" OR "without verification" OR "instant approval") ("add website" OR "guest post" OR "sell links") ${scope} ${kw}`.trim(),
      },
      {
        label: 'New / Underrated Marketplace Launches',
        query: `("new guest post marketplace" OR "launched" "guest post" OR "publisher portal") ("2025" OR "2026") ${scope} ${kw}`.trim(),
      },
    ];

    const comp = normDomain(competitorDomain);
    if (comp) {
      list.unshift(
        {
          label: `Competitors & Alternatives to ${comp}`,
          query: `("${comp}" alternatives OR "like ${comp}" OR "similar to ${comp}") ("publisher" OR "sell guest posts" OR "marketplace")`,
        },
        {
          label: `Hidden Portals Mentioned With ${comp}`,
          query: `"${comp}" ("add website" OR "bulk upload" OR "publisher") -site:${comp}`,
        }
      );
    }

    const localized = LOCALIZED_FOOTPRINTS[country];
    if (localized) {
      localized.forEach((q, idx) => {
        list.push({ label: `${country} Local Footprint #${idx + 1}`, query: q });
      });
    }
    return list;
  }, [country, customKeyword, competitorDomain]);

  const filteredLeads = useMemo(() => {
    const q = pipelineSearch.trim().toLowerCase();
    const list = leads.filter((l) => {
      if (pipelineStatusFilter !== 'all' && l.status !== pipelineStatusFilter) return false;
      if (!q) return true;
      return (
        l.name.toLowerCase().includes(q) ||
        l.domain.toLowerCase().includes(q) ||
        l.country.toLowerCase().includes(q) ||
        l.verification.toLowerCase().includes(q) ||
        (l.payoutMethods || '').toLowerCase().includes(q) ||
        (l.notes || '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (pipelineSort === 'opportunity') {
        return (b.opportunityScore ?? 0) - (a.opportunityScore ?? 0);
      }
      if (pipelineSort === 'trust') {
        return (b.trustScore ?? 0) - (a.trustScore ?? 0);
      }
      return String(b.discoveredAt || '').localeCompare(String(a.discoveredAt || ''));
    });
  }, [leads, pipelineSearch, pipelineStatusFilter, pipelineSort]);

  const pipelineCounts = useMemo(() => {
    const counts = { total: leads.length, new: 0, testing: 0, ready: 0, rejected: 0 };
    for (const l of leads) {
      if (l.status === 'new') counts.new += 1;
      else if (l.status === 'testing') counts.testing += 1;
      else if (l.status === 'approved' || l.status === 'bulk_ready') counts.ready += 1;
      else if (l.status === 'rejected') counts.rejected += 1;
    }
    return counts;
  }, [leads]);

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedQuery(text);
    setTimeout(() => setCopiedQuery(''), 1800);
  }

  async function handleDiscover() {
    setSearching(true);
    setError('');
    setNotice('');
    try {
      const excludeDomains = Array.from(
        new Set([...existingDomains, ...leads.map((h) => normDomain(h.domain))])
      );
      const res = await fetch('/api/platforms/discover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-sync-token': syncToken || '',
        },
        body: JSON.stringify({
          country: selectedCountries[0] || country,
          countries: selectedCountries,
          discoveryMode,
          freshness,
          competitorDomain: normDomain(competitorDomain),
          roleFocus,
          verificationFocus,
          uploadFocus,
          customKeyword,
          excludeDomains,
          geminiKeys: secrets.geminiApiKeys || [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not run live platform search.');
        return;
      }

      const found: RawAiPlatform[] = Array.isArray(data.platforms) ? data.platforms : [];
      setAiResults(found);
      setSources(Array.isArray(data.sources) ? data.sources : []);
      setSearchNotes(String(data.searchNotes || ''));
      setKeyUsedLabel(String(data.keyUsedLabel || ''));

      const groundingNotice = String(data.groundingNotice || '').trim();
      if (found.length > 0 && uid) {
        const today = new Date().toISOString().slice(0, 10);
        const saved = await saveDiscoveredPlatformsBatch(
          uid,
          found.map((p) => ({
            name: p.name,
            domain: p.domain,
            url: p.url,
            signupUrl: p.signupUrl || '',
            country: p.country,
            roles: p.roles || ['Publisher'],
            verification: p.verification || 'Unknown',
            uploadType: p.uploadType || 'Unknown',
            aiVisibility: p.aiVisibility || 'Medium',
            payoutMethods: p.payoutMethods || '',
            howToAdd: p.howToAdd || '',
            footprintMatched: p.footprintMatched || '',
            caution: p.caution || '',
            status: 'new' as DiscoveryLeadStatus,
            source: 'ai_search' as const,
            discoveredAt: today,
          }))
        );
        if (saved.length > 0) {
          setLeads((prev) => [...saved, ...prev]);
          setNotice(
            `Found ${found.length} portal(s) and synced ${saved.length} new lead(s) to your Cloud Pipeline.${groundingNotice ? ` ${groundingNotice}` : ''}`
          );
        } else if (groundingNotice) {
          setNotice(groundingNotice);
        }
      } else if (groundingNotice) {
        setNotice(groundingNotice);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error during discovery.');
    } finally {
      setSearching(false);
    }
  }

  async function handleBatchInspect() {
    const rawLines = inspectInput
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawLines.length === 0) {
      setError('Paste at least 1 URL (up to 8 URLs, one per line).');
      return;
    }
    setInspecting(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/platforms/inspect-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: rawLines.slice(0, 8) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not inspect URLs.');
        return;
      }
      const list: PortalInspectionResult[] = Array.isArray(data.results) ? data.results : [];
      setInspectResults(list);
      setNotice(`Inspected ${list.length} portal(s) live — ranked by Opportunity Score (0 AI credits used).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inspection request failed.');
    } finally {
      setInspecting(false);
    }
  }

  async function handleInlineInspect(targetUrl: string, domain: string) {
    setInspectingDomain(domain);
    setError('');
    try {
      const res = await fetch('/api/platforms/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.result) {
        setError(data.error || 'Could not inspect URL.');
        return;
      }
      const r: PortalInspectionResult = data.result;
      setInlineInspectMap((prev) => ({ ...prev, [normDomain(domain)]: r }));

      // Also enrich matching cloud pipeline lead if present
      const existingLead = leads.find((l) => normDomain(l.domain) === normDomain(domain));
      if (existingLead && uid) {
        const aiBotsAllowed = r.aiBots.length > 0 ? r.aiBots.filter((b) => b.allowed).length >= 3 : undefined;
        const saved = await saveDiscoveredPlatform(
          uid,
          {
            name: existingLead.name,
            domain: existingLead.domain,
            url: r.finalUrl || existingLead.url,
            signupUrl: r.signupLinks[0]?.url || existingLead.signupUrl || '',
            country: existingLead.country,
            roles: r.rolesDetected.length > 0 ? r.rolesDetected : existingLead.roles,
            verification: r.reachable ? r.verificationLabel : existingLead.verification,
            uploadType: r.bulkUploadSupported ? 'Bulk CSV/XLSX' : existingLead.uploadType,
            aiVisibility: r.aiVisibility,
            aiBotsAllowed,
            howToAdd: r.signupLinks[0]?.url
              ? `Detected signup/add page: ${r.signupLinks[0].url}`
              : existingLead.howToAdd,
            footprintMatched: existingLead.footprintMatched,
            caution: r.warnings.join('; ').slice(0, 380) || existingLead.caution || '',
            status:
              existingLead.status === 'new' && r.bulkUploadSupported
                ? 'bulk_ready'
                : existingLead.status,
            trustScore: r.trustScore,
            opportunityScore: r.opportunityScore,
            payoutMethods: r.payoutMethods.join(', ') || existingLead.payoutMethods || '',
            commissionNote: r.commissionNote || existingLead.commissionNote || '',
            notes: existingLead.notes || '',
            source: existingLead.source,
            discoveredAt: existingLead.discoveredAt,
          },
          existingLead.id
        );
        setLeads((prev) => prev.map((l) => (l.id === saved.id ? saved : l)));
      }
      setNotice(`Live verified ${domain}: Trust ${r.trustScore}/100 · Opportunity ${r.opportunityScore}/100.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Live verification failed.');
    } finally {
      setInspectingDomain('');
    }
  }

  async function saveInspectionToPipeline(r: PortalInspectionResult) {
    if (!uid || !r.domain) return;
    setError('');
    try {
      const existing = leads.find((l) => normDomain(l.domain) === normDomain(r.domain));
      const aiBotsAllowed =
        r.aiBots.length > 0 ? r.aiBots.filter((b) => b.allowed).length >= 3 : undefined;
      const saved = await saveDiscoveredPlatform(
        uid,
        {
          name: (r.title || r.domain).slice(0, 100),
          domain: r.domain,
          url: r.finalUrl || r.inputUrl,
          signupUrl: r.signupLinks[0]?.url || '',
          country: country || 'Global',
          roles: r.rolesDetected.length > 0 ? r.rolesDetected : ['Publisher'],
          verification: r.verificationLabel,
          uploadType: r.bulkUploadSupported ? 'Bulk CSV/XLSX' : 'Single / Unknown',
          aiVisibility: r.aiVisibility,
          aiBotsAllowed,
          howToAdd: r.signupLinks[0]?.url
            ? `Open ${r.signupLinks[0].url}`
            : 'Check main navigation for Publisher / Add Site',
          footprintMatched: r.bulkSignals[0] || r.verificationSignals[0] || 'URL Inspector',
          caution: r.warnings.join('; ').slice(0, 380),
          status: existing?.status || (r.bulkUploadSupported ? 'bulk_ready' : 'new'),
          trustScore: r.trustScore,
          opportunityScore: r.opportunityScore,
          payoutMethods: r.payoutMethods.join(', '),
          commissionNote: r.commissionNote,
          notes: existing?.notes || '',
          source: 'inspector',
          discoveredAt: new Date().toISOString().slice(0, 10),
        },
        existing?.id
      );
      setLeads((prev) => {
        const idx = prev.findIndex((l) => l.id === saved.id);
        if (idx >= 0) return prev.map((l) => (l.id === saved.id ? saved : l));
        return [saved, ...prev];
      });
      setNotice(`Saved "${saved.domain}" to Cloud Pipeline.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save lead.');
    }
  }

  async function handleAddPlatform(item: {
    name: string;
    domain: string;
    url: string;
    signupUrl?: string;
    country: string;
    roles: string[];
    verification: string;
    uploadType: string;
    howToAdd?: string;
  }) {
    setAddingDomain(item.domain);
    setNotice('');
    setError('');
    try {
      const slug =
        item.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 48) || normDomain(item.domain).replace(/\./g, '-');
      const targetAddUrl = item.signupUrl && /^https?:\/\//i.test(item.signupUrl) ? item.signupUrl : item.url;
      await onSavePlatform({
        slug,
        name: item.name.slice(0, 95),
        mode: item.uploadType.toLowerCase().includes('bulk') ? 'csv_extension' : 'extension',
        duplicatePolicy: 'skip_existing',
        priceMarkupPercent: 0,
        priceFlatMarkup: 0,
        addSiteUrl: targetAddUrl,
        mySitesUrl: `https://${normDomain(item.domain)}`,
        browserProfile: 'Chrome Profile 1',
        autoSaveEnabled: false,
        delaySeconds: 4,
        selectors: {
          urlInput: '',
          gpPriceInput: '',
          liPriceInput: '',
          nicheInput: '',
          languageInput: '',
          notesInput: '',
          submitButton: '',
          existingDomainRow: '',
        },
        setupNotes: [
          `Found via Platform Finder (${item.country}).`,
          `Roles: ${item.roles.join(', ')}.`,
          `Verification: ${item.verification}.`,
          `Upload: ${item.uploadType}.`,
          item.howToAdd ? `How to add: ${item.howToAdd}` : '',
        ]
          .filter(Boolean)
          .join(' ')
          .slice(0, 950),
        automationSteps: [],
      });
      setNotice(`Added "${item.name}" to Platforms & Rules (auto-save paused until steps are recorded).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save platform.');
    } finally {
      setAddingDomain('');
    }
  }

  async function handleStatusChange(lead: DiscoveredPlatformLead, nextStatus: DiscoveryLeadStatus) {
    setSavingLeadId(lead.id);
    try {
      const updated = await updateDiscoveredPlatformLead(uid, lead, { status: nextStatus });
      setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setSavingLeadId('');
    }
  }

  async function handleSaveLeadMeta(lead: DiscoveredPlatformLead) {
    const draft = leadNoteDraft[lead.id] ?? {
      notes: lead.notes || '',
      payout: lead.payoutMethods || '',
      commission: lead.commissionNote || '',
    };
    setSavingLeadId(lead.id);
    try {
      const updated = await updateDiscoveredPlatformLead(uid, lead, {
        notes: draft.notes,
        payoutMethods: draft.payout,
        commissionNote: draft.commission,
      });
      setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setNotice(`Updated notes/payout details for ${lead.domain}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save notes.');
    } finally {
      setSavingLeadId('');
    }
  }

  async function handleDeleteLead(lead: DiscoveredPlatformLead) {
    try {
      await removeDiscoveredPlatform(uid, lead.id);
      setLeads((prev) => prev.filter((l) => l.id !== lead.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove lead.');
    }
  }

  async function handleSaveCustomFootprint() {
    if (!newFpQuery.trim()) return;
    setSavingFp(true);
    setError('');
    try {
      const saved = await saveCustomFootprint(uid, {
        label: newFpLabel.trim() || 'Custom Footprint',
        query: newFpQuery.trim(),
        country,
      });
      setCustomFootprints((prev) => [saved, ...prev]);
      setNewFpLabel('');
      setNewFpQuery('');
      setNotice('Saved custom footprint to your cloud library.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save footprint.');
    } finally {
      setSavingFp(false);
    }
  }

  async function handleDeleteCustomFootprint(id: string) {
    try {
      await removeCustomFootprint(uid, id);
      setCustomFootprints((prev) => prev.filter((f) => f.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete footprint.');
    }
  }

  function handleExportCsv() {
    const headers = [
      'Name',
      'Domain',
      'URL',
      'Signup URL',
      'Country',
      'Status',
      'Roles',
      'Verification',
      'Upload Type',
      'AI Visibility',
      'Trust Score',
      'Opportunity Score',
      'Payout Methods',
      'Commission',
      'Notes',
      'Discovered Date',
    ];
    const rows = filteredLeads.map((l) => [
      l.name,
      l.domain,
      l.url,
      l.signupUrl || '',
      l.country,
      l.status,
      (l.roles || []).join('; '),
      l.verification,
      l.uploadType,
      l.aiVisibility,
      l.trustScore ?? '',
      l.opportunityScore ?? '',
      l.payoutMethods || '',
      l.commissionNote || '',
      l.notes || '',
      l.discoveredAt,
    ]);
    const csv = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `platform-finder-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function renderEngineButtons(query: string) {
    const engines: Array<{ id: 'google' | 'bing' | 'ddg' | 'brave' | 'yandex'; label: string }> = [
      { id: 'google', label: 'Google' },
      { id: 'bing', label: 'Bing' },
      { id: 'ddg', label: 'DDG' },
      { id: 'brave', label: 'Brave' },
      { id: 'yandex', label: 'Yandex' },
    ];
    return (
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => copyText(query)}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
        >
          {copiedQuery === query ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          {copiedQuery === query ? 'Copied' : 'Copy'}
        </button>
        {engines.map((eng) => (
          <a
            key={eng.id}
            href={buildEngineUrl(eng.id, query, freshness)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100"
          >
            {eng.label}
          </a>
        ))}
      </div>
    );
  }

  function renderInspectionPanel(r: PortalInspectionResult, showSaveBtn = true) {
    const alreadyAdded = existingDomains.has(normDomain(r.domain));
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-slate-900 truncate max-w-md">{r.title || r.domain}</h4>
              <span className="text-xs font-mono text-slate-500">{r.domain}</span>
              <span
                className={`px-1.5 py-0.5 text-[10px] font-mono rounded border ${
                  r.reachable
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {r.reachable ? `HTTP ${r.statusCode} · ${r.responseMs}ms` : 'Offline / Blocked'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <span className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${scoreBadgeClass(r.opportunityScore)}`}>
                Opportunity {r.opportunityScore}/100
              </span>
              <span className={`px-2 py-0.5 text-[11px] font-medium rounded border ${scoreBadgeClass(r.trustScore)}`}>
                Trust {r.trustScore}/100
              </span>
              <span className={`px-2 py-0.5 text-[11px] font-medium rounded border ${verificationBadgeClass(r.verificationLabel)}`}>
                {r.verificationLabel}
              </span>
              <span
                className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                  r.bulkUploadSupported
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {r.bulkUploadSupported ? 'Bulk CSV Detected' : 'No Bulk Mention'}
              </span>
              <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-slate-50 text-slate-700 border-slate-200">
                AI/Web: {r.aiVisibility}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={r.finalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open
            </a>
            {showSaveBtn && (
              <button
                type="button"
                onClick={() => saveInspectionToPipeline(r)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200"
              >
                <BookmarkCheck className="w-3.5 h-3.5" />
                Save to Pipeline
              </button>
            )}
            {alreadyAdded ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
                <Check className="w-3.5 h-3.5" />
                In Platforms
              </span>
            ) : (
              <button
                type="button"
                disabled={!r.domain || addingDomain === r.domain}
                onClick={() =>
                  handleAddPlatform({
                    name: r.title || r.domain,
                    domain: r.domain,
                    url: r.finalUrl,
                    signupUrl: r.signupLinks[0]?.url,
                    country,
                    roles: r.rolesDetected,
                    verification: r.verificationLabel,
                    uploadType: r.bulkUploadSupported ? 'Bulk CSV/XLSX' : 'Single Form',
                    howToAdd: r.signupLinks[0]?.url ? `Signup/Add URL: ${r.signupLinks[0].url}` : '',
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {addingDomain === r.domain ? 'Adding...' : 'Add to Platforms'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-600 pt-1 border-t border-slate-100">
          <div className="space-y-1">
            <div>
              <strong className="text-slate-700">Roles detected:</strong> {r.rolesDetected.join(', ') || 'None'}
            </div>
            <div>
              <strong className="text-slate-700">Payouts:</strong>{' '}
              {r.payoutMethods.length > 0 ? r.payoutMethods.join(', ') : 'Not listed on homepage'}
              {r.commissionNote ? ` · ${r.commissionNote}` : ''}
            </div>
            <div>
              <strong className="text-slate-700">Trust pages:</strong>{' '}
              {r.trustPages.length > 0 ? r.trustPages.join(', ') : 'Minimal'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Bot className="w-3.5 h-3.5 text-slate-500" />
              <strong className="text-slate-700">AI & Search Bots (robots.txt):</strong>
              {r.aiBots.length > 0 ? (
                r.aiBots.map((b) => (
                  <span
                    key={b.bot}
                    className={`px-1.5 py-0.5 text-[10px] font-mono rounded border ${
                      b.allowed
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    {b.bot}: {b.allowed ? 'OK' : 'Blocked'}
                  </span>
                ))
              ) : (
                <span className="text-slate-500">
                  {r.noindexWarning ? 'Meta noindex detected' : 'No restrictive rules found'}
                </span>
              )}
            </div>
          </div>
        </div>

        {r.signupLinks.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-semibold text-slate-700">Detected Add/Signup pages:</span>
            {r.signupLinks.map((lnk) => (
              <a
                key={lnk.url}
                href={lnk.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-0.5 text-blue-700 bg-blue-50 border border-blue-100 rounded hover:bg-blue-100"
              >
                <ExternalLink className="w-3 h-3" />
                {lnk.label}
              </a>
            ))}
          </div>
        )}

        {r.warnings.length > 0 && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2 text-xs">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{r.warnings.join(' · ')}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Mode Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-blue-700" />
              Advanced Platform Finder &amp; Portal Inspector
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              Multi-country AI discovery, live SSRF-safe URL inspector (checks Bulk CSV, verification wording, payouts &amp; AI crawler robots.txt), 5-engine freshness footprints, and cross-device cloud pipeline.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium shrink-0">
            {[
              { id: 'discover', label: 'Live AI Search' },
              { id: 'inspector', label: 'URL Inspector (0 AI)' },
              { id: 'footprints', label: '5-Engine Footprints' },
              { id: 'pipeline', label: `Cloud Pipeline (${leads.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                  tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Shared Controls */}
        {(tab === 'discover' || tab === 'footprints') && (
          <div className="space-y-3 pt-1 border-t border-slate-100">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <label className="text-xs font-medium text-slate-600">
                Primary Country
                <select
                  value={country}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCountry(val);
                    setSelectedCountries(val === 'Global' ? ['Global'] : [val]);
                  }}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-medium text-slate-600">
                Discovery Mode
                <select
                  value={discoveryMode}
                  onChange={(e) => setDiscoveryMode(e.target.value as typeof discoveryMode)}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="hidden">Hidden / Underrated Portals</option>
                  <option value="bulk">Bulk CSV / Excel Focus</option>
                  <option value="contributor">Author / Contributor Focus</option>
                  <option value="new_launches">New Launches (2024–2026)</option>
                  <option value="competitors">Competitor Alternatives</option>
                </select>
              </label>

              <label className="text-xs font-medium text-slate-600">
                Role Option
                <select
                  value={roleFocus}
                  onChange={(e) => setRoleFocus(e.target.value)}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="any">Any (Publisher / Author / Webmaster)</option>
                  <option value="Publisher">Publisher</option>
                  <option value="Webmaster">Webmaster</option>
                  <option value="Author / Contributor">Author / Contributor</option>
                  <option value="Link Insertion / Niche Edit">Link Insertion / Niche Edit</option>
                </select>
              </label>

              <label className="text-xs font-medium text-slate-600">
                Verification Level
                <select
                  value={verificationFocus}
                  onChange={(e) => setVerificationFocus(e.target.value)}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="no_admin">No Admin Gate / Self-Serve First</option>
                  <option value="light">Light / Fast Verification</option>
                  <option value="any">All Verification Types</option>
                </select>
              </label>

              <label className="text-xs font-medium text-slate-600">
                Freshness Filter
                <select
                  value={freshness}
                  onChange={(e) => setFreshness(e.target.value as FreshnessOption)}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="any">Any Time</option>
                  <option value="week">Past Week (Newest)</option>
                  <option value="month">Past Month</option>
                  <option value="year">Past Year</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="text-xs font-medium text-slate-600">
                Upload Style
                <select
                  value={uploadFocus}
                  onChange={(e) => setUploadFocus(e.target.value)}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="any">Bulk CSV &amp; Single</option>
                  <option value="bulk">Bulk CSV / Excel Only</option>
                  <option value="single">Single Site Form</option>
                </select>
              </label>

              <label className="text-xs font-medium text-slate-600">
                Competitor Domain (for similar/clone hunting)
                <input
                  type="text"
                  value={competitorDomain}
                  onChange={(e) => setCompetitorDomain(e.target.value)}
                  placeholder="e.g. linkio.com or guestpostnow.com"
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                />
              </label>

              <label className="text-xs font-medium text-slate-600">
                Extra Keyword / Footprint
                <input
                  type="text"
                  value={customKeyword}
                  onChange={(e) => setCustomKeyword(e.target.value)}
                  placeholder='e.g. "add your portal"'
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                />
              </label>
            </div>

            {tab === 'discover' && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-600 mr-1">Multi-country batch (up to 4):</span>
                  {REGION_PRESETS.map((pr) => (
                    <button
                      key={pr.label}
                      type="button"
                      onClick={() => applyPreset(pr.countries)}
                      className="px-2 py-0.5 font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                    >
                      {pr.label}
                    </button>
                  ))}
                  <span className="text-slate-300 mx-1">|</span>
                  {COUNTRIES.slice(0, 12).map((c) => {
                    const active = selectedCountries.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => toggleCountryChip(c)}
                        className={`px-2 py-0.5 rounded border ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500">
                    Targeting: <strong>{selectedCountries.join(', ')}</strong> · Auto-skips {existingDomains.size} workspace platform(s) &amp; {leads.length} pipeline lead(s).
                  </span>
                  <button
                    type="button"
                    onClick={handleDiscover}
                    disabled={searching}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {searching ? 'Scanning live web...' : 'Find New Platforms Now'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-4 py-3 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl px-4 py-3 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: Live AI Search */}
      {tab === 'discover' && (
        <div className="space-y-4">
          {searchNotes && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
              <span>{searchNotes}</span>
              {keyUsedLabel && (
                <span className="text-[11px] font-mono text-slate-500">Key: {keyUsedLabel}</span>
              )}
            </div>
          )}

          {aiResults.length > 0 ? (
            <div className="grid grid-cols-1 gap-3">
              {aiResults.map((item) => {
                const alreadyAdded = existingDomains.has(normDomain(item.domain));
                const liveCheck = inlineInspectMap[normDomain(item.domain)];
                return (
                  <div key={item.domain} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">{item.name}</h3>
                          <span className="text-xs font-mono text-slate-500">{item.domain}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-slate-50 text-slate-700 border-slate-200">
                            {item.country}
                          </span>
                          <span className={`px-2 py-0.5 text-[11px] font-medium rounded border ${verificationBadgeClass(item.verification)}`}>
                            {item.verification}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-indigo-50 text-indigo-700 border-indigo-200">
                            {item.uploadType}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-slate-50 text-slate-600 border-slate-200">
                            AI/Web: {item.aiVisibility}
                          </span>
                          {item.payoutMethods && (
                            <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                              {item.payoutMethods}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={inspectingDomain === item.domain}
                          onClick={() => handleInlineInspect(item.signupUrl || item.url, item.domain)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${inspectingDomain === item.domain ? 'animate-spin' : ''}`} />
                          {inspectingDomain === item.domain ? 'Verifying...' : 'Live Verify (0 AI)'}
                        </button>
                        <a
                          href={item.signupUrl || item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open
                        </a>
                        {alreadyAdded ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
                            <Check className="w-3.5 h-3.5" />
                            In Platforms
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={addingDomain === item.domain}
                            onClick={() => handleAddPlatform(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {addingDomain === item.domain ? 'Adding...' : 'Add to Platforms'}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1">
                      <div>
                        <strong className="text-slate-700">Roles:</strong> {item.roles.join(', ')}
                        {item.footprintMatched ? ` · Signal: ${item.footprintMatched}` : ''}
                      </div>
                      {item.howToAdd && (
                        <div>
                          <strong className="text-slate-700">How to add site:</strong> {item.howToAdd}
                        </div>
                      )}
                      {item.caution && (
                        <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                          Note: {item.caution}
                        </div>
                      )}
                    </div>

                    {liveCheck && (
                      <div className="pt-2 border-t border-slate-100">
                        {renderInspectionPanel(liveCheck, false)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              {searching
                ? 'Searching Google for real hidden, bulk-ready & regional publisher portals...'
                : 'Select up to 4 countries, choose a discovery mode, and click "Find New Platforms Now" — or switch to URL Inspector / 5-Engine Footprints (0 AI credits).'}
            </div>
          )}

          {sources.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                Verified Search Sources ({sources.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {sources.map((s) => (
                  <a
                    key={s.url}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-blue-700 bg-blue-50 border border-blue-100 rounded-md hover:bg-blue-100 max-w-xs truncate"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span className="truncate">{s.title}</span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Live Batch URL Inspector (0 AI Credits) */}
      {tab === 'inspector' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Paste Portal URLs — Live Auto-Inspector (0 AI Credits)
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Paste 1 to 8 URLs (one per line) from Google, Bing, DuckDuckGo, or Brave. Automatically checks live status, Bulk CSV support, verification wording, payouts/commissions, signup deep links, Trust/Opportunity scores, and AI crawler <code className="text-[11px]">robots.txt</code> access.
              </p>
            </div>
            <textarea
              rows={4}
              value={inspectInput}
              onChange={(e) => setInspectInput(e.target.value)}
              placeholder={'https://example-portal-1.com\nhttps://example-portal-2.de/publisher'}
              className="w-full px-3 py-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Private/internal addresses are blocked automatically for safe server checks.
              </span>
              <button
                type="button"
                disabled={inspecting}
                onClick={handleBatchInspect}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                {inspecting ? 'Inspecting portals...' : 'Inspect & Rank URLs'}
              </button>
            </div>
          </div>

          {inspectResults.length > 0 ? (
            <div className="space-y-3">
              {inspectResults.map((r) => (
                <div key={r.inputUrl}>{renderInspectionPanel(r, true)}</div>
              ))}
            </div>
          ) : (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              Results will appear here ranked from highest Opportunity Score to lowest.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: 5-Engine Freshness Footprints + Custom Library */}
      {tab === 'footprints' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  5-Engine Search Footprints ({country}) — 0 AI Credits
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bing, DuckDuckGo, Brave, and Yandex often surface hidden portals that Google hides. Current freshness filter: <strong>{freshness}</strong>.
                </p>
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {builtInFootprints.map((fp) => (
                <div key={fp.label} className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800">{fp.label}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">{fp.query}</div>
                  </div>
                  {renderEngineButtons(fp.query)}
                </div>
              ))}
            </div>
          </div>

          {/* Saved Custom Footprints (Firestore synced) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Your Saved Custom Footprints ({customFootprints.length}) — Synced to Cloud
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
              <input
                type="text"
                value={newFpLabel}
                onChange={(e) => setNewFpLabel(e.target.value)}
                placeholder="Label (e.g. Bulk EU SaaS Portals)"
                className="md:col-span-3 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
              <input
                type="text"
                value={newFpQuery}
                onChange={(e) => setNewFpQuery(e.target.value)}
                placeholder='Query e.g. "add your portal" "csv" publisher'
                className="md:col-span-7 px-2.5 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                disabled={savingFp || !newFpQuery.trim()}
                onClick={handleSaveCustomFootprint}
                className="md:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
            {customFootprints.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {customFootprints.map((fp) => (
                  <div key={fp.id} className="py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-800">
                        {fp.label}{' '}
                        <span className="font-normal text-slate-400">({fp.country})</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">{fp.query}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderEngineButtons(fp.query)}
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomFootprint(fp.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                        title="Delete footprint"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-400">No custom footprints saved yet.</div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-xs text-slate-600">
            <h3 className="text-sm font-semibold text-slate-900">
              Daily Winning Workflow (Hidden Portals Without Admin Waste)
            </h3>
            <p>
              <strong>Step 1:</strong> Set Freshness to <em>Past Month</em> or <em>Past Week</em> and click <strong>Bing</strong> / <strong>DuckDuckGo</strong> / <strong>Brave</strong> on 2–3 footprints above (or enter a known competitor like <code>linkio.com</code>).
            </p>
            <p>
              <strong>Step 2:</strong> Copy up to 8 promising URLs into <strong>URL Inspector (0 AI)</strong> — it auto-ranks them by Opportunity &amp; Trust score, reveals Bulk CSV hints, payout methods, signup links, and AI bot <code>robots.txt</code> rules.
            </p>
            <p>
              <strong>Step 3:</strong> Save the best ones to <strong>Cloud Pipeline</strong> (or 1-click <strong>Add to Platforms</strong>). If a portal has a Bulk CSV template, use a tailored CSV export; otherwise record up to 50 steps with the Chrome Extension.
            </p>
          </div>
        </div>
      )}

      {/* TAB 4: Cloud Pipeline */}
      {tab === 'pipeline' && (
        <div className="space-y-4">
          {/* Pipeline KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-3">
              <div className="text-[11px] text-slate-500">Total Leads</div>
              <div className="text-lg font-mono font-semibold text-slate-900">{pipelineCounts.total}</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-slate-500">New</div>
              <div className="text-lg font-mono font-semibold text-slate-700">{pipelineCounts.new}</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-slate-500">Testing</div>
              <div className="text-lg font-mono font-semibold text-blue-700">{pipelineCounts.testing}</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-slate-500">Approved / Bulk</div>
              <div className="text-lg font-mono font-semibold text-emerald-700">{pipelineCounts.ready}</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-slate-500">Rejected</div>
              <div className="text-lg font-mono font-semibold text-red-600">{pipelineCounts.rejected}</div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={pipelineSearch}
              onChange={(e) => setPipelineSearch(e.target.value)}
              placeholder="Search name, domain, country, payout, notes..."
              className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
            <select
              value={pipelineStatusFilter}
              onChange={(e) => setPipelineStatusFilter(e.target.value as 'all' | DiscoveryLeadStatus)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="all">All Statuses</option>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={pipelineSort}
              onChange={(e) => setPipelineSort(e.target.value as typeof pipelineSort)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="opportunity">Sort: Opportunity Score</option>
              <option value="trust">Sort: Trust Score</option>
              <option value="newest">Sort: Newest</option>
            </select>
            <button
              type="button"
              disabled={filteredLeads.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          {loadingPipeline ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              Loading cloud pipeline...
            </div>
          ) : filteredLeads.length > 0 ? (
            <div className="space-y-3">
              {filteredLeads.map((lead) => {
                const alreadyAdded = existingDomains.has(normDomain(lead.domain));
                const expanded = expandedLeadId === lead.id;
                const statusMeta = STATUS_OPTIONS.find((s) => s.value === lead.status) || STATUS_OPTIONS[0];
                const draft = leadNoteDraft[lead.id] ?? {
                  notes: lead.notes || '',
                  payout: lead.payoutMethods || '',
                  commission: lead.commissionNote || '',
                };

                return (
                  <div key={lead.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">{lead.name}</h3>
                          <span className="text-xs font-mono text-slate-500">{lead.domain}</span>
                          <span className="text-[10px] text-slate-400">{lead.discoveredAt}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-slate-50 text-slate-700 border-slate-200">
                            {lead.country}
                          </span>
                          <span className={`px-2 py-0.5 text-[11px] font-medium rounded border ${verificationBadgeClass(lead.verification)}`}>
                            {lead.verification}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-indigo-50 text-indigo-700 border-indigo-200">
                            {lead.uploadType}
                          </span>
                          {typeof lead.opportunityScore === 'number' && (
                            <span className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${scoreBadgeClass(lead.opportunityScore)}`}>
                              Opp {lead.opportunityScore}
                            </span>
                          )}
                          {typeof lead.trustScore === 'number' && (
                            <span className={`px-2 py-0.5 text-[11px] font-medium rounded border ${scoreBadgeClass(lead.trustScore)}`}>
                              Trust {lead.trustScore}
                            </span>
                          )}
                          {lead.payoutMethods && (
                            <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                              {lead.payoutMethods}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          value={lead.status}
                          disabled={savingLeadId === lead.id}
                          onChange={(e) => handleStatusChange(lead, e.target.value as DiscoveryLeadStatus)}
                          className={`px-2 py-1.5 text-xs font-medium rounded-lg border ${statusMeta.style}`}
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={inspectingDomain === lead.domain}
                          onClick={() => handleInlineInspect(lead.signupUrl || lead.url, lead.domain)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                          title="Re-check live site, Bulk CSV, and AI bots"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${inspectingDomain === lead.domain ? 'animate-spin' : ''}`} />
                          Check
                        </button>
                        <a
                          href={lead.signupUrl || lead.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open
                        </a>
                        {alreadyAdded ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
                            <Check className="w-3.5 h-3.5" />
                            Added
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={addingDomain === lead.domain}
                            onClick={() => handleAddPlatform(lead)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (expanded) {
                              setExpandedLeadId(null);
                            } else {
                              setExpandedLeadId(lead.id);
                              setLeadNoteDraft((prev) => ({
                                ...prev,
                                [lead.id]: {
                                  notes: lead.notes || '',
                                  payout: lead.payoutMethods || '',
                                  commission: lead.commissionNote || '',
                                },
                              }));
                            }
                          }}
                          className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
                          title="Notes & payout details"
                        >
                          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLead(lead)}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                          title="Remove from pipeline"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {!expanded && (lead.notes || lead.howToAdd) && (
                      <div className="text-xs text-slate-600">
                        {lead.notes ? (
                          <span className="text-slate-700">{lead.notes}</span>
                        ) : (
                          <span>{lead.howToAdd}</span>
                        )}
                      </div>
                    )}

                    {expanded && (
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          <label className="text-[11px] font-medium text-slate-600">
                            Payout Methods
                            <input
                              type="text"
                              value={draft.payout}
                              onChange={(e) =>
                                setLeadNoteDraft((prev) => ({
                                  ...prev,
                                  [lead.id]: { ...draft, payout: e.target.value },
                                }))
                              }
                              placeholder="e.g. PayPal, Wise, Payoneer"
                              className="mt-1 w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                            />
                          </label>
                          <label className="text-[11px] font-medium text-slate-600">
                            Commission / Min Payout
                            <input
                              type="text"
                              value={draft.commission}
                              onChange={(e) =>
                                setLeadNoteDraft((prev) => ({
                                  ...prev,
                                  [lead.id]: { ...draft, commission: e.target.value },
                                }))
                              }
                              placeholder="e.g. Keep 80%, min $50"
                              className="mt-1 w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                            />
                          </label>
                        </div>
                        <label className="block text-[11px] font-medium text-slate-600">
                          Private Notes
                          <textarea
                            rows={2}
                            value={draft.notes}
                            onChange={(e) =>
                              setLeadNoteDraft((prev) => ({
                                ...prev,
                                [lead.id]: { ...draft, notes: e.target.value },
                              }))
                            }
                            placeholder="Approval speed, real buyer activity, bulk CSV quirks..."
                            className="mt-1 w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                          />
                        </label>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={savingLeadId === lead.id}
                            onClick={() => handleSaveLeadMeta(lead)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save Notes
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              No pipeline leads match this filter yet. Run a search or inspect URLs to build your cross-device pipeline.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
