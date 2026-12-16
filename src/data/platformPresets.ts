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
    selectors: {
      urlInput: 'input[name*="domain"], input[name*="url"]',
      gpPriceInput: 'input[name*="guest"], input[name*="price"]',
      liPriceInput: 'input[name*="insertion"], input[name*="link"]',
      nicheInput: 'select[name*="niche"], select[name*="category"]',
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
    selectors: {
      urlInput: 'input[name*="url"], input[name*="domain"]',
      gpPriceInput: 'input[name*="price"]',
      liPriceInput: 'input[name*="link"]',
      nicheInput: 'select[name*="topic"], select[name*="category"]',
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

export function computePlatformPrice(
  basePrice: number,
  markupPercent: number,
  flatMarkup: number
): number {
  if (!basePrice || basePrice <= 0) return 0;
  return Math.max(1, Math.round(basePrice * (1 + (markupPercent || 0) / 100) + (flatMarkup || 0)));
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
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
      gp,
      gp + 15,
      li,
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
