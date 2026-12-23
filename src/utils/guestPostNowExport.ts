import { computePlatformPrice } from '../data/platformPresets';
import type {
  CampaignQueueItem,
  GlobalPricingRule,
  PlatformConfig,
  PublisherSite,
} from '../types';
import { downloadCsv } from './exportCsv';
import { convertCurrency } from './pricing';
import { computeEffectivePrice } from './pricingRules';

export const GUEST_POST_NOW_HEADERS = [
  'Title',
  'Website URL',
  'Sample Guest Post URL',
  'Price in USD',
  'Category',
  'Link Type',
  'Max Links Allowed',
  'Tags',
  'Description',
  'Link Insertion Price',
  'Crypto / Casino / Adult Price',
];

export const GUEST_POST_NOW_CATEGORIES = [
  'Adult / Sex / Dating',
  'Agriculture & Farming',
  'Animals & Pets',
  'Artificial Intelligence',
  'Arts',
  'Automobile',
  'Books & Literature',
  'Business & Finance',
  'Casino & Gambling',
  'CBD & Drugs',
  'Computer & Communication',
  'Cultural & Ethnic',
  'Digital Marketing',
  'DIY & Hobbies',
  'Education',
  'Emerging Technologies',
  'Entertainment',
  'Environment & Sustainability',
  'Fashion & Lifestyle',
  'Foods & Drinks',
  'Freelancing & Remote Work',
  'Gaming',
  'General',
  'Government & Public Sector',
  'Health & Medical',
  'Home & Garden',
  'Industry & Craft',
];

const CATEGORY_MATCHERS: Array<{ category: string; pattern: RegExp }> = [
  { category: 'Adult / Sex / Dating', pattern: /\b(adult|sex|dating|nsfw|erotic)\b/i },
  { category: 'Agriculture & Farming', pattern: /\b(agri|farm|crop|livestock|organic farm)\b/i },
  { category: 'Animals & Pets', pattern: /\b(pet|animal|dog|cat|vet|puppy|aquarium|wildlife)\b/i },
  { category: 'Artificial Intelligence', pattern: /\b(ai|artificial intelligence|machine learning|llm|gpt|automation)\b/i },
  { category: 'Arts', pattern: /\b(art|design|paint|photograph|gallery|music|craft art)\b/i },
  { category: 'Automobile', pattern: /\b(auto|car|vehicle|motor|bike|truck|ev|automotive)\b/i },
  { category: 'Books & Literature', pattern: /\b(book|literature|novel|reading|author|library|poetry)\b/i },
  { category: 'Business & Finance', pattern: /\b(business|finance|fintech|invest|bank|startup|econ|account|tax|insurance|crypto|money|b2b|commerce|trade)\b/i },
  { category: 'Casino & Gambling', pattern: /\b(casino|gambl|betting|poker|slot|igaming)\b/i },
  { category: 'CBD & Drugs', pattern: /\b(cbd|cannabis|hemp|marijuana|vape|kratom)\b/i },
  { category: 'Computer & Communication', pattern: /\b(computer|telecom|network|cyber|hardware|software|saas|it|cloud|hosting|web dev|coding|programming|tech)\b/i },
  { category: 'Cultural & Ethnic', pattern: /\b(cultur|ethnic|heritage|history|society|religion)\b/i },
  { category: 'Digital Marketing', pattern: /\b(seo|marketing|social media|ppc|advertising|branding|pr|content marketing|email marketing|ecommerce marketing)\b/i },
  { category: 'DIY & Hobbies', pattern: /\b(diy|hobby|hobbies|woodwork|knitting|handmade|maker)\b/i },
  { category: 'Education', pattern: /\b(edu|school|college|university|learn|course|student|study|tutor|academic)\b/i },
  { category: 'Emerging Technologies', pattern: /\b(blockchain|web3|iot|vr|ar|robotics|quantum|metaverse|emerging tech)\b/i },
  { category: 'Entertainment', pattern: /\b(entertain|movie|film|tv|celebrity|show|comedy|streaming|music|pop culture)\b/i },
  { category: 'Environment & Sustainability', pattern: /\b(environment|sustain|green|eco|climate|solar|renewable|recycl|energy)\b/i },
  { category: 'Fashion & Lifestyle', pattern: /\b(fashion|lifestyle|beauty|style|clothing|makeup|skincare|luxury|travel|wedding|parenting)\b/i },
  { category: 'Foods & Drinks', pattern: /\b(food|drink|recipe|cook|restaurant|coffee|wine|baking|culinary|diet)\b/i },
  { category: 'Freelancing & Remote Work', pattern: /\b(freelanc|remote work|career|job|resume|gig|work from home|hr)\b/i },
  { category: 'Gaming', pattern: /\b(game|gaming|esport|console|playstation|xbox|steam|minecraft)\b/i },
  { category: 'Government & Public Sector', pattern: /\b(government|policy|law|legal|politic|public sector|civic|regulation)\b/i },
  { category: 'Health & Medical', pattern: /\b(health|medical|fitness|wellness|dental|pharma|clinic|mental|nutrition|doctor|hospital)\b/i },
  { category: 'Home & Garden', pattern: /\b(home|garden|interior|real estate|property|kitchen|furniture|renovat|roof|plumb|decor|landscap)\b/i },
  { category: 'Industry & Craft', pattern: /\b(industr|manufactur|construct|engineer|logistic|supply chain|metal|textile|craft)\b/i },
];

function cleanHost(input?: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0];
}

function buildBrandTitle(domain: string): string {
  const host = cleanHost(domain);
  const root = host.split('.')[0] || 'Website';
  const spaced = root.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!spaced) return 'Website';
  return spaced
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ')
    .slice(0, 80);
}

function buildWebsiteUrl(url?: string, domain?: string): string {
  const raw = String(url || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const host = cleanHost(raw || domain);
  return host ? `https://${host}` : '';
}

function sanitizeSampleUrl(sampleUrl?: string, domain?: string): string {
  const raw = String(sampleUrl || '').trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  try {
    const sampleHost = cleanHost(new URL(raw).hostname);
    const siteHost = cleanHost(domain);
    if (!sampleHost || !siteHost) return '';
    // GuestPostNow requires article on the SAME domain (including subdomain)
    if (sampleHost === siteHost || sampleHost.endsWith(`.${siteHost}`)) {
      return raw;
    }
    return '';
  } catch {
    return '';
  }
}

export function mapToGuestPostNowCategory(rawNiche?: string): string {
  const text = String(rawNiche || '').trim();
  if (!text) return 'General';
  const exact = GUEST_POST_NOW_CATEGORIES.find(
    (c) => c.toLowerCase() === text.toLowerCase()
  );
  if (exact) return exact;
  for (const m of CATEGORY_MATCHERS) {
    if (m.pattern.test(text)) return m.category;
  }
  return 'General';
}

function sanitizeTags(rawNiche?: string): string {
  return String(rawNiche || '')
    .split(/[,/|;]+/)
    .map((t) =>
      t
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/\b[a-z0-9-]+\.[a-z]{2,}\b/gi, '')
        .replace(/[@#]\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((t) => t.length >= 2 && t.length <= 40)
    .slice(0, 6)
    .join(', ');
}

function sanitizeDescription(rawNotes?: string, category?: string): string {
  let clean = String(rawNotes || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi, '')
    .replace(/@[a-z0-9_.-]+/gi, '')
    .replace(/(?:\+?\d[\d\s\-()]{6,}\d)/g, '')
    .replace(/\b[a-z0-9-]+\.(?:com|net|org|io|co|uk|de|fr|es|it|nl|info|biz|me|us|ca|au)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length < 18) {
    const topic = category && category !== 'General' ? category : 'general niche';
    clean = `This website is relevant to ${topic} topics. Maximum 20% plagiarism and AI allowed, minimum 85% grammar score.`;
  }
  return clean.slice(0, 1080);
}

function formatWholeUsd(rawAmount: number, currency: string, min: number, max: number): string {
  const usd = convertCurrency(Number(rawAmount) || 0, currency || 'USD', 'USD');
  if (!Number.isFinite(usd) || usd <= 0) return '';
  const rounded = Math.round(usd);
  if (rounded < min) return String(min);
  if (rounded > max) return String(max);
  return String(rounded);
}

export function isGuestPostNowPlatform(nameOrSlug?: string): boolean {
  const s = String(nameOrSlug || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  return s.includes('guestpostnow');
}

export interface GuestPostNowRowInput {
  domain: string;
  url?: string;
  samplePostUrl?: string;
  guestPostPrice: number;
  linkInsertionPrice?: number;
  currency?: string;
  niche?: string;
  linkType?: string;
  editorialNotes?: string;
  maxLinksAllowed?: number;
}

export function exportGuestPostNowCsv(
  inputs: GuestPostNowRowInput[],
  filenamePrefix = 'guestpostnow-bulk'
): { exportedCount: number; fileCount: number } {
  const rows: Array<Array<string | number>> = [];

  for (const item of inputs) {
    const domain = cleanHost(item.domain || item.url);
    const websiteUrl = buildWebsiteUrl(item.url, domain);
    const gpUsdStr = formatWholeUsd(Number(item.guestPostPrice) || 0, item.currency || 'USD', 5, 3000);
    if (!domain || !websiteUrl || !gpUsdStr) continue;

    const category = mapToGuestPostNowCategory(item.niche);
    const linkType = String(item.linkType || 'DoFollow').toLowerCase().includes('nofollow')
      ? 'NoFollow'
      : 'DoFollow';
    const rawLiUsd = Math.round(
      convertCurrency(Number(item.linkInsertionPrice) || 0, item.currency || 'USD', 'USD')
    );
    const liUsdStr = rawLiUsd >= 15 ? String(rawLiUsd) : '';
    const maxLinks = Math.min(10, Math.max(1, Math.round(Number(item.maxLinksAllowed) || 1)));

    rows.push([
      buildBrandTitle(domain),
      websiteUrl,
      sanitizeSampleUrl(item.samplePostUrl, domain),
      gpUsdStr,
      category,
      linkType,
      String(maxLinks),
      sanitizeTags(item.niche) || category,
      sanitizeDescription(item.editorialNotes, category),
      liUsdStr,
      '', // Crypto / Casino / Adult Price left blank unless configured per-site
    ]);
  }

  // GuestPostNow limit: up to 5,000 rows per file
  const CHUNK_SIZE = 5000;
  const dateStamp = new Date().toISOString().slice(0, 10);
  if (rows.length <= CHUNK_SIZE) {
    downloadCsv(`${filenamePrefix}-${dateStamp}.csv`, GUEST_POST_NOW_HEADERS, rows);
    return { exportedCount: rows.length, fileCount: 1 };
  }

  let fileCount = 0;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    fileCount += 1;
    downloadCsv(
      `${filenamePrefix}-${dateStamp}-part-${fileCount}.csv`,
      GUEST_POST_NOW_HEADERS,
      rows.slice(i, i + CHUNK_SIZE)
    );
  }
  return { exportedCount: rows.length, fileCount };
}

export function exportGuestPostNowFromSites(
  sites: PublisherSite[],
  platform?: PlatformConfig | null,
  globalPricingRule?: GlobalPricingRule | null
): {
  exportedCount: number;
  fileCount: number;
  markupPercent: number;
  flatMarkup: number;
  usedGlobal: boolean;
} {
  const markupPercent = platform?.priceMarkupPercent ?? 90;
  const flatMarkup = platform?.priceFlatMarkup ?? 0;
  const usedGlobal = Boolean(globalPricingRule && platform?.pricingSource === 'global');
  const res = exportGuestPostNowCsv(
    sites.map((s) => ({
      domain: s.domain,
      url: s.url,
      samplePostUrl: s.samplePostUrl,
      guestPostPrice: usedGlobal
        ? computeEffectivePrice(s.guestPostPrice, platform, globalPricingRule)
        : computePlatformPrice(s.guestPostPrice, markupPercent, flatMarkup),
      linkInsertionPrice: usedGlobal
        ? computeEffectivePrice(s.linkInsertionPrice, platform, globalPricingRule)
        : computePlatformPrice(s.linkInsertionPrice, markupPercent, flatMarkup),
      currency: s.currency,
      niche: s.niche,
      linkType: s.linkType,
      editorialNotes: s.editorialNotes,
      maxLinksAllowed: 1,
    })),
    'guestpostnow-inventory'
  );
  return { ...res, markupPercent, flatMarkup, usedGlobal };
}

export function exportGuestPostNowFromCampaign(
  items: CampaignQueueItem[],
  allSites: PublisherSite[],
  campaignName?: string
): { exportedCount: number; fileCount: number } {
  const siteById = new Map(allSites.map((s) => [s.id, s]));
  const siteByDomain = new Map(allSites.map((s) => [cleanHost(s.domain), s]));
  const safeName = String(campaignName || 'guestpostnow')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return exportGuestPostNowCsv(
    items.map((it) => {
      const master = siteById.get(it.siteId) || siteByDomain.get(cleanHost(it.domain));
      return {
        domain: it.domain,
        url: it.url || master?.url,
        samplePostUrl: master?.samplePostUrl || '',
        guestPostPrice: it.guestPostPrice,
        linkInsertionPrice: it.linkInsertionPrice,
        currency: it.currency || master?.currency || 'USD',
        niche: it.niche || master?.niche,
        linkType: master?.linkType || 'DoFollow',
        editorialNotes: master?.editorialNotes || '',
        maxLinksAllowed: 1,
      };
    }),
    `guestpostnow-${safeName || 'campaign'}`
  );
}
