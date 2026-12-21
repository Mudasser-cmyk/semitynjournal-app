import {
  BookmarkCheck,
  Check,
  Copy,
  ExternalLink,
  Globe2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { PlatformConfig, UserIntegrationSecrets } from '../types';

export interface DiscoveredPlatform {
  name: string;
  domain: string;
  url: string;
  country: string;
  roles: string[];
  verification: string;
  uploadType: string;
  aiVisibility: string;
  howToAdd: string;
  footprintMatched: string;
  caution?: string;
  discoveredAt?: string;
}

interface DiscoverySource {
  url: string;
  title: string;
}

interface PlatformFinderViewProps {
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

const STORAGE_KEY = 'sj_discovered_platforms_v1';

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
    '"ajouter votre site" "vente de liens" plateforme',
    '"inscrire un blog" "article sponsorisé" éditeur',
    '"devenir éditeur" netlinking marketplace',
  ],
  Italy: [
    '"aggiungi il tuo sito" "guest post" marketplace',
    '"vendere backlink" "diventa editore" piattaforma',
    '"iscrivi il tuo blog" articoli sponsorizzati',
  ],
  Netherlands: [
    '"website toevoegen" "linkbuilding" platform',
    '"blog aanmelden" "gastblogs" publisher',
  ],
  Poland: [
    '"dodaj stronę" "artykuły sponsorowane" giełda',
    '"zostań wydawcą" "link building" platforma',
  ],
  'Portugal / Brazil': [
    '"adicionar site" "publipost" plataforma publisher',
    '"vender backlinks" "cadastrar blog" marketplace',
  ],
};

function loadSavedHistory(): DiscoveredPlatform[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory(list: DiscoveredPlatform[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 200)));
  } catch {
    // Ignore storage quota errors
  }
}

function normDomain(input?: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0];
}

export function PlatformFinderView({
  syncToken,
  platforms,
  secrets,
  onSavePlatform,
}: PlatformFinderViewProps) {
  const [tab, setTab] = useState<'discover' | 'footprints' | 'history'>('discover');
  const [country, setCountry] = useState('Global');
  const [roleFocus, setRoleFocus] = useState('any');
  const [verificationFocus, setVerificationFocus] = useState('no_admin');
  const [uploadFocus, setUploadFocus] = useState('any');
  const [customKeyword, setCustomKeyword] = useState('');

  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [searchNotes, setSearchNotes] = useState('');
  const [results, setResults] = useState<DiscoveredPlatform[]>([]);
  const [sources, setSources] = useState<DiscoverySource[]>([]);
  const [history, setHistory] = useState<DiscoveredPlatform[]>(() => loadSavedHistory());
  const [addingDomain, setAddingDomain] = useState('');
  const [addedNotice, setAddedNotice] = useState('');
  const [copiedQuery, setCopiedQuery] = useState('');

  const existingDomains = useMemo(() => {
    const set = new Set<string>();
    for (const p of platforms) {
      const a = normDomain(p.addSiteUrl);
      const m = normDomain(p.mySitesUrl);
      const s = normDomain(p.slug);
      if (a) set.add(a);
      if (m) set.add(m);
      if (s && s.includes('.')) set.add(s);
    }
    return set;
  }, [platforms]);

  const footprints = useMemo(() => {
    const countryPart =
      country !== 'Global' ? ` "${country.replace(/\s*\(.*\)/, '')}"` : '';
    const base = [
      {
        label: 'Hidden "Add Your Portal / Website" Marketplaces',
        query: `"add your website" OR "add your portal" "guest post" marketplace${countryPart}`,
      },
      {
        label: 'Submit Domain to Sell Backlinks / Sponsored Posts',
        query: `"submit your domain" OR "list your website" "sell guest posts"${countryPart}`,
      },
      {
        label: 'Author / Contributor Self-Serve Signup',
        query: `("become a contributor" OR "author signup" OR "contributor portal") ("guest post" OR "sponsored post" OR "link insertion")${countryPart}`,
      },
      {
        label: 'Webmaster Monetization Portals',
        query: `("webmaster" OR "for publishers") "earn money" ("guest post" OR "backlinks") -adsy -whitepress${countryPart}`,
      },
      {
        label: 'Bulk CSV / Excel Upload Marketplaces',
        query: `("bulk upload" OR "upload CSV" OR "xlsx") ("add websites" OR "publisher portal") "guest post"${countryPart}`,
      },
      {
        label: 'New / Underrated Link Insertion Platforms',
        query: `"link insertion" OR "niche edits" "publisher" marketplace "sign up" 2025 OR 2026${countryPart}`,
      },
    ];
    const localized = (LOCALIZED_FOOTPRINTS[country] || []).map((q, i) => ({
      label: `${country} Local Footprint #${i + 1}`,
      query: q,
    }));
    return [...localized, ...base];
  }, [country]);

  function copyText(text: string) {
    navigator.clipboard.writeText(text);
    setCopiedQuery(text);
    setTimeout(() => setCopiedQuery(''), 1800);
  }

  async function handleDiscover() {
    setSearching(true);
    setError('');
    setAddedNotice('');
    try {
      const excludeDomains = Array.from(
        new Set([...existingDomains, ...history.map((h) => normDomain(h.domain))])
      );
      const res = await fetch('/api/platforms/discover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-sync-token': syncToken || '',
        },
        body: JSON.stringify({
          country,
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
      const found: DiscoveredPlatform[] = Array.isArray(data.platforms)
        ? data.platforms.map((p: DiscoveredPlatform) => ({
            ...p,
            discoveredAt: new Date().toISOString().slice(0, 10),
          }))
        : [];
      setResults(found);
      setSources(Array.isArray(data.sources) ? data.sources : []);
      setSearchNotes(String(data.searchNotes || ''));

      if (found.length > 0) {
        const mergedMap = new Map<string, DiscoveredPlatform>();
        for (const item of [...found, ...history]) {
          const d = normDomain(item.domain);
          if (d && !mergedMap.has(d)) mergedMap.set(d, item);
        }
        const nextHistory = Array.from(mergedMap.values()).slice(0, 200);
        setHistory(nextHistory);
        saveHistory(nextHistory);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error during discovery.');
    } finally {
      setSearching(false);
    }
  }

  async function handleAddPlatform(item: DiscoveredPlatform) {
    setAddingDomain(item.domain);
    setAddedNotice('');
    try {
      const slug = item.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48) || normDomain(item.domain).replace(/\./g, '-');
      await onSavePlatform({
        slug,
        name: item.name,
        mode: 'extension',
        duplicatePolicy: 'skip_existing',
        priceMarkupPercent: 0,
        priceFlatMarkup: 0,
        addSiteUrl: item.url,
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
          .join(' '),
        automationSteps: [],
      });
      setAddedNotice(`Added "${item.name}" to Platforms & Rules (extension mode, auto-save paused until configured).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save platform.');
    } finally {
      setAddingDomain('');
    }
  }

  function removeFromHistory(domain: string) {
    const next = history.filter((h) => normDomain(h.domain) !== normDomain(domain));
    setHistory(next);
    saveHistory(next);
  }

  function clearHistory() {
    setHistory([]);
    saveHistory([]);
  }

  function renderVerificationBadge(ver: string) {
    const low = ver.toLowerCase();
    if (low.includes('no admin') || low.includes('self-serve') || low.includes('no ')) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (low.includes('light') || low.includes('email')) {
      return 'bg-blue-50 text-blue-700 border-blue-200';
    }
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }

  function renderPlatformCard(item: DiscoveredPlatform, isHistory = false) {
    const alreadyAdded = existingDomains.has(normDomain(item.domain));
    return (
      <div
        key={`${isHistory ? 'h' : 'r'}-${item.domain}`}
        className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{item.name}</h3>
              <span className="text-xs font-mono text-slate-500">{item.domain}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-slate-50 text-slate-700 border-slate-200">
                {item.country}
              </span>
              <span
                className={`px-2 py-0.5 text-[11px] font-medium rounded border ${renderVerificationBadge(
                  item.verification
                )}`}
              >
                {item.verification}
              </span>
              <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-indigo-50 text-indigo-700 border-indigo-200">
                {item.uploadType}
              </span>
              <span className="px-2 py-0.5 text-[11px] font-medium rounded border bg-slate-50 text-slate-600 border-slate-200">
                AI/Web: {item.aiVisibility}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={item.url}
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
            {isHistory && (
              <button
                type="button"
                onClick={() => removeFromHistory(item.domain)}
                title="Remove from seen log"
                className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="text-xs text-slate-600 space-y-1">
          <div>
            <span className="font-semibold text-slate-700">Roles:</span>{' '}
            {item.roles.join(', ')}
            {item.footprintMatched && (
              <>
                {' · '}
                <span className="font-semibold text-slate-700">Signal:</span>{' '}
                {item.footprintMatched}
              </>
            )}
          </div>
          {item.howToAdd && (
            <div>
              <span className="font-semibold text-slate-700">How to add site:</span>{' '}
              {item.howToAdd}
            </div>
          )}
          {item.caution && (
            <div className="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
              Note: {item.caution}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-blue-700" />
              Daily Platform Finder (Hidden, Global &amp; Local Marketplaces)
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              Uses live Google Search grounding to find new guest-post, link-insertion, webmaster, author, and contributor portals by country — automatically skipping platforms you already added or saw before.
            </p>
          </div>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium shrink-0">
            <button
              type="button"
              onClick={() => setTab('discover')}
              className={`px-3 py-1.5 rounded-md ${
                tab === 'discover' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Live AI Search
            </button>
            <button
              type="button"
              onClick={() => setTab('footprints')}
              className={`px-3 py-1.5 rounded-md ${
                tab === 'footprints' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Footprints (0 AI)
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-3 py-1.5 rounded-md ${
                tab === 'history' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Seen Log ({history.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <label className="text-xs font-medium text-slate-600">
            Country / Region
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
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
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-500">
              Auto-skips {existingDomains.size} platform(s) already in your workspace and {history.length} previously seen domain(s).
            </span>
            <button
              type="button"
              onClick={handleDiscover}
              disabled={searching}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {searching ? 'Searching live web...' : 'Find New Platforms Now'}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-4 py-3">
          {error}
        </div>
      )}
      {addedNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl px-4 py-3">
          {addedNotice}
        </div>
      )}

      {/* TAB 1: Live AI Discovery */}
      {tab === 'discover' && (
        <div className="space-y-4">
          {searchNotes && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-600">
              {searchNotes}
            </div>
          )}

          {results.length > 0 ? (
            <div className="grid grid-cols-1 gap-3">
              {results.map((item) => renderPlatformCard(item, false))}
            </div>
          ) : (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              {searching
                ? 'Searching Google for real hidden & regional publisher portals...'
                : 'Pick a country, role, and verification filter above, then click "Find New Platforms Now".'}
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

      {/* TAB 2: Zero-Cost Search Footprints & Daily Guide */}
      {tab === 'footprints' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Exact Search Footprints ({country}) — 0 AI Credits
            </h3>
            <p className="text-xs text-slate-500">
              Click <strong>Open in Google</strong> to find hidden publisher, webmaster, author, and contributor portals directly in Google (updates automatically when you change Country above).
            </p>
            <div className="divide-y divide-slate-100">
              {footprints.map((fp) => (
                <div
                  key={fp.label}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800">{fp.label}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">
                      {fp.query}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyText(fp.query)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                    >
                      {copiedQuery === fp.query ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedQuery === fp.query ? 'Copied' : 'Copy'}
                    </button>
                    <a
                      href={`https://www.google.com/search?q=${encodeURIComponent(fp.query)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                    >
                      <Search className="w-3.5 h-3.5" />
                      Open in Google
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5 text-xs text-slate-600">
            <h3 className="text-sm font-semibold text-slate-900">
              How to Spot Real Easy-Onboarding Portals Daily
            </h3>
            <p>
              <strong>1. Check signup wording:</strong> Look for pages with <em>Publisher</em>, <em>Webmaster</em>, <em>Author</em>, <em>Contributor</em>, <em>Add Your Portal</em>, or <em>Submit Website</em>.
            </p>
            <p>
              <strong>2. Check verification before spending time:</strong> Safe fast portals use email/profile signup or quick meta-tag/file verification. Be careful with completely unverified instant-approve sites — they can be low-quality link farms with few real buyers.
            </p>
            <p>
              <strong>3. Check Bulk CSV first:</strong> Inside the dashboard, look for <em>Bulk Upload / CSV / XLSX Template</em>. If available, send the template to build a 1-click export; otherwise use the Chrome Extension Step Recorder (up to 50 steps).
            </p>
          </div>
        </div>
      )}

      {/* TAB 3: Daily Seen Log */}
      {tab === 'history' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <BookmarkCheck className="w-4 h-4 text-emerald-700" />
              Saved Discovery Log ({history.length}) — skipped automatically in future daily searches
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="text-xs font-medium text-red-600 hover:text-red-700"
              >
                Clear Log
              </button>
            )}
          </div>
          {history.length > 0 ? (
            <div className="grid grid-cols-1 gap-3">
              {history.map((item) => renderPlatformCard(item, true))}
            </div>
          ) : (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              No discovered platforms logged yet. Run a Live AI Search to build your daily list.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
