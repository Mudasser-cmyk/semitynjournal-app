import type { PlatformConfig, PublisherSite } from '../types';

export type PlatformPresetTemplate = Omit<
  PlatformConfig,
  'id' | 'ownerId' | 'knownExistingDomainsCount' | 'createdAt' | 'updatedAt'
>;

export const BUILTIN_PLATFORM_PRESETS: PlatformPresetTemplate[] = [
  {
    slug: 'growwer',
    name: 'Growwer',
    mode: 'api',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 15,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://tool.growwer.com/user/seller/media/create',
    mySitesUrl: 'https://tool.growwer.com/user/seller/media',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 3,
    selectors: {
      urlInput: 'input[placeholder*="example.com"], input[name="url"], input[name="domain"], input[id*="url"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="link_insertion"], input[name*="insertion"]',
      nicheInput: 'select[name*="category"], input[name*="category"], select[name*="typology"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea[name*="description"], textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'linkio',
    name: 'Linkio',
    mode: 'mcp_readonly_ext',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 10,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://app.linkio.com/publisher/sites',
    mySitesUrl: 'https://app.linkio.com/publisher/sites',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 4,
    setupNotes:
      '1. Enter Website URL / Domain\n2. Select Site Type (Blog or SaaS)\n3. Search & select primary relevant Category / Niche\n4. Fill Guest Post & Link Insertion Prices and Guidelines\n5. Click Save / Submit',
    selectors: {
      urlInput: 'input[name*="domain"], input[name*="url"], input[placeholder*="http"], input[placeholder*="domain"]',
      gpPriceInput: 'input[name*="guest"], input[name*="post"], input[name*="price"]',
      liPriceInput: 'input[name*="insertion"], input[name*="link"]',
      nicheInput: 'select[name*="niche"], select[name*="category"], [role="combobox"], input[placeholder*="categor"], input[placeholder*="niche"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'adsy',
    name: 'Adsy',
    mode: 'csv_extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 20,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://adsy.com/publisher/sites/add',
    mySitesUrl: 'https://adsy.com/publisher/sites',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 4,
    selectors: {
      urlInput: 'input[name="url"], input[id*="url"], input[placeholder*="http"]',
      gpPriceInput: 'input[name*="post_price"], input[name*="price"]',
      liPriceInput: 'input[name*="insertion_price"], input[name*="link_price"]',
      nicheInput: 'select[name*="category"], input[name*="category"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea[name*="requirements"], textarea[name*="note"]',
      submitButton: 'button[type="submit"], button.btn-primary',
      existingDomainRow: 'table tbody tr, .site-card',
    },
  },
  {
    slug: 'whitepress',
    name: 'WhitePress',
    mode: 'extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 15,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://www.whitepress.com/en/publisher/portals/add',
    mySitesUrl: 'https://www.whitepress.com/en/publisher/portals',
    browserProfile: 'Chrome Profile 2',
    autoSaveEnabled: false,
    delaySeconds: 5,
    setupNotes:
      'Multi-step portal wizard: upload screenshots of your current WhitePress step screens to auto-map exact Next buttons, thematic categories, and offer pricing.',
    selectors: {
      urlInput: 'input[name*="url"], input[name*="domain"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="link"]',
      nicheInput: 'select[name*="topic"], select[name*="category"], [role="combobox"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'linksman',
    name: 'LinksMan',
    mode: 'extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 15,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://linksman.io/publisher/sites/add',
    mySitesUrl: 'https://linksman.io/publisher/sites',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 4,
    selectors: {
      urlInput: 'input[name*="url"], input[name*="domain"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="insertion"]',
      nicheInput: 'select[name*="category"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'collaborator',
    name: 'Collaborator.pro',
    mode: 'extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 10,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://collaborator.pro/site/create',
    mySitesUrl: 'https://collaborator.pro/site/index',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 4,
    selectors: {
      urlInput: 'input[name*="url"], input[id*="url"]',
      gpPriceInput: 'input[name*="price"], input[id*="price"]',
      liPriceInput: 'input[name*="insertion"]',
      nicheInput: 'select[name*="theme"], select[name*="category"]',
      languageInput: 'select[name*="lang"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'icopify',
    name: 'iCopify',
    mode: 'extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 20,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://icopify.co/publisher/sites/create',
    mySitesUrl: 'https://icopify.co/publisher/sites',
    browserProfile: 'Brave Account B',
    autoSaveEnabled: true,
    delaySeconds: 4,
    selectors: {
      urlInput: 'input[name*="url"], input[name*="website"]',
      gpPriceInput: 'input[name*="post_price"], input[name*="price"]',
      liPriceInput: 'input[name*="insertion_price"]',
      nicheInput: 'select[name*="category"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'prposting',
    name: 'PRposting',
    mode: 'extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 15,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://prposting.com/publisher/sites/add',
    mySitesUrl: 'https://prposting.com/publisher/sites',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 4,
    selectors: {
      urlInput: 'input[name*="domain"], input[name*="url"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="link"]',
      nicheInput: 'select[name*="category"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'bazoom',
    name: 'Bazoom',
    mode: 'extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 15,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://app.bazoom.com/publisher/websites',
    mySitesUrl: 'https://app.bazoom.com/publisher/websites',
    browserProfile: 'Edge Work',
    autoSaveEnabled: true,
    delaySeconds: 4,
    selectors: {
      urlInput: 'input[name*="domain"], input[name*="url"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="insertion"]',
      nicheInput: 'select[name*="category"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'linkwatcher',
    name: 'Linkwatcher',
    mode: 'extension',
    duplicatePolicy: 'skip_existing',
    priceMarkupPercent: 15,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://app.linkwatcher.io/publisher/sites/add',
    mySitesUrl: 'https://app.linkwatcher.io/publisher/sites',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 4,
    selectors: {
      urlInput: 'input[name*="url"], input[name*="domain"], input[placeholder*="http"]',
      gpPriceInput: 'input[name*="price"], input[name*="guest"]',
      liPriceInput: 'input[name*="insertion"], input[name*="link"]',
      nicheInput: 'select[name*="category"], select[name*="niche"], input[name*="category"]',
      languageInput: 'select[name*="language"], select[name*="lang"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'guestpostnow',
    name: 'GuestPostNow',
    mode: 'csv_extension',
    duplicatePolicy: 'skip_existing',
    pricingSource: 'platform',
    priceMarkupPercent: 90,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://guestpostnow.com/add-new-website',
    mySitesUrl: 'https://guestpostnow.com/websites',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: false,
    delaySeconds: 4,
    setupNotes:
      'Bulk CSV Sheet mode: Uses the exact 11-column GuestPostNow template (up to 5,000 rows per file) with your configured price markup (default +90% converted to whole USD). Upload at GuestPostNow /add-new-website.',
    selectors: {
      urlInput: 'input[name*="url"], input[name*="website"], input[name*="domain"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="insertion"], input[name*="link"]',
      nicheInput: 'select[name*="category"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'linkavista',
    name: 'Linkavista',
    mode: 'api',
    duplicatePolicy: 'skip_existing',
    pricingSource: 'global',
    priceMarkupPercent: 90,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://linkavista.com/publisher/sites',
    mySitesUrl: 'https://linkavista.com/publisher/sites',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 3,
    setupNotes:
      'Official Publisher REST API v1 (https://linkavista.com/api/v1/publisher). Paste your X-API-Key in API & Quotas (or inside this card). Remember to click "Switch to real mode" on Linkavista when moving out of Sandbox. Prices automatically convert to EUR cents and existing domains (409) are auto-skipped.',
    selectors: {
      urlInput: 'input[name*="url"], input[name*="domain"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="insertion"]',
      nicheInput: 'select[name*="category"]',
      languageInput: 'select[name*="language"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
  {
    slug: 'semjuice',
    name: 'SEMJuice',
    mode: 'api',
    duplicatePolicy: 'skip_existing',
    pricingSource: 'global',
    priceMarkupPercent: 90,
    priceFlatMarkup: 0,
    addSiteUrl: 'https://app.semjuice.com/',
    mySitesUrl: 'https://app.semjuice.com/',
    browserProfile: 'Chrome Profile 1',
    autoSaveEnabled: true,
    delaySeconds: 4,
    setupNotes:
      'Publisher account at https://app.semjuice.com/. Paste your Public API Key, Secret API Key, and private API Endpoint URL (from inside your SEMJuice dashboard) in API & Quotas or inside this card. Prices follow General Pricing Rules + Platform Tax % automatically. You can also switch Mode to Chrome Extension anytime.',
    selectors: {
      urlInput: 'input[name*="url"], input[name*="domain"], input[name*="site"]',
      gpPriceInput: 'input[name*="price"], input[name*="tarif"]',
      liPriceInput: 'input[name*="insertion"], input[name*="link"]',
      nicheInput: 'select[name*="category"], select[name*="theme"], select[name*="niche"]',
      languageInput: 'select[name*="language"], select[name*="lang"]',
      notesInput: 'textarea',
      submitButton: 'button[type="submit"]',
      existingDomainRow: 'table tbody tr',
    },
  },
];

export function normalizeDomain(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0];
}

export function inferSiteType(site: {
  siteType?: string;
  niche?: string;
  domain?: string;
  editorialNotes?: string;
}): string {
  if (site.siteType && site.siteType.trim() && site.siteType.trim().toLowerCase() !== 'auto') {
    return site.siteType.trim();
  }
  const combined = `${site.niche || ''} ${site.domain || ''} ${site.editorialNotes || ''}`.toLowerCase();
  if (/\bsaas\b|software|b2b app|cloud tool|api platform/i.test(combined)) return 'SaaS';
  if (/\bnews\b|press|daily|times|tribune|gazette|journal|herald/i.test(combined)) return 'News';
  if (/\bmagazin/i.test(combined)) return 'Magazine';
  if (/\becommerce\b|shop|store/i.test(combined)) return 'Ecommerce';
  return 'Blog';
}

export function computePlatformPrice(
  basePrice: number,
  markupPercent: number,
  flatMarkup: number
): number {
  if (!basePrice || basePrice <= 0) return 0;
  const raw = basePrice * (1 + (markupPercent || 0) / 100) + (flatMarkup || 0);
  return Math.max(1, Math.round(raw * 100) / 100);
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

function parseMoneyNumber(raw: string): number {
  let s = String(raw || '').trim();
  if (!s) return 0;
  s = s.replace(/[€$£\sA-Za-z]/g, '');
  // Handle European comma decimal like "190,50" or "1.470,25" vs US "1,470.25"
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(',', '.');
  } else {
    s = s.replace(/,/g, '');
  }
  s = s.replace(/[^0-9.-]/g, '');
  const num = Number(s);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 0;
}

function detectCurrencyFromValues(values: string[], headerText: string): string {
  const joined = values.join(' ');
  if (joined.includes('€') || /\beur\b/i.test(headerText)) return 'EUR';
  if (joined.includes('£') || /\bgbp\b/i.test(headerText)) return 'GBP';
  if (joined.includes('$') || /\busd\b/i.test(headerText)) return 'USD';
  return 'USD';
}

export function parseCsvRows(text: string): string[][] {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];
  // Detect tab-separated paste from Google Sheets / Excel if tabs exist and first line has no commas
  const firstLine = trimmed.split(/\r?\n/)[0] || '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const LANG_NAME_MAP: Record<string, string> = {
  en: 'English',
  de: 'German',
  es: 'Spanish',
  fr: 'French',
  it: 'Italian',
  pt: 'Portuguese',
  nl: 'Dutch',
  pl: 'Polish',
  tr: 'Turkish',
  ro: 'Romanian',
  cs: 'Czech',
  id: 'Indonesian',
  ms: 'Malay',
  fi: 'Finnish',
  da: 'Danish',
  hu: 'Hungarian',
};

function mergeParsedSitesByDomain(items: Array<Partial<PublisherSite>>): Array<Partial<PublisherSite>> {
  const byDomain = new Map<string, Partial<PublisherSite>>();
  for (const item of items) {
    const dom = normalizeDomain(item.domain || item.url || '');
    if (!dom || !dom.includes('.')) continue;
    const prev = byDomain.get(dom);
    if (!prev) {
      byDomain.set(dom, { ...item, domain: dom });
    } else {
      byDomain.set(dom, {
        ...prev,
        ...item,
        domain: dom,
        url: item.url || prev.url,
        niche: item.niche && item.niche !== 'General' ? item.niche : prev.niche || 'General',
        language: item.language && item.language !== 'English' ? item.language : prev.language || 'English',
        country: item.country && item.country !== 'US' ? item.country : prev.country || 'US',
        guestPostPrice: item.guestPostPrice || prev.guestPostPrice || 0,
        linkInsertionPrice: item.linkInsertionPrice || prev.linkInsertionPrice || 0,
        da: Math.max(Number(item.da || 0), Number(prev.da || 0)),
        dr: Math.max(Number(item.dr || 0), Number(prev.dr || 0)),
        traffic: Math.max(Number(item.traffic || 0), Number(prev.traffic || 0)),
        editorialNotes: item.editorialNotes || prev.editorialNotes || '',
      });
    }
  }
  return Array.from(byDomain.values());
}

export interface CsvColumnMapping {
  urlCol: number;
  gpCol: number;
  gpAltCol?: number;
  liCol?: number;
  currencyCol?: number;
  nicheCols: number[];
  bannedCols?: number[];
  languageCol?: number;
  countryCol?: number;
  daCol?: number;
  drCol?: number;
  trafficCol?: number;
  tatCol?: number;
  linkTypeCol?: number;
  notesCol?: number;
}

export function applyColumnMappingToRows(
  rows: string[][],
  map: CsvColumnMapping
): Array<Partial<PublisherSite>> {
  if (rows.length < 2 || map.urlCol < 0) return [];
  const headerText = rows[0].join(' ');
  const parsed: Array<Partial<PublisherSite>> = [];

  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const rawUrl = cols[map.urlCol] || '';
    const domain = normalizeDomain(rawUrl);
    if (!domain || !domain.includes('.')) continue;

    const fullUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${domain}`;
    const gpRaw = map.gpCol >= 0 ? cols[map.gpCol] || '' : '';
    const gpAltRaw = map.gpAltCol !== undefined && map.gpAltCol >= 0 ? cols[map.gpAltCol] || '' : '';
    const liRaw = map.liCol !== undefined && map.liCol >= 0 ? cols[map.liCol] || '' : '';

    const primaryGp = parseMoneyNumber(gpRaw);
    const altGp = parseMoneyNumber(gpAltRaw);
    const liPrice = parseMoneyNumber(liRaw);
    const gpPrice = primaryGp || altGp || liPrice || 0;

    const explicitCurr =
      map.currencyCol !== undefined && map.currencyCol >= 0 ? (cols[map.currencyCol] || '').trim().toUpperCase() : '';
    const currency =
      explicitCurr && /^(USD|EUR|GBP|CAD|AUD)$/i.test(explicitCurr)
        ? explicitCurr
        : detectCurrencyFromValues([gpRaw, gpAltRaw, liRaw], headerText);

    const topicList = map.nicheCols.map((c) => cols[c]).filter(Boolean);
    const bannedList = (map.bannedCols || []).map((c) => cols[c]).filter(Boolean);
    const rawLang = map.languageCol !== undefined && map.languageCol >= 0 ? (cols[map.languageCol] || '').trim() : '';
    const normalizedLang = LANG_NAME_MAP[rawLang.toLowerCase()] || rawLang || 'English';
    const rawCountry = map.countryCol !== undefined && map.countryCol >= 0 ? (cols[map.countryCol] || '').trim() : 'US';
    const explicitNotes = map.notesCol !== undefined && map.notesCol >= 0 ? (cols[map.notesCol] || '').trim() : '';
    const rawLinkType =
      map.linkTypeCol !== undefined && map.linkTypeCol >= 0 ? (cols[map.linkTypeCol] || '').trim() : '';
    const tatVal = map.tatCol !== undefined && map.tatCol >= 0 ? parseMoneyNumber(cols[map.tatCol] || '') : 0;

    parsed.push({
      domain,
      url: fullUrl,
      niche: topicList.length > 0 ? topicList.slice(0, 4).join(', ') : 'General',
      language: normalizedLang,
      country: rawCountry || 'US',
      guestPostPrice: gpPrice,
      linkInsertionPrice: liPrice,
      currency,
      da: map.daCol !== undefined && map.daCol >= 0 ? parseMoneyNumber(cols[map.daCol] || '') : 0,
      dr: map.drCol !== undefined && map.drCol >= 0 ? parseMoneyNumber(cols[map.drCol] || '') : 0,
      traffic: map.trafficCol !== undefined && map.trafficCol >= 0 ? parseMoneyNumber(cols[map.trafficCol] || '') : 0,
      turnaroundDays: tatVal >= 1 ? Math.round(tatVal) : 3,
      linkType: /nofollow/i.test(rawLinkType) ? 'Nofollow' : /sponsor/i.test(rawLinkType) ? 'Sponsored' : 'Dofollow',
      editorialNotes: explicitNotes || (bannedList.length > 0 ? `No ${bannedList.join(', ')}` : ''),
    });
  }

  return mergeParsedSitesByDomain(parsed);
}

export function parseSmartCsvInventory(rawText: string): Array<Partial<PublisherSite>> | null {
  const rows = parseCsvRows(rawText);
  if (rows.length < 2) return null;

  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const urlCol = headers.findIndex(
    (h) =>
      h === 'url' ||
      h === 'domain' ||
      h === 'site' ||
      h === 'website' ||
      h.includes('root url') ||
      h.includes('website url') ||
      h.includes('site url') ||
      h.includes('portal')
  );
  if (urlCol === -1) return null;

  const countryCol = headers.findIndex((h) => h === 'country' || h.includes('country') || h === 'geo');
  const langCol = headers.findIndex((h) => h === 'language' || h.includes('language') || h === 'lang');
  const currencyCol = headers.findIndex((h) => h === 'currency' || h === 'curr');
  const gpCol = headers.findIndex(
    (h) =>
      h.includes('dofollow price') ||
      h.includes('content placement') ||
      h.includes('guest post') ||
      h.includes('gp price') ||
      h === 'gp' ||
      h.includes('article price') ||
      h === 'price' ||
      h === 'rate' ||
      h === 'cost'
  );
  const gpGrowwerWritesCol = headers.findIndex((h) => h.includes('growwer writes') || h.includes('writing'));
  const liCol = headers.findIndex(
    (h) =>
      h.includes('link addition dofollow') ||
      h.includes('link insertion') ||
      h.includes('niche edit') ||
      h.includes('li price') ||
      h === 'li' ||
      h.includes('insertion price')
  );
  const nicheCols = headers
    .map((h, idx) =>
      h.startsWith('topic ') || h === 'niche' || h === 'category' || h === 'categories' || h === 'topics'
        ? idx
        : -1
    )
    .filter((idx) => idx >= 0);
  const bannedCols = headers
    .map((h, idx) => (h.startsWith('banned topic') ? idx : -1))
    .filter((idx) => idx >= 0);
  const daCol = headers.findIndex((h) => h === 'da' || h === 'moz da');
  const drCol = headers.findIndex((h) => h === 'dr' || h === 'ahrefs dr');
  const trafficCol = headers.findIndex((h) => h.includes('traffic') || h === 'visits');
  const tatCol = headers.findIndex((h) => h.includes('turnaround') || h === 'tat' || h.includes('days'));
  const linkTypeCol = headers.findIndex((h) => h.includes('link type') || h === 'dofollow');
  const notesCol = headers.findIndex((h) => h.includes('note') || h.includes('requirement') || h.includes('guideline'));

  const results = applyColumnMappingToRows(rows, {
    urlCol,
    gpCol,
    gpAltCol: gpGrowwerWritesCol,
    liCol,
    currencyCol,
    nicheCols,
    bannedCols,
    languageCol: langCol,
    countryCol,
    daCol,
    drCol,
    trafficCol,
    tatCol,
    linkTypeCol,
    notesCol,
  });

  return results.length > 0 ? results : null;
}

export function generateGrowwerCsv(sites: PublisherSite[], platform?: PlatformConfig): string {
  const pct = platform?.priceMarkupPercent ?? 0;
  const flat = platform?.priceFlatMarkup ?? 0;
  const headers = [
    'URL',
    'Type',
    'Country',
    'Language',
    'Topic 1',
    'Topic 2',
    'Topic 3',
    'Topic 4',
    'Topic 5',
    'Topic 6',
    'Banned Topic 1',
    'Banned Topic 2',
    'Banned Topic 3',
    'Banned Topic 4',
    'Dofollow Price (EUR) - You Write',
    'Dofollow Price (EUR) - Growwer Writes',
    'Nofollow Price (EUR) - You Write',
    'Nofollow Price (EUR) - Growwer Writes',
    'Citation Price (EUR) - You Write',
    'Citation Price (EUR) - Growwer Writes',
    'Homepage Listing Extra (EUR)',
    'Sensitive Topic Extra (EUR)',
    'Max Links Per Post',
    'Marked As Advertising',
    'Social Network 1',
    'Social Network 2',
    'Social Network 3',
    'Link Addition Dofollow (EUR)',
    'Link Addition Nofollow (EUR)',
    'Link Addition Citation (EUR)',
  ];

  const rows = sites.map((s) => {
    const gp = computePlatformPrice(s.guestPostPrice, pct, flat);
    const li = computePlatformPrice(s.linkInsertionPrice, pct, flat);
    const topics = String(s.niche || 'Technology')
      .split(/[,/|]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const country = s.country && s.country.length === 2 ? s.country.toUpperCase() : 'US';
    const langLower = String(s.language || 'en').toLowerCase();
    const langCode =
      Object.entries(LANG_NAME_MAP).find(([, name]) => name.toLowerCase() === langLower)?.[0] ||
      (langLower.length === 2 ? langLower : 'en');
    // Plain dot-decimal numbers (no thousands comma or currency symbol confusion for manual CSV import)
    const gpFmt = gp > 0 ? gp.toFixed(2) : '';
    const liFmt = li > 0 ? li.toFixed(2) : '';

    return [
      s.url || `https://${s.domain}`,
      'blog',
      country,
      langCode,
      topics[0] || 'Technology',
      topics[1] || '',
      topics[2] || '',
      topics[3] || '',
      topics[4] || '',
      topics[5] || '',
      'Gambling and Casino',
      'Adult and Dating',
      'CBD and Tobacco',
      'Crypto and Forex',
      gpFmt,
      gpFmt,
      '',
      '',
      '',
      '',
      '',
      '',
      '1',
      'never',
      '',
      '',
      '',
      liFmt,
      '',
      '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function generateLinkwatcherCsv(sites: PublisherSite[], platform?: PlatformConfig): string {
  const pct = platform?.priceMarkupPercent ?? 15;
  const flat = platform?.priceFlatMarkup ?? 0;
  const headers = [
    'Domain',
    'URL',
    'Category',
    'Language',
    'Country',
    'Guest Post Price',
    'Link Insertion Price',
    'Currency',
    'Link Type',
    'Turnaround Days',
    'DA',
    'DR',
    'Traffic',
    'Guidelines',
  ];
  const rows = sites.map((s) => {
    const gp = computePlatformPrice(s.guestPostPrice, pct, flat);
    const li = computePlatformPrice(s.linkInsertionPrice, pct, flat);
    return [
      s.domain,
      s.url || `https://${s.domain}`,
      s.niche,
      s.language,
      s.country,
      gp > 0 ? gp.toFixed(2) : '',
      li > 0 ? li.toFixed(2) : '',
      s.currency || 'EUR',
      s.linkType,
      s.turnaroundDays,
      s.da,
      s.dr,
      s.traffic,
      s.editorialNotes,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

export function generateAdsyCsv(sites: PublisherSite[], platform?: PlatformConfig): string {
  const pct = platform?.priceMarkupPercent ?? 20;
  const flat = platform?.priceFlatMarkup ?? 0;
  const headers = [
    'URL',
    'Category',
    'Language',
    'Country',
    'Content Placement Price',
    'Writing & Placement Price',
    'Link Insertion Price',
    'Turnaround Time (Days)',
    'Link Type',
    'Special Requirements',
  ];
  const rows = sites.map((s) => {
    const gp = computePlatformPrice(s.guestPostPrice, pct, flat);
    const li = computePlatformPrice(s.linkInsertionPrice, pct, flat);
    return [
      s.url || `https://${s.domain}`,
      s.niche,
      s.language,
      s.country,
      gp > 0 ? gp.toFixed(2) : '',
      gp > 0 ? (gp + 15).toFixed(2) : '',
      li > 0 ? li.toFixed(2) : '',
      s.turnaroundDays,
      s.linkType,
      s.editorialNotes,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

export function generateMasterCsv(sites: PublisherSite[]): string {
  const headers = [
    'Domain',
    'URL',
    'Niche',
    'Language',
    'Country',
    'Guest Post Price',
    'Link Insertion Price',
    'Currency',
    'DA',
    'DR',
    'Traffic',
    'Turnaround Days',
    'Link Type',
    'Sample Post URL',
    'Editorial Notes',
  ];
  const rows = sites.map((s) =>
    [
      s.domain,
      s.url,
      s.niche,
      s.language,
      s.country,
      s.guestPostPrice,
      s.linkInsertionPrice,
      s.currency,
      s.da,
      s.dr,
      s.traffic,
      s.turnaroundDays,
      s.linkType,
      s.samplePostUrl,
      s.editorialNotes,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
