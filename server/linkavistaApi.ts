import crypto from 'crypto';
import { isSafePublicHttpUrl } from './platformChecker.ts';

const LINKAVISTA_API_BASE = 'https://linkavista.com/api/v1';
const USER_AGENT = 'SemitynJournal/1.0';

export interface LinkavistaSiteInput {
  id: string;
  domain: string;
  url: string;
  niche?: string;
  country?: string;
  language?: string;
  linkType?: string;
  guestPostPrice: number;
  linkInsertionPrice?: number;
  currency?: string;
  editorialNotes?: string;
}

export interface LinkavistaTestResult {
  ok: boolean;
  sandbox: boolean;
  publisherId?: number;
  publisherName?: string;
  scopes: string[];
  activeSitesCount?: number;
  pendingOrdersCount?: number;
  balanceEur?: number;
  currency?: string;
  message: string;
  error?: string;
}

export interface LinkavistaSyncResult {
  ok: boolean;
  sandbox: boolean;
  existingDomains: string[];
  priceByDomain: Record<string, number>;
  results: Array<{
    siteId: string;
    domain: string;
    status: 'added' | 'already_listed' | 'skipped' | 'failed';
    message: string;
  }>;
  message: string;
}

function normalizeHost(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0];
}

function buildHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    'X-API-Key': apiKey.trim(),
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
    ...(extra || {}),
  };
}

async function lvFetchJson(
  url: string,
  apiKey: string,
  init?: RequestInit
): Promise<{ status: number; ok: boolean; data: any; rawText: string }> {
  const resp = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(15000),
    headers: buildHeaders(
      apiKey,
      init?.body
        ? { 'Content-Type': 'application/json', ...((init.headers as Record<string, string>) || {}) }
        : ((init?.headers as Record<string, string>) || {})
    ),
  });
  const rawText = await resp.text().catch(() => '');
  let data: any = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }
  return { status: resp.status, ok: resp.ok, data, rawText };
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDescriptionText(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, ' '))
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi, '')
    .replace(/(?:\+?\d[\d\s\-()]{7,}\d)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—|:;,."']+/, '')
    .trim();
}

function extractMetaAttribute(html: string, attrName: string, attrValue: string): string {
  const reA = new RegExp(
    `<meta[^>]*${attrName}\\s*=\\s*["']${attrValue}["'][^>]*content\\s*=\\s*["']([^"']+)["'][^>]*>`,
    'i'
  );
  const reB = new RegExp(
    `<meta[^>]*content\\s*=\\s*["']([^"']+)["'][^>]*${attrName}\\s*=\\s*["']${attrValue}["'][^>]*>`,
    'i'
  );
  const m = html.match(reA) || html.match(reB);
  return m?.[1] ? cleanDescriptionText(m[1]) : '';
}

function truncateCleanly(text: string, maxLen = 480): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastPeriod >= 120) return slice.slice(0, lastPeriod + 1).trim();
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim();
}

function formatBrandName(domain: string): string {
  const root = normalizeHost(domain).split('.')[0] || 'This website';
  const words = root.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words) return 'This website';
  return words
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export async function buildRealSiteDescription(site: {
  url: string;
  domain: string;
  niche?: string;
  country?: string;
  language?: string;
}): Promise<string> {
  const targetUrl = /^https?:\/\//i.test(site.url || '')
    ? site.url
    : `https://${normalizeHost(site.domain)}`;
  let metaDesc = '';
  let ogDesc = '';
  let pageTitle = '';

  let currentUrl = targetUrl;
  for (let hop = 0; hop < 2 && isSafePublicHttpUrl(currentUrl); hop++) {
    try {
      const resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(2500),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SemitynJournalBot/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) break;
        const resolved = new URL(loc, currentUrl).toString();
        if (!isSafePublicHttpUrl(resolved)) break;
        currentUrl = resolved;
        continue;
      }
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.toLowerCase().includes('text/html') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: false });
        let html = '';
        while (html.length < 150000) {
          const { done, value } = await reader.read();
          if (done) break;
          html += decoder.decode(value, { stream: true });
          if (/<\/head>/i.test(html)) break;
        }
        await reader.cancel().catch(() => {});
        const head = html.slice(0, 150000);
        metaDesc = extractMetaAttribute(head, 'name', 'description');
        ogDesc = extractMetaAttribute(head, 'property', 'og:description');
        const titleMatch = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        pageTitle = titleMatch?.[1] ? cleanDescriptionText(titleMatch[1]) : '';
      }
      break;
    } catch {
      // Non-fatal: fall back cleanly to structured site details
      break;
    }
  }

  const brand = formatBrandName(site.domain);
  const niche = String(site.niche || '').trim();
  const lang = String(site.language || 'English').trim();
  const country = String(site.country || '').trim();

  const bestMeta = metaDesc.length >= ogDesc.length ? metaDesc : ogDesc;
  if (bestMeta.length >= 30) {
    let combined = bestMeta;
    if (combined.length < 90 && niche && !combined.toLowerCase().includes(niche.toLowerCase())) {
      combined = `${combined.replace(/[.!?]+$/, '')}. Publishes ${lang.toLowerCase()} editorial content covering ${niche}.`;
    }
    return truncateCleanly(combined, 480);
  }

  if (pageTitle.length >= 12) {
    const context = [
      `${brand} — ${pageTitle.replace(/[.!?]+$/, '')}.`,
      niche ? `Focuses on ${niche} topics` : 'Publishes original editorial articles',
      country && country.toLowerCase() !== 'global' ? `for readers in ${country}` : '',
      `in ${lang}.`,
    ]
      .filter(Boolean)
      .join(' ');
    return truncateCleanly(context, 480);
  }

  const article = /^[aeiou]/i.test(lang) ? 'an' : 'a';
  const fallbackParts = [
    `${brand} is ${article} ${lang}-language online publication`,
    niche ? `covering ${niche}` : 'covering general editorial topics',
    country && country.toLowerCase() !== 'global' ? `with an audience in ${country}.` : '.',
    'Accepts well-written, original guest articles and contextual link placements.',
  ];
  return truncateCleanly(fallbackParts.join(' ').replace(/\s+\./g, '.'), 480);
}

function mapLanguageCode(rawLang: string | undefined, availableCodes: Set<string>): string {
  const s = String(rawLang || '').trim().toLowerCase();
  const map: Record<string, string> = {
    english: 'en',
    en: 'en',
    french: 'fr',
    fr: 'fr',
    spanish: 'es',
    es: 'es',
    german: 'de',
    de: 'de',
    italian: 'it',
    it: 'it',
    portuguese: 'pt',
    pt: 'pt',
    dutch: 'nl',
    nl: 'nl',
    polish: 'pl',
    pl: 'pl',
    turkish: 'tr',
    tr: 'tr',
    romanian: 'ro',
    ro: 'ro',
    czech: 'cs',
    cs: 'cs',
    swedish: 'sv',
    sv: 'sv',
    danish: 'da',
    da: 'da',
    norwegian: 'no',
    no: 'no',
    finnish: 'fi',
    fi: 'fi',
    arabic: 'ar',
    ar: 'ar',
  };
  const preferred = map[s] || (s.length === 2 ? s : 'en');
  if (availableCodes.size === 0 || availableCodes.has(preferred)) return preferred;
  if (availableCodes.has('en')) return 'en';
  return Array.from(availableCodes)[0] || 'en';
}

function pickCategoryIds(
  niche: string | undefined,
  categories: Array<{ id: number; name?: string; slug?: string }>
): number[] {
  if (!categories.length) return [1];
  const rawTokens = String(niche || 'general')
    .toLowerCase()
    .split(/[,/|;&]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const matched = new Set<number>();
  for (const token of rawTokens) {
    const words = token.split(/\s+/).filter((w) => w.length >= 3);
    const exact = categories.find((c) => {
      const n = String(c.name || '').toLowerCase();
      const sl = String(c.slug || '').toLowerCase();
      return n === token || sl === token || n.includes(token) || sl.includes(token);
    });
    if (exact) {
      matched.add(exact.id);
      if (matched.size >= 3) break;
      continue;
    }
    for (const w of words) {
      const hit = categories.find((c) => {
        const n = String(c.name || '').toLowerCase();
        const sl = String(c.slug || '').toLowerCase();
        return n.includes(w) || sl.includes(w);
      });
      if (hit) {
        matched.add(hit.id);
        break;
      }
    }
    if (matched.size >= 3) break;
  }

  if (matched.size > 0) return Array.from(matched);

  const fallback = categories.find((c) =>
    /general|news|blog|actualit|divers|other|business|tech/i.test(`${c.name || ''} ${c.slug || ''}`)
  );
  return [fallback ? fallback.id : categories[0].id];
}

function convertToEurCents(price: number, currency: string | undefined, usdToEurRate: number): number {
  const num = Number(price) || 0;
  if (num <= 0) return 0;
  const cur = String(currency || 'USD').trim().toUpperCase();
  let eur = num;
  if (cur === 'USD') eur = num * usdToEurRate;
  else if (cur === 'GBP') eur = num * (usdToEurRate / 0.79);
  else if (cur === 'CAD') eur = num * (usdToEurRate / 1.37);
  else if (cur === 'AUD') eur = num * (usdToEurRate / 1.52);
  // Round to whole euro cents cleanly, minimum 100 cents (€1.00)
  return Math.max(100, Math.round(Math.round(eur) * 100));
}

export async function testLinkavistaApiKey(apiKey: string): Promise<LinkavistaTestResult> {
  const cleanKey = String(apiKey || '').trim();
  if (cleanKey.length < 10) {
    return {
      ok: false,
      sandbox: false,
      scopes: [],
      message: 'Enter a valid Linkavista Publisher API key.',
      error: 'API key too short.',
    };
  }

  const ping = await lvFetchJson(`${LINKAVISTA_API_BASE}/publisher/ping`, cleanKey);
  if (!ping.ok) {
    const errMsg =
      ping.data?.error || ping.data?.message || `Linkavista API returned HTTP ${ping.status}`;
    return {
      ok: false,
      sandbox: false,
      scopes: [],
      message: String(errMsg).slice(0, 220),
      error: String(errMsg).slice(0, 220),
    };
  }

  const pingData = ping.data?.data || ping.data || {};
  const scopes: string[] = Array.isArray(pingData.scopes) ? pingData.scopes : [];
  const sandbox = Boolean(pingData.sandbox);

  const meRes = await lvFetchJson(`${LINKAVISTA_API_BASE}/publisher/me`, cleanKey).catch(() => null);
  const meData = meRes?.ok ? meRes.data?.data || meRes.data || {} : {};

  const balanceCents = typeof meData.balance_cents === 'number' ? meData.balance_cents : undefined;
  const modeLabel = sandbox ? 'SANDBOX MODE' : 'REAL LIVE MODE';
  const summaryParts = [
    `Connected (${modeLabel})`,
    typeof meData.active_sites_count === 'number' ? `${meData.active_sites_count} active site(s)` : '',
    typeof meData.pending_orders_count === 'number' ? `${meData.pending_orders_count} pending order(s)` : '',
    balanceCents !== undefined ? `€${(balanceCents / 100).toFixed(2)} balance` : '',
  ].filter(Boolean);

  return {
    ok: true,
    sandbox,
    publisherId: typeof pingData.publisher_id === 'number' ? pingData.publisher_id : undefined,
    publisherName: meData.name ? String(meData.name) : undefined,
    scopes,
    activeSitesCount: typeof meData.active_sites_count === 'number' ? meData.active_sites_count : undefined,
    pendingOrdersCount: typeof meData.pending_orders_count === 'number' ? meData.pending_orders_count : undefined,
    balanceEur: balanceCents !== undefined ? Math.round(balanceCents) / 100 : undefined,
    currency: String(meData.currency || 'EUR'),
    message: summaryParts.join(' · ') + (sandbox ? ' — Switch to real mode on Linkavista when ready.' : ''),
  };
}

export async function fetchLinkavistaExistingSites(apiKey: string): Promise<{
  ok: boolean;
  sandbox: boolean;
  domains: string[];
  priceByDomain: Record<string, number>;
  error?: string;
}> {
  const cleanKey = String(apiKey || '').trim();
  const domains: string[] = [];
  const seen = new Set<string>();
  const priceByDomain: Record<string, number> = {};
  let sandbox = false;

  for (let page = 1; page <= 15; page++) {
    const res = await lvFetchJson(
      `${LINKAVISTA_API_BASE}/publisher/sites?per_page=200&page=${page}`,
      cleanKey
    );
    if (!res.ok) {
      if (page === 1) {
        return {
          ok: false,
          sandbox,
          domains: [],
          priceByDomain: {},
          error: String(res.data?.error || res.data?.message || `HTTP ${res.status}`),
        };
      }
      break;
    }
    if (res.data?.sandbox || res.data?.meta?.sandbox) sandbox = true;
    const rows: any[] = Array.isArray(res.data?.data)
      ? res.data.data
      : Array.isArray(res.data?.sites)
        ? res.data.sites
        : [];
    if (rows.length === 0) break;

    for (const s of rows) {
      const dom = normalizeHost(s?.domain || s?.url || '');
      if (!dom || !dom.includes('.') || seen.has(dom)) continue;
      seen.add(dom);
      domains.push(dom);
      const cents = Number(s?.pricing?.price_cents ?? s?.price_cents ?? 0);
      if (cents > 0) priceByDomain[dom] = Math.round(cents) / 100;
    }

    const lastPage = Number(res.data?.meta?.last_page ?? res.data?.last_page ?? 1);
    if (page >= lastPage || rows.length < 200) break;
  }

  return { ok: true, sandbox, domains, priceByDomain };
}

interface LvBatchCacheEntry {
  sandbox: boolean;
  existingDomains: Set<string>;
  priceByDomain: Record<string, number>;
  categories: Array<{ id: number; name?: string; slug?: string }>;
  langCodes: Set<string>;
  expiresAt: number;
}

const lvBatchCache = new Map<string, LvBatchCacheEntry>();

function hashKeyForCache(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 24);
}

function formatLinkavistaError(res: { status: number; data: any; rawText: string }): string {
  const parts: string[] = [];
  const d = res.data;
  if (d && typeof d === 'object') {
    const errVal = d.error;
    if (typeof errVal === 'string' && errVal.trim()) {
      parts.push(errVal.trim());
    } else if (errVal && typeof errVal === 'object') {
      const code = typeof errVal.code === 'string' ? errVal.code.trim() : '';
      const msg = typeof errVal.message === 'string' ? errVal.message.trim() : '';
      if (msg && code) parts.push(`${code}: ${msg}`);
      else if (msg || code) parts.push(msg || code);
    }
    if (typeof d.message === 'string' && d.message.trim()) {
      const msg = d.message.trim();
      if (!parts.some((p) => p.includes(msg))) parts.push(msg);
    }
    if (d.errors && typeof d.errors === 'object') {
      const fieldErrs: string[] = [];
      for (const [field, val] of Object.entries(d.errors)) {
        const text = Array.isArray(val) ? val.join(', ') : String(val || '');
        if (text.trim()) fieldErrs.push(`${field}: ${text.trim()}`);
        if (fieldErrs.length >= 3) break;
      }
      if (fieldErrs.length > 0) parts.push(fieldErrs.join(' | '));
    }
    if (d.max_cents !== undefined && Number(d.max_cents) > 0) {
      parts.push(`max cap: €${Math.round(Number(d.max_cents) / 100)}`);
    }
    if (d.min_cents !== undefined && Number(d.min_cents) > 0) {
      parts.push(`min: €${Math.round(Number(d.min_cents) / 100)}`);
    }
  } else if (res.rawText && res.rawText.trim()) {
    const snippet = res.rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (snippet) parts.push(snippet);
  }
  const base = parts.length > 0 ? parts.join(' — ') : 'Request rejected';
  return `HTTP ${res.status}: ${base}`.slice(0, 240);
}

export async function pushSitesToLinkavista(params: {
  apiKey: string;
  sites: LinkavistaSiteInput[];
  usdToEurRate?: number;
  allowSandbox?: boolean;
  refreshCache?: boolean;
}): Promise<LinkavistaSyncResult & { error?: string }> {
  const cleanKey = String(params.apiKey || '').trim();
  const eurRate = params.usdToEurRate && params.usdToEurRate > 0 ? params.usdToEurRate : 0.92;
  const cacheId = hashKeyForCache(cleanKey);

  let cache = !params.refreshCache ? lvBatchCache.get(cacheId) : undefined;
  if (!cache || cache.expiresAt < Date.now()) {
    const ping = await testLinkavistaApiKey(cleanKey);
    if (!ping.ok) {
      throw new Error(ping.error || 'Linkavista API key validation failed.');
    }

    if (ping.sandbox && !params.allowSandbox) {
      return {
        ok: false,
        sandbox: true,
        existingDomains: [],
        priceByDomain: {},
        results: [],
        error:
          'Linkavista is currently in SANDBOX mode — calls are simulated and ZERO sites are saved on Linkavista! Open Linkavista → Publisher API → click "Switch to real mode", then click Push again.',
        message:
          'Blocked: Linkavista is in SANDBOX mode. Click "Switch to real mode" on Linkavista first.',
      };
    }

    const existingRes = await fetchLinkavistaExistingSites(cleanKey);
    const [catsRes, langsRes] = await Promise.all([
      lvFetchJson(`${LINKAVISTA_API_BASE}/categories`, cleanKey).catch(() => null),
      lvFetchJson(`${LINKAVISTA_API_BASE}/languages`, cleanKey).catch(() => null),
    ]);

    const categories: Array<{ id: number; name?: string; slug?: string }> = Array.isArray(
      catsRes?.data?.data
    )
      ? catsRes!.data.data
      : Array.isArray(catsRes?.data)
        ? catsRes!.data
        : [];

    const langRows: any[] = Array.isArray(langsRes?.data?.data)
      ? langsRes!.data.data
      : Array.isArray(langsRes?.data)
        ? langsRes!.data
        : [];
    const langCodes = new Set<string>(
      langRows
        .map((l) => String(typeof l === 'string' ? l : l?.code || l?.slug || '').trim().toLowerCase())
        .filter(Boolean)
    );

    cache = {
      sandbox: ping.sandbox,
      existingDomains: new Set(existingRes.domains),
      priceByDomain: existingRes.priceByDomain,
      categories,
      langCodes,
      expiresAt: Date.now() + 90_000,
    };
    lvBatchCache.set(cacheId, cache);
  } else if (cache.sandbox && !params.allowSandbox) {
    return {
      ok: false,
      sandbox: true,
      existingDomains: [],
      priceByDomain: {},
      results: [],
      error:
        'Linkavista is currently in SANDBOX mode — calls are simulated and ZERO sites are saved on Linkavista! Open Linkavista → Publisher API → click "Switch to real mode", then click Push again.',
      message:
        'Blocked: Linkavista is in SANDBOX mode. Click "Switch to real mode" on Linkavista first.',
    };
  }

  const existingSet = cache.existingDomains;
  const categories = cache.categories;
  const langCodes = cache.langCodes;
  const isSandbox = cache.sandbox;

  const newlyConfirmedDomains: string[] = [];
  const results: LinkavistaSyncResult['results'] = [];
  let postSandboxCount = 0;
  let postOkCount = 0;

  for (const s of params.sites.slice(0, 25)) {
    const dom = normalizeHost(s.domain || s.url);
    if (!dom || !dom.includes('.')) {
      results.push({
        siteId: s.id,
        domain: s.domain || 'unknown',
        status: 'failed',
        message: 'Invalid domain name.',
      });
      continue;
    }

    if (existingSet.has(dom)) {
      results.push({
        siteId: s.id,
        domain: dom,
        status: 'already_listed',
        message: 'Already registered in your Linkavista account (skipped).',
      });
      continue;
    }

    const gpCents = convertToEurCents(s.guestPostPrice, s.currency, eurRate);
    if (gpCents < 100) {
      results.push({
        siteId: s.id,
        domain: dom,
        status: 'skipped',
        message: 'Skipped: Guest Post price must be at least €1.',
      });
      continue;
    }

    const rawLiCents =
      s.linkInsertionPrice && s.linkInsertionPrice > 0
        ? convertToEurCents(s.linkInsertionPrice, s.currency, eurRate)
        : 0;
    // Linkavista API requires existing_article_price_cents <= price_cents
    const acceptLi = rawLiCents >= 100;
    const safeLiCents = acceptLi ? Math.min(rawLiCents, gpCents) : 0;

    const fullUrl = /^https?:\/\//i.test(s.url || '') ? s.url : `https://${dom}`;
    const langCode = mapLanguageCode(s.language, langCodes);
    const catIds = pickCategoryIds(s.niche, categories);
    const linkAttr = /nofollow/i.test(s.linkType || '') ? 'nofollow' : 'dofollow';
    const QUALITY_RULE =
      'Maximum 20% allow for plagiarism and AI, Grammar score should be minimum 85%.';
    const extraNote = String(s.editorialNotes || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const hasQualityRule = /plagiarism/i.test(extraNote) && /grammar/i.test(extraNote);
    const rawNote = (
      !extraNote
        ? QUALITY_RULE
        : hasQualityRule
          ? extraNote
          : `${QUALITY_RULE} ${extraNote}`
    ).slice(0, 480);
    const siteDescription = await buildRealSiteDescription({
      url: fullUrl,
      domain: dom,
      niche: s.niche,
      country: s.country,
      language: s.language,
    });

    const payload: Record<string, unknown> = {
      url: fullUrl,
      name: dom,
      ...(siteDescription.length >= 20 ? { description: siteDescription } : {}),
      languages: [langCode],
      categories: catIds,
      price_cents: gpCents,
      link_attribution: linkAttr,
      writing_modes: {
        platform: true,
        advertiser: true,
        editor: false,
      },
      accept_existing_article_sale: acceptLi,
      ...(acceptLi ? { existing_article_price_cents: safeLiCents } : {}),
      guidelines: {
        min_words: 700,
        min_images: 0,
        max_images: 3,
        max_links: 1,
        notes: rawNote,
      },
    };

    const idempotencyKey = crypto.randomUUID().replace(/-/g, '');

    let createRes: { status: number; ok: boolean; data: any; rawText: string };
    try {
      createRes = await lvFetchJson(`${LINKAVISTA_API_BASE}/publisher/sites`, cleanKey, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(payload),
      });
      if (createRes.status === 429 || createRes.status === 503) {
        await new Promise((r) => setTimeout(r, 1500));
        createRes = await lvFetchJson(`${LINKAVISTA_API_BASE}/publisher/sites`, cleanKey, {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify(payload),
        });
      }
    } catch (err) {
      results.push({
        siteId: s.id,
        domain: dom,
        status: 'failed',
        message: `Timeout/network error: ${err instanceof Error ? err.message : 'request failed'}`.slice(0, 180),
      });
      continue;
    }

    if (createRes.ok) {
      const createdObj = createRes.data?.data || createRes.data || {};
      const remoteId = createdObj?.id ? ` #${createdObj.id}` : '';
      const remoteStatus = createdObj?.status ? String(createdObj.status) : 'draft';
      const respSandbox = Boolean(isSandbox || createRes.data?.sandbox || createdObj?.sandbox);
      postOkCount += 1;
      if (respSandbox) {
        postSandboxCount += 1;
      } else {
        existingSet.add(dom);
        newlyConfirmedDomains.push(dom);
      }
      results.push({
        siteId: s.id,
        domain: dom,
        status: respSandbox ? 'failed' : 'added',
        message: respSandbox
          ? 'Linkavista returned Sandbox simulation (NOT saved). Switch to Real Mode on Linkavista.'
          : `Saved on Linkavista${remoteId} (${remoteStatus}, €${Math.round(gpCents / 100)} EUR). Verify ownership in Linkavista within 48h.`,
      });
    } else if (
      createRes.status === 409 ||
      /already_registered|already exists/i.test(JSON.stringify(createRes.data || createRes.rawText))
    ) {
      if (!isSandbox) {
        existingSet.add(dom);
        newlyConfirmedDomains.push(dom);
      }
      results.push({
        siteId: s.id,
        domain: dom,
        status: 'already_listed',
        message: 'Already registered on Linkavista (409 skipped).',
      });
    } else {
      results.push({
        siteId: s.id,
        domain: dom,
        status: 'failed',
        message: formatLinkavistaError(createRes),
      });
    }
  }

  if (postOkCount > 0 && postSandboxCount === postOkCount && !params.allowSandbox) {
    return {
      ok: false,
      sandbox: true,
      existingDomains: [],
      priceByDomain: cache.priceByDomain,
      results,
      error:
        'Linkavista returned SANDBOX simulation on site creation — ZERO sites were saved. Open Linkavista → Publisher API → click "Switch to real mode" and retry.',
      message: 'Stopped: Linkavista is returning Sandbox simulation instead of saving sites.',
    };
  }

  const addedCount = results.filter((r) => r.status === 'added').length;
  const skippedCount = results.filter((r) => r.status === 'already_listed' || r.status === 'skipped').length;
  const failedCount = results.filter((r) => r.status === 'failed').length;

  return {
    ok: true,
    sandbox: isSandbox,
    existingDomains: isSandbox ? [] : newlyConfirmedDomains,
    priceByDomain: cache.priceByDomain,
    results,
    message: `Linkavista (${isSandbox ? 'SANDBOX' : 'LIVE'}): ${addedCount} added, ${skippedCount} skipped, ${failedCount} failed.`,
  };
}
