import type {
  CustomLookupApiConfig,
  DomainPlatformComparison,
  PlatformCheckDiagnostic,
  PlatformOfferMatch,
} from '../src/types';

export type TrafficSourceFilter = 'any' | 'similarweb' | 'ahrefs';

export interface PlatformSearchFilters {
  rawQuery?: string;
  category?: string;
  country?: string;
  minDr?: number;
  maxPrice?: number;
  minTraffic?: number;
  trafficSource?: TrafficSourceFilter;
  selectedPlatforms?: string[];
}

function normalizeDomain(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split(':')[0];
}

export function isSafePublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function parseJsonOrSse(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((payload) => payload && payload !== '[DONE]');
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // Try earlier line
      }
    }
    return trimmed;
  }
}

function extractMcpTextPayload(rpcJson: unknown): unknown {
  if (!rpcJson || typeof rpcJson !== 'object') return rpcJson;
  const result = (rpcJson as { result?: unknown }).result ?? rpcJson;
  if (result && typeof result === 'object' && Array.isArray((result as { content?: unknown[] }).content)) {
    const texts: string[] = [];
    for (const part of (result as { content: Array<{ type?: string; text?: string }> }).content) {
      if (part?.text) texts.push(part.text);
    }
    const joined = texts.join('\n').trim();
    if (joined) {
      try {
        return JSON.parse(joined);
      } catch {
        return joined;
      }
    }
  }
  return result;
}

function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^0-9.-]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  if (val && typeof val === 'object' && 'amount' in val) {
    return toNumber((val as { amount?: unknown }).amount);
  }
  return 0;
}

const COUNTRY_ALIASES: Record<string, string[]> = {
  usa: ['united states', 'us'],
  us: ['united states', 'usa'],
  uk: ['united kingdom', 'great britain', 'gb'],
  gb: ['united kingdom', 'uk'],
  uae: ['united arab emirates'],
  pk: ['pakistan'],
  in: ['india'],
  ca: ['canada'],
  au: ['australia'],
  de: ['germany'],
  es: ['spain'],
  fr: ['france'],
  it: ['italy'],
  nl: ['netherlands'],
  br: ['brazil'],
};

function textMatchesFilter(value: string | undefined, filterQuery: string | undefined): boolean {
  const q = (filterQuery || '').trim().toLowerCase();
  if (!q) return true;
  if (!value) return true; // Keep if source omits field so pre-filtered API responses aren't dropped
  const v = value.toLowerCase();
  const terms = q
    .split(/[,/|]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  for (const t of terms) {
    if (v.includes(t)) return true;
    const aliases = COUNTRY_ALIASES[t];
    if (aliases && aliases.some((a) => v.includes(a))) return true;
  }
  return false;
}

function resolveEffectiveTraffic(params: {
  similarweb?: number;
  ahrefs?: number;
  semrush?: number;
  source?: TrafficSourceFilter;
}): number {
  const sw = Math.max(0, Number(params.similarweb || 0));
  const ah = Math.max(0, Number(params.ahrefs || 0));
  const sr = Math.max(0, Number(params.semrush || 0));
  if (params.source === 'similarweb') return sw;
  if (params.source === 'ahrefs') return ah;
  return Math.max(sw, ah, sr);
}

function extractGenericOffers(
  payload: unknown,
  platformId: string,
  platformName: string,
  searchTerms: string[],
  filters: {
    category?: string;
    country?: string;
    minDr?: number;
    maxPrice?: number;
    minTraffic?: number;
    trafficSource?: TrafficSourceFilter;
  },
  depth = 0
): PlatformOfferMatch[] {
  if (depth > 5 || payload == null) return [];
  const results: PlatformOfferMatch[] = [];

  const handleRecord = (obj: Record<string, unknown>) => {
    const rawDom =
      obj.domain ??
      obj.domain_name ??
      obj.name ??
      obj.rootUrl ??
      obj.root_url ??
      obj.website ??
      obj.site ??
      obj.host ??
      obj.url;

    if (typeof rawDom !== 'string') return;
    const dom = normalizeDomain(rawDom);
    if (!dom || !dom.includes('.')) return;

    const matchesSearch =
      searchTerms.length === 0 ||
      searchTerms.some((term) => dom.includes(term) || term.includes(dom));
    if (!matchesSearch) return;

    const gp =
      toNumber(obj.guestPostPrice) ||
      toNumber(obj.guest_post_price) ||
      toNumber(obj.article_price) ||
      toNumber(obj.post_price) ||
      toNumber(obj.publication_price) ||
      toNumber(obj.price) ||
      toNumber(obj.cost) ||
      0;

    const li =
      toNumber(obj.linkInsertionPrice) ||
      toNumber(obj.link_insertion_price) ||
      toNumber(obj.insertion_price) ||
      toNumber(obj.niche_edit_price) ||
      toNumber(obj.link_addition_price) ||
      0;

    const dr = toNumber(obj.dr) || toNumber(obj.ahrefs_dr) || 0;
    const da = toNumber(obj.da) || toNumber(obj.da_moz) || toNumber(obj.moz_da) || 0;
    const similarwebTraffic =
      toNumber(obj.similarweb_traffic) ||
      toNumber(obj.similarwebTraffic) ||
      toNumber(obj.monthly_traffic) ||
      toNumber(obj.traffic) ||
      0;
    const ahrefsTraffic =
      toNumber(obj.ahrefs_traffic) ||
      toNumber(obj.ahrefsTraffic) ||
      toNumber(obj.organic_traffic) ||
      toNumber(obj.ahrefs_organic_traffic) ||
      0;
    const semrushTraffic = toNumber(obj.semrush_org_traffic) || 0;
    const traffic = resolveEffectiveTraffic({
      similarweb: similarwebTraffic,
      ahrefs: ahrefsTraffic,
      semrush: semrushTraffic,
      source: filters.trafficSource,
    });
    const currency =
      typeof obj.currency === 'string' && obj.currency.trim()
        ? obj.currency.trim().toUpperCase().slice(0, 6)
        : 'USD';

    const niche =
      typeof obj.niche === 'string'
        ? obj.niche
        : typeof obj.category === 'string'
          ? obj.category
          : typeof obj.categories === 'string'
            ? obj.categories
            : undefined;
    const country = typeof obj.country === 'string' ? obj.country : undefined;

    if (filters.minDr && dr > 0 && dr < filters.minDr) return;
    if (filters.maxPrice && gp > 0 && gp > filters.maxPrice) return;
    if (filters.minTraffic && filters.minTraffic > 0 && traffic > 0 && traffic < filters.minTraffic) return;
    if (filters.category && niche && !textMatchesFilter(niche, filters.category)) return;
    if (filters.country && country && !textMatchesFilter(country, filters.country)) return;

    results.push({
      platformId,
      platformName,
      domain: dom,
      domainVisible: true,
      guestPostPrice: Math.round(gp * 100) / 100,
      linkInsertionPrice: Math.round(li * 100) / 100,
      currency,
      dr,
      da,
      traffic,
      similarwebTraffic: similarwebTraffic > 0 ? similarwebTraffic : undefined,
      ahrefsTraffic: ahrefsTraffic > 0 ? ahrefsTraffic : undefined,
      linkType:
        typeof obj.link_type === 'string'
          ? obj.link_type
          : typeof obj.linkType === 'string'
            ? obj.linkType
            : 'dofollow',
      niche,
      language: typeof obj.language === 'string' ? obj.language : undefined,
      country,
      listingUrl: typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url) ? obj.url : undefined,
      remoteSiteId:
        obj.id != null ? String(obj.id) : obj.mediaId != null ? String(obj.mediaId) : undefined,
    });
  };

  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        handleRecord(item as Record<string, unknown>);
      }
      results.push(
        ...extractGenericOffers(item, platformId, platformName, searchTerms, filters, depth + 1)
      );
    }
  } else if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    handleRecord(obj);
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        results.push(
          ...extractGenericOffers(val, platformId, platformName, searchTerms, filters, depth + 1)
        );
      }
    }
  }

  const dedup = new Map<string, PlatformOfferMatch>();
  for (const r of results) {
    const existing = dedup.get(r.domain);
    if (!existing || r.guestPostPrice > existing.guestPostPrice) {
      dedup.set(r.domain, r);
    }
  }
  return Array.from(dedup.values());
}

// Cached Collaborator.pro dictionaries to avoid repeated requests
let collabDictCache: {
  categories: Array<{ id: number; name: string }>;
  countries: Array<{ id: number; name: string }>;
  fetchedAt: number;
} | null = null;

async function getCollaboratorDictionaries(apiKey: string) {
  const now = Date.now();
  if (collabDictCache && now - collabDictCache.fetchedAt < 30 * 60 * 1000) {
    return collabDictCache;
  }
  const headers = {
    'X-Api-Key': apiKey.trim(),
    Accept: 'application/json',
  };
  const [catsRes, ctryRes] = await Promise.all([
    fetch('https://collaborator.pro/api/v2/public/dictionary/categories', { headers }),
    fetch('https://collaborator.pro/api/v2/public/dictionary/countries', { headers }),
  ]);
  const catsJson = catsRes.ok ? ((await catsRes.json()) as { items?: Array<{ id: number; name: string }> }) : { items: [] };
  const ctryJson = ctryRes.ok ? ((await ctryRes.json()) as { items?: Array<{ id: number; name: string }> }) : { items: [] };

  collabDictCache = {
    categories: Array.isArray(catsJson.items) ? catsJson.items : [],
    countries: Array.isArray(ctryJson.items) ? ctryJson.items : [],
    fetchedAt: now,
  };
  return collabDictCache;
}

function resolveDictionaryIds(
  query: string | undefined,
  items: Array<{ id: number; name: string }>
): number[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  const tokens = q
    .split(/[,/|]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const matched = new Set<number>();
  for (const tok of tokens) {
    const candidates = [tok, ...(COUNTRY_ALIASES[tok] || [])];
    for (const item of items) {
      const name = item.name.toLowerCase();
      if (candidates.some((c) => name === c || name.includes(c) || (c.length >= 4 && c.includes(name)))) {
        matched.add(item.id);
      }
    }
  }
  return Array.from(matched).slice(0, 10);
}

export async function testCollaboratorToken(apiKey: string): Promise<{
  ok: boolean;
  accountRole?: string;
  tools?: string[];
  message: string;
}> {
  const cleanKey = apiKey.trim();
  if (cleanKey.length < 8) {
    return { ok: false, message: 'Collaborator API key is missing or too short.' };
  }
  try {
    const resp = await fetch('https://collaborator.pro/api/v2/public/me/capabilities', {
      method: 'GET',
      headers: {
        'X-Api-Key': cleanKey,
        Accept: 'application/json',
      },
    });
    const text = await resp.text();
    const json = parseJsonOrSse(text) as {
      account_role?: string;
      tools?: string[];
      detail?: string;
      title?: string;
    } | null;

    if (!resp.ok) {
      return {
        ok: false,
        message: json?.detail || json?.title || `Collaborator API returned HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      accountRole: json?.account_role || 'customer',
      tools: Array.isArray(json?.tools) ? json.tools : [],
      message: `Connected (${json?.account_role || 'customer'}): ${(json?.tools || []).join(', ')}`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Collaborator connection failed',
    };
  }
}

async function searchCollaboratorCatalog(
  apiKey: string,
  searchTerms: string[],
  filters: {
    category?: string;
    country?: string;
    minDr?: number;
    maxPrice?: number;
    minTraffic?: number;
    trafficSource?: TrafficSourceFilter;
  }
): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const offers: PlatformOfferMatch[] = [];

  try {
    let categoryIds: number[] = [];
    let countryIds: number[] = [];
    if (filters.category || filters.country) {
      const dicts = await getCollaboratorDictionaries(apiKey);
      categoryIds = resolveDictionaryIds(filters.category, dicts.categories);
      countryIds = resolveDictionaryIds(filters.country, dicts.countries);
    }

    const queriesToRun = searchTerms.length > 0 ? searchTerms.slice(0, 500) : [''];
    const seenIds = new Set<string>();

    // Determine traffic modes to query on Collaborator v2:
    // - `traffic` is Similarweb monthly visits in THOUSANDS (e.g. 50 => 50,000)
    // - `ahrefs_traffic_min` is exact Ahrefs organic_traffic
    // For "any" (Similarweb OR Ahrefs), run both passes when no domain search term is fixed so sites matching either are returned!
    const trafficModes: Array<'none' | 'similarweb' | 'ahrefs'> =
      filters.minTraffic && filters.minTraffic > 0 && searchTerms.length === 0
        ? filters.trafficSource === 'similarweb'
          ? ['similarweb']
          : filters.trafficSource === 'ahrefs'
            ? ['ahrefs']
            : ['similarweb', 'ahrefs']
        : ['none'];

    const fetchPage = async (term: string, tMode: 'none' | 'similarweb' | 'ahrefs') => {
      const url = new URL('https://collaborator.pro/api/v2/public/creator/list');
      url.searchParams.set('per_page', searchTerms.length === 0 ? '40' : '20');
      if (term) url.searchParams.set('url', term);
      for (const cid of categoryIds) url.searchParams.append('categories[]', String(cid));
      for (const cy of countryIds) url.searchParams.append('country_ids[]', String(cy));
      if (filters.minDr && filters.minDr > 0) url.searchParams.set('ahrefs_dr_min', String(filters.minDr));
      if (filters.maxPrice && filters.maxPrice > 0) url.searchParams.set('price_max', String(filters.maxPrice));

      if (tMode === 'similarweb' && filters.minTraffic && filters.minTraffic > 0) {
        const thousands = Math.max(0.1, Number((filters.minTraffic / 1000).toFixed(2)));
        url.searchParams.set('traffic', String(thousands));
      } else if (tMode === 'ahrefs' && filters.minTraffic && filters.minTraffic > 0) {
        url.searchParams.set('ahrefs_traffic_min', String(Math.round(filters.minTraffic)));
      }

      if (filters.category && categoryIds.length === 0) {
        url.searchParams.append('keywords[]', filters.category.trim());
      }

      const resp = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'X-Api-Key': apiKey.trim(),
          Accept: 'application/json',
        },
      });
      const text = await resp.text();
      return { resp, text };
    };

    for (let qi = 0; qi < queriesToRun.length; qi++) {
      const term = queriesToRun[qi];
      if (qi > 0 && queriesToRun.length > 5) {
        await new Promise((r) => setTimeout(r, 120));
      }
      const responses = await Promise.all(trafficModes.map((m) => fetchPage(term, m)));
      for (const { resp, text } of responses) {
        if (!resp.ok) {
          const errJson = parseJsonOrSse(text) as { detail?: string; title?: string } | null;
          if (responses.every((r) => !r.resp.ok)) {
            return {
              offers,
              diagnostic: {
                platformId: 'collaborator',
                platformName: 'Collaborator.pro',
                ok: false,
                matchCount: offers.length,
                message: errJson?.detail || errJson?.title || `HTTP ${resp.status}`,
              },
            };
          }
          continue;
        }

        const json = parseJsonOrSse(text) as {
          items?: Array<{
            id?: number;
            name?: string;
            is_domain_visible?: boolean;
            url?: string;
            dr?: number | null;
            da_moz?: number | null;
            traffic?: number | null;
            organic_traffic?: number | null;
            semrush_org_traffic?: number | null;
            placement_speed?: number | null;
            categories?: Array<{ name?: string }>;
            country?: Array<{ name?: string }>;
            site_languages?: Array<{ name?: string }>;
            prices?: Array<{
              name?: string;
              format_id?: number;
              price_publication?: { amount?: string; currency?: string } | null;
              price_spelling?: { amount?: string; currency?: string } | null;
              price_total?: { amount?: string; currency?: string } | null;
              link_type?: string | null;
            }>;
          }>;
        } | null;

        for (const item of json?.items || []) {
          const visible = item.is_domain_visible !== false;
          const dom = visible
            ? normalizeDomain(item.name || '')
            : term
              ? `${term} (Hidden #${item.id})`
              : `hidden-site-${item.id}.collaborator`;
          const dedupKey = `${item.id}_${dom}`;
          if (!dom || seenIds.has(dedupKey)) continue;

          const similarwebTraffic = Number(item.traffic || 0);
          const ahrefsTraffic = Number(item.organic_traffic || 0);
          const semrushTraffic = Number(item.semrush_org_traffic || 0);
          const effectiveTraffic = resolveEffectiveTraffic({
            similarweb: similarwebTraffic,
            ahrefs: ahrefsTraffic,
            semrush: semrushTraffic,
            source: filters.trafficSource,
          });

          if (filters.minTraffic && filters.minTraffic > 0 && effectiveTraffic < filters.minTraffic) {
            continue;
          }

          seenIds.add(dedupKey);

          const articlePrice = (item.prices || []).find(
            (p) => p.format_id === 1 || /article/i.test(p.name || '')
          );
          const liPrice = (item.prices || []).find(
            (p) => p.format_id === 8 || /insertion/i.test(p.name || '')
          );
          const gpAmount = toNumber(articlePrice?.price_publication?.amount);
          const liAmount = toNumber(liPrice?.price_publication?.amount);
          const writingAmount = toNumber(articlePrice?.price_spelling?.amount);
          const totalAmount = toNumber(articlePrice?.price_total?.amount);
          const currency =
            articlePrice?.price_publication?.currency ||
            liPrice?.price_publication?.currency ||
            'USD';

          offers.push({
            platformId: 'collaborator',
            platformName: 'Collaborator.pro',
            domain: dom,
            domainVisible: visible,
            guestPostPrice: gpAmount,
            linkInsertionPrice: liAmount,
            writingPrice: writingAmount > 0 ? writingAmount : undefined,
            totalPrice: totalAmount > 0 ? totalAmount : undefined,
            currency,
            dr: Number(item.dr || 0),
            da: Number(item.da_moz || 0),
            traffic: effectiveTraffic,
            similarwebTraffic: similarwebTraffic > 0 ? similarwebTraffic : undefined,
            ahrefsTraffic: ahrefsTraffic > 0 ? ahrefsTraffic : undefined,
            linkType: articlePrice?.link_type || liPrice?.link_type || 'dofollow',
            turnaroundDays: item.placement_speed ? Number(item.placement_speed) : undefined,
            niche: (item.categories || []).map((c) => c.name).filter(Boolean).slice(0, 3).join(', '),
            language: (item.site_languages || []).map((l) => l.name).filter(Boolean).join(', '),
            country: (item.country || []).map((c) => c.name).filter(Boolean).join(', '),
            listingUrl: item.url || undefined,
            remoteSiteId: item.id != null ? String(item.id) : undefined,
          });
        }
      }
    }

    return {
      offers,
      diagnostic: {
        platformId: 'collaborator',
        platformName: 'Collaborator.pro',
        ok: true,
        matchCount: offers.length,
        message: offers.length > 0 ? `Found ${offers.length} site(s)` : 'Connected (0 matches)',
      },
    };
  } catch (error) {
    return {
      offers,
      diagnostic: {
        platformId: 'collaborator',
        platformName: 'Collaborator.pro',
        ok: false,
        matchCount: 0,
        message: error instanceof Error ? error.message : 'Collaborator lookup error',
      },
    };
  }
}

async function queryMcpCatalogEndpoint(params: {
  platformId: string;
  platformName: string;
  endpointUrl: string;
  apiKey: string;
  authScheme: 'bearer' | 'x_api_key';
  searchTerms: string[];
  filters: {
    category?: string;
    country?: string;
    minDr?: number;
    maxPrice?: number;
    minTraffic?: number;
    trafficSource?: TrafficSourceFilter;
  };
}): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const { platformId, platformName, endpointUrl, apiKey, authScheme, searchTerms, filters } = params;
  if (!isSafePublicHttpUrl(endpointUrl)) {
    return {
      offers: [],
      diagnostic: {
        platformId,
        platformName,
        ok: false,
        matchCount: 0,
        message: 'Invalid or non-public MCP URL',
      },
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (apiKey.trim()) {
    if (authScheme === 'x_api_key') {
      headers['X-Api-Key'] = apiKey.trim();
    } else {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }
  }

  try {
    const listResp = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      }),
    });

    const listText = await listResp.text();
    if (!listResp.ok) {
      return {
        offers: [],
        diagnostic: {
          platformId,
          platformName,
          ok: false,
          matchCount: 0,
          message: `MCP HTTP ${listResp.status}: ${listText.slice(0, 120)}`,
        },
      };
    }

    const listJson = parseJsonOrSse(listText) as {
      result?: {
        tools?: Array<{
          name: string;
          inputSchema?: { properties?: Record<string, unknown> };
        }>;
      };
    } | null;

    const tools = listJson?.result?.tools || [];
    const preferredTool =
      tools.find((t) =>
        /search_catalog|search_publisher|search_site|search_website|find_site/i.test(t.name)
      ) ||
      tools.find((t) => /search|catalog|website|site|offering|media|list/i.test(t.name)) ||
      tools[0];

    if (!preferredTool) {
      return {
        offers: [],
        diagnostic: {
          platformId,
          platformName,
          ok: true,
          matchCount: 0,
          message: 'Connected MCP server, but no search/site tool was exposed',
        },
      };
    }

    const propKeys = Object.keys(preferredTool.inputSchema?.properties || {});
    const allOffers: PlatformOfferMatch[] = [];
    const termsToRun = searchTerms.length > 0 ? searchTerms.slice(0, 500) : [''];

    for (const term of termsToRun) {
      const args: Record<string, unknown> = {};
      if (term) {
        if (propKeys.includes('domain')) args.domain = term;
        else if (propKeys.includes('url')) args.url = term;
        else if (propKeys.includes('query')) args.query = term;
        else if (propKeys.includes('search')) args.search = term;
        else if (propKeys.includes('keyword')) args.keyword = term;
        else if (propKeys.includes('q')) args.q = term;
      }
      if (filters.category) {
        if (propKeys.includes('category')) args.category = filters.category;
        else if (propKeys.includes('niche')) args.niche = filters.category;
        else if (propKeys.includes('topic')) args.topic = filters.category;
      }
      if (filters.country) {
        if (propKeys.includes('country')) args.country = filters.country;
        else if (propKeys.includes('language')) args.language = filters.country;
      }
      if (filters.minDr && filters.minDr > 0) {
        if (propKeys.includes('dr_min')) args.dr_min = filters.minDr;
        else if (propKeys.includes('min_dr')) args.min_dr = filters.minDr;
      }
      if (filters.maxPrice && filters.maxPrice > 0) {
        if (propKeys.includes('price_max')) args.price_max = filters.maxPrice;
        else if (propKeys.includes('max_price')) args.max_price = filters.maxPrice;
      }
      if (filters.minTraffic && filters.minTraffic > 0) {
        if (propKeys.includes('traffic_min')) args.traffic_min = filters.minTraffic;
        else if (propKeys.includes('min_traffic')) args.min_traffic = filters.minTraffic;
        else if (propKeys.includes('ahrefs_traffic_min')) args.ahrefs_traffic_min = filters.minTraffic;
      }

      const callResp = await fetch(endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: preferredTool.name, arguments: args },
        }),
      });
      const callText = await callResp.text();
      if (!callResp.ok) continue;
      const rpcJson = parseJsonOrSse(callText);
      const unwrapped = extractMcpTextPayload(rpcJson);
      allOffers.push(
        ...extractGenericOffers(unwrapped, platformId, platformName, searchTerms, filters)
      );
    }

    const dedup = new Map<string, PlatformOfferMatch>();
    for (const o of allOffers) dedup.set(o.domain, o);
    const finalOffers = Array.from(dedup.values());

    return {
      offers: finalOffers,
      diagnostic: {
        platformId,
        platformName,
        ok: true,
        matchCount: finalOffers.length,
        message: `Connected (${preferredTool.name}) · ${finalOffers.length} site(s)`,
      },
    };
  } catch (error) {
    return {
      offers: [],
      diagnostic: {
        platformId,
        platformName,
        ok: false,
        matchCount: 0,
        message: error instanceof Error ? error.message : 'MCP lookup failed',
      },
    };
  }
}

async function searchGrowwerCatalog(
  apiKey: string,
  searchTerms: string[],
  filters: {
    category?: string;
    country?: string;
    minDr?: number;
    maxPrice?: number;
    minTraffic?: number;
    trafficSource?: TrafficSourceFilter;
  }
): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const headers = {
    Authorization: `Bearer ${apiKey.trim()}`,
    Accept: 'application/json',
  };

  try {
    const offers: PlatformOfferMatch[] = [];
    const sellerResp = await fetch('https://tool.growwer.com/api/v1/seller/medias', {
      method: 'GET',
      headers,
    });

    if (!sellerResp.ok) {
      return {
        offers: [],
        diagnostic: {
          platformId: 'growwer',
          platformName: 'Growwer',
          ok: false,
          matchCount: 0,
          message: `Growwer API HTTP ${sellerResp.status}`,
        },
      };
    }

    const sellerJson = (await sellerResp.json()) as {
      items?: Array<Record<string, unknown>>;
    };

    const parseGrowwerMedia = (item: Record<string, unknown>, projectId?: string) => {
      const dom = normalizeDomain(String(item.rootUrl || item.domain || item.url || ''));
      if (!dom) return;
      if (searchTerms.length > 0 && !searchTerms.some((t) => dom.includes(t) || t.includes(dom))) {
        return;
      }

      const postOffer = item.postOffer as
        | {
            pricingOptions?: Array<{
              linkType?: string;
              feeWhenSellerWritesPost?: { amount?: number; currency?: string };
            }>;
          }
        | undefined;
      const linkAdditionOffer = item.linkAdditionOffer as
        | {
            pricingOptions?: Array<{
              fee?: { amount?: number; currency?: string };
            }>;
          }
        | undefined;

      const gpCents = Number(postOffer?.pricingOptions?.[0]?.feeWhenSellerWritesPost?.amount || 0);
      const liCents = Number(linkAdditionOffer?.pricingOptions?.[0]?.fee?.amount || 0);
      const gpMajor = gpCents > 0 ? Math.round(gpCents) / 100 : toNumber(item.price);
      const liMajor = liCents > 0 ? Math.round(liCents) / 100 : 0;
      const currency = postOffer?.pricingOptions?.[0]?.feeWhenSellerWritesPost?.currency || 'EUR';

      const dr = toNumber(item.dr);
      const da = toNumber(item.da);
      const similarwebTraffic =
        toNumber(item.similarwebTraffic) || toNumber(item.similarweb_traffic) || toNumber(item.traffic);
      const ahrefsTraffic =
        toNumber(item.ahrefsTraffic) || toNumber(item.ahrefs_traffic) || toNumber(item.organicTraffic) || toNumber(item.organic_traffic);
      const traffic = resolveEffectiveTraffic({
        similarweb: similarwebTraffic,
        ahrefs: ahrefsTraffic,
        source: filters.trafficSource,
      });
      const countryStr = typeof item.country === 'string' ? item.country : undefined;
      const topicsRaw = Array.isArray(item.topics)
        ? item.topics
            .map((t) => (typeof t === 'string' ? t : (t as { name?: string })?.name || ''))
            .filter(Boolean)
            .join(', ')
        : typeof item.niche === 'string'
          ? item.niche
          : undefined;

      if (filters.minDr && dr > 0 && dr < filters.minDr) return;
      if (filters.maxPrice && gpMajor > 0 && gpMajor > filters.maxPrice) return;
      if (filters.minTraffic && filters.minTraffic > 0 && traffic > 0 && traffic < filters.minTraffic) return;
      if (filters.category && topicsRaw && !textMatchesFilter(topicsRaw, filters.category)) return;
      if (filters.country && countryStr && !textMatchesFilter(countryStr, filters.country)) return;

      offers.push({
        platformId: 'growwer',
        platformName: 'Growwer',
        domain: dom,
        domainVisible: true,
        guestPostPrice: gpMajor,
        linkInsertionPrice: liMajor,
        currency,
        dr,
        da,
        traffic,
        similarwebTraffic: similarwebTraffic > 0 ? similarwebTraffic : undefined,
        ahrefsTraffic: ahrefsTraffic > 0 ? ahrefsTraffic : undefined,
        linkType: postOffer?.pricingOptions?.[0]?.linkType || 'dofollow',
        niche: topicsRaw,
        country: countryStr,
        language: typeof item.language === 'string' ? item.language : undefined,
        listingUrl: 'https://tool.growwer.com',
        remoteSiteId: item.id != null ? String(item.id) : undefined,
        remoteProjectId: projectId,
      });
    };

    for (const item of sellerJson.items || []) {
      parseGrowwerMedia(item);
    }

    try {
      const projResp = await fetch('https://tool.growwer.com/api/v1/projects', {
        method: 'GET',
        headers,
      });
      if (projResp.ok) {
        const projJson = (await projResp.json()) as { items?: Array<{ id?: string }> };
        const firstProjectId = projJson?.items?.[0]?.id;
        if (firstProjectId) {
          const buyerUrl = new URL(
            `https://tool.growwer.com/api/v1/projects/${encodeURIComponent(firstProjectId)}/medias`
          );
          buyerUrl.searchParams.set('perPage', '100');
          if (filters.minDr && filters.minDr > 0) buyerUrl.searchParams.set('minDr', String(filters.minDr));
          if (filters.maxPrice && filters.maxPrice > 0) {
            buyerUrl.searchParams.set('maxPrice', String(filters.maxPrice));
          }
          const buyerResp = await fetch(buyerUrl.toString(), { method: 'GET', headers });
          if (buyerResp.ok) {
            const buyerJson = (await buyerResp.json()) as {
              items?: Array<Record<string, unknown>>;
            };
            for (const item of buyerJson.items || []) {
              parseGrowwerMedia(item, firstProjectId);
            }
          }
        }
      }
    } catch {
      // Optional buyer catalog scan
    }

    const dedup = new Map<string, PlatformOfferMatch>();
    for (const o of offers) dedup.set(o.domain, o);
    const finalOffers = Array.from(dedup.values());

    return {
      offers: finalOffers,
      diagnostic: {
        platformId: 'growwer',
        platformName: 'Growwer',
        ok: true,
        matchCount: finalOffers.length,
        message: `Connected · ${finalOffers.length} site(s)`,
      },
    };
  } catch (error) {
    return {
      offers: [],
      diagnostic: {
        platformId: 'growwer',
        platformName: 'Growwer',
        ok: false,
        matchCount: 0,
        message: error instanceof Error ? error.message : 'Growwer lookup failed',
      },
    };
  }
}

async function searchLinkwatcherCatalog(
  apiKey: string,
  searchTerms: string[],
  filters: {
    category?: string;
    country?: string;
    minDr?: number;
    maxPrice?: number;
    minTraffic?: number;
    trafficSource?: TrafficSourceFilter;
  }
): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const cleanKey = apiKey.trim();
  const headers = {
    Authorization: `Bearer ${cleanKey}`,
    Accept: 'application/json',
  };

  try {
    const firstTerm = searchTerms[0] || '';
    const candidateUrls = [
      'https://app.linkwatcher.io/api/v1/catalog',
      'https://api.linkwatcher.io/v1/catalog',
    ];

    for (const base of candidateUrls) {
      try {
        const u = new URL(base);
        if (firstTerm) u.searchParams.set('search', firstTerm);
        if (filters.category) u.searchParams.set('category', filters.category);
        if (filters.country) u.searchParams.set('country', filters.country);
        if (filters.minDr && filters.minDr > 0) u.searchParams.set('min_dr', String(filters.minDr));
        if (filters.maxPrice && filters.maxPrice > 0) {
          u.searchParams.set('max_price', String(filters.maxPrice));
        }
        if (filters.minTraffic && filters.minTraffic > 0) {
          u.searchParams.set('min_traffic', String(filters.minTraffic));
        }
        const resp = await fetch(u.toString(), { method: 'GET', headers });
        if (resp.ok) {
          const text = await resp.text();
          const json = parseJsonOrSse(text);
          const offers = extractGenericOffers(
            json,
            'linkwatcher',
            'Linkwatcher',
            searchTerms,
            filters
          );
          return {
            offers,
            diagnostic: {
              platformId: 'linkwatcher',
              platformName: 'Linkwatcher',
              ok: true,
              matchCount: offers.length,
              message: `Connected API · ${offers.length} site(s)`,
            },
          };
        }
      } catch {
        // Try next endpoint
      }
    }

    return await queryMcpCatalogEndpoint({
      platformId: 'linkwatcher',
      platformName: 'Linkwatcher',
      endpointUrl: 'https://app.linkwatcher.io/mcp',
      apiKey: cleanKey,
      authScheme: 'bearer',
      searchTerms,
      filters,
    });
  } catch (error) {
    return {
      offers: [],
      diagnostic: {
        platformId: 'linkwatcher',
        platformName: 'Linkwatcher',
        ok: false,
        matchCount: 0,
        message: error instanceof Error ? error.message : 'Linkwatcher lookup failed',
      },
    };
  }
}

async function searchCustomRestEndpoint(
  cfg: CustomLookupApiConfig,
  searchTerms: string[],
  filters: {
    category?: string;
    country?: string;
    minDr?: number;
    maxPrice?: number;
    minTraffic?: number;
    trafficSource?: TrafficSourceFilter;
  }
): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  if (!isSafePublicHttpUrl(cfg.endpointUrl)) {
    return {
      offers: [],
      diagnostic: {
        platformId: cfg.id,
        platformName: cfg.name,
        ok: false,
        matchCount: 0,
        message: 'Endpoint URL must be a valid public http(s) URL',
      },
    };
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cfg.apiKey.trim()) {
    if (cfg.authScheme === 'x_api_key') headers['X-Api-Key'] = cfg.apiKey.trim();
    else headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`;
  }

  try {
    const offers: PlatformOfferMatch[] = [];
    const termsToRun = searchTerms.length > 0 ? searchTerms.slice(0, 500) : [''];

    for (const term of termsToRun) {
      let targetUrl = cfg.endpointUrl.trim();
      if (targetUrl.includes('{domain}')) {
        targetUrl = targetUrl.replace(/\{domain\}/g, encodeURIComponent(term));
      } else {
        const u = new URL(targetUrl);
        if (term) {
          u.searchParams.set('domain', term);
          u.searchParams.set('q', term);
        }
        if (filters.category) u.searchParams.set('category', filters.category);
        if (filters.country) u.searchParams.set('country', filters.country);
        if (filters.minDr && filters.minDr > 0) u.searchParams.set('min_dr', String(filters.minDr));
        if (filters.maxPrice && filters.maxPrice > 0) {
          u.searchParams.set('max_price', String(filters.maxPrice));
        }
        if (filters.minTraffic && filters.minTraffic > 0) {
          u.searchParams.set('min_traffic', String(filters.minTraffic));
        }
        targetUrl = u.toString();
      }
      if (!isSafePublicHttpUrl(targetUrl)) continue;

      const resp = await fetch(targetUrl, { method: 'GET', headers });
      if (!resp.ok) {
        return {
          offers,
          diagnostic: {
            platformId: cfg.id,
            platformName: cfg.name,
            ok: false,
            matchCount: offers.length,
            message: `HTTP ${resp.status}`,
          },
        };
      }
      const txt = await resp.text();
      const json = parseJsonOrSse(txt);
      offers.push(...extractGenericOffers(json, cfg.id, cfg.name, searchTerms, filters));
    }

    const dedup = new Map<string, PlatformOfferMatch>();
    for (const o of offers) dedup.set(o.domain, o);
    const finalOffers = Array.from(dedup.values());

    return {
      offers: finalOffers,
      diagnostic: {
        platformId: cfg.id,
        platformName: cfg.name,
        ok: true,
        matchCount: finalOffers.length,
        message: `Connected REST · ${finalOffers.length} site(s)`,
      },
    };
  } catch (error) {
    return {
      offers: [],
      diagnostic: {
        platformId: cfg.id,
        platformName: cfg.name,
        ok: false,
        matchCount: 0,
        message: error instanceof Error ? error.message : 'Custom API lookup failed',
      },
    };
  }
}

async function searchLinkioFullApiAndMcp(
  apiKey: string,
  accessMode: 'full_api' | 'mcp' | undefined,
  searchTerms: string[],
  filters: {
    category?: string;
    country?: string;
    minDr?: number;
    maxPrice?: number;
    minTraffic?: number;
    trafficSource?: TrafficSourceFilter;
  }
): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const cleanKey = apiKey.trim();
  const useFullApi = accessMode === 'full_api' || (accessMode !== 'mcp' && cleanKey.startsWith('acc_'));

  const mcpPromise = queryMcpCatalogEndpoint({
    platformId: 'linkio',
    platformName: 'Linkio',
    endpointUrl: 'https://mcp.linkio.com/mcp',
    apiKey: cleanKey,
    authScheme: 'bearer',
    searchTerms,
    filters,
  });

  if (!useFullApi) {
    return mcpPromise;
  }

  const restHeaders = {
    Authorization: `Bearer ${cleanKey}`,
    'X-API-Key': cleanKey,
    Accept: 'application/json',
  };

  const restEndpoints = [
    'https://www.linkio.com/api/websites',
    'https://www.linkio.com/api/publisher-offerings',
    'https://www.linkio.com/api/publisher/offerings',
  ];

  const restOffers: PlatformOfferMatch[] = [];
  let restConnected = false;

  for (const endpoint of restEndpoints) {
    try {
      const u = new URL(endpoint);
      if (searchTerms.length === 1 && searchTerms[0]) {
        u.searchParams.set('domain', searchTerms[0]);
      }
      const resp = await fetch(u.toString(), { method: 'GET', headers: restHeaders });
      if (!resp.ok) continue;
      restConnected = true;
      const json = parseJsonOrSse(await resp.text());
      restOffers.push(
        ...extractGenericOffers(json, 'linkio', 'Linkio', searchTerms, filters)
      );
    } catch {
      // Try next Linkio REST endpoint
    }
  }

  const mcpRes = await mcpPromise;
  const merged = new Map<string, PlatformOfferMatch>();
  for (const o of [...mcpRes.offers, ...restOffers]) {
    const existing = merged.get(o.domain);
    if (!existing || o.guestPostPrice > existing.guestPostPrice) {
      merged.set(o.domain, o);
    }
  }
  const finalOffers = Array.from(merged.values());
  const ok = mcpRes.diagnostic.ok || restConnected;

  return {
    offers: finalOffers,
    diagnostic: {
      platformId: 'linkio',
      platformName: 'Linkio',
      ok,
      matchCount: finalOffers.length,
      message: restConnected
        ? `Linkio Full API + MCP · ${finalOffers.length} site(s)`
        : mcpRes.diagnostic.message,
    },
  };
}

export async function runMultiPlatformCheck(params: {
  filters: PlatformSearchFilters;
  secrets: {
    collaboratorApiKey?: string;
    linkioApiKey?: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    growwerApiKey?: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
  };
}): Promise<{
  searchTerms: string[];
  comparisons: DomainPlatformComparison[];
  diagnostics: PlatformCheckDiagnostic[];
}> {
  const { filters, secrets } = params;
  const searchTerms = Array.from(
    new Set(
      (filters.rawQuery || '')
        .split(/[\r\n,;\s]+/)
        .map((s) => normalizeDomain(s))
        .filter((s) => s.length >= 2)
    )
  ).slice(0, 500);

  const hasFilters = Boolean(
    searchTerms.length > 0 ||
      filters.category?.trim() ||
      filters.country?.trim() ||
      (filters.minDr && filters.minDr > 0) ||
      (filters.maxPrice && filters.maxPrice > 0) ||
      (filters.minTraffic && filters.minTraffic > 0)
  );
  if (!hasFilters) {
    return { searchTerms: [], comparisons: [], diagnostics: [] };
  }

  const selectedSet =
    Array.isArray(filters.selectedPlatforms) && filters.selectedPlatforms.length > 0
      ? new Set(filters.selectedPlatforms)
      : null;

  const isSelected = (id: string) => !selectedSet || selectedSet.has(id);

  const cleanFilters = {
    category: filters.category?.trim() || undefined,
    country: filters.country?.trim() || undefined,
    minDr: filters.minDr && Number.isFinite(filters.minDr) ? Number(filters.minDr) : undefined,
    maxPrice:
      filters.maxPrice && Number.isFinite(filters.maxPrice) ? Number(filters.maxPrice) : undefined,
    minTraffic:
      filters.minTraffic && Number.isFinite(filters.minTraffic)
        ? Number(filters.minTraffic)
        : undefined,
    trafficSource: (filters.trafficSource || 'any') as TrafficSourceFilter,
  };

  const tasks: Array<
    Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }>
  > = [];

  if (secrets.collaboratorApiKey?.trim() && isSelected('collaborator')) {
    tasks.push(searchCollaboratorCatalog(secrets.collaboratorApiKey, searchTerms, cleanFilters));
  }
  if (secrets.linkioApiKey?.trim() && isSelected('linkio')) {
    tasks.push(
      searchLinkioFullApiAndMcp(
        secrets.linkioApiKey,
        secrets.linkioAccessMode,
        searchTerms,
        cleanFilters
      )
    );
  }
  if (secrets.growwerApiKey?.trim() && isSelected('growwer')) {
    tasks.push(searchGrowwerCatalog(secrets.growwerApiKey, searchTerms, cleanFilters));
  }
  if (secrets.linkwatcherApiKey?.trim() && isSelected('linkwatcher')) {
    tasks.push(searchLinkwatcherCatalog(secrets.linkwatcherApiKey, searchTerms, cleanFilters));
  }
  for (const cfg of secrets.customLookupApis || []) {
    if (!cfg.enabled || !cfg.endpointUrl?.trim()) continue;
    const matchedSelection = isSelected(cfg.id) || (cfg.platformId ? isSelected(cfg.platformId) : false);
    if (!matchedSelection) continue;
    if (cfg.protocol === 'rest_get' || cfg.protocol === 'full_api') {
      tasks.push(searchCustomRestEndpoint(cfg, searchTerms, cleanFilters));
    } else {
      tasks.push(
        queryMcpCatalogEndpoint({
          platformId: cfg.id,
          platformName: cfg.name,
          endpointUrl: cfg.endpointUrl,
          apiKey: cfg.apiKey,
          authScheme: cfg.authScheme || 'bearer',
          searchTerms,
          filters: cleanFilters,
        })
      );
    }
  }

  const settled = await Promise.all(tasks);
  const allOffers: PlatformOfferMatch[] = [];
  const diagnostics: PlatformCheckDiagnostic[] = [];

  for (const res of settled) {
    allOffers.push(...res.offers);
    diagnostics.push(res.diagnostic);
  }

  const byDomain = new Map<string, PlatformOfferMatch[]>();
  for (const offer of allOffers) {
    const key = offer.domain.toLowerCase();
    const list = byDomain.get(key) || [];
    list.push(offer);
    byDomain.set(key, list);
  }

  const comparisons: DomainPlatformComparison[] = [];
  for (const [domain, offers] of byDomain.entries()) {
    const sortedOffers = [...offers].sort((a, b) => {
      const pa = a.guestPostPrice || a.linkInsertionPrice || Number.MAX_SAFE_INTEGER;
      const pb = b.guestPostPrice || b.linkInsertionPrice || Number.MAX_SAFE_INTEGER;
      return pa - pb;
    });
    const gpPrices = sortedOffers.map((o) => o.guestPostPrice).filter((p) => p > 0);
    const liPrices = sortedOffers.map((o) => o.linkInsertionPrice).filter((p) => p > 0);
    const swMax = Math.max(...sortedOffers.map((o) => o.similarwebTraffic || 0), 0);
    const ahMax = Math.max(...sortedOffers.map((o) => o.ahrefsTraffic || 0), 0);

    comparisons.push({
      domain,
      offers: sortedOffers,
      minGpPrice: gpPrices.length > 0 ? Math.min(...gpPrices) : 0,
      maxGpPrice: gpPrices.length > 0 ? Math.max(...gpPrices) : 0,
      minLiPrice: liPrices.length > 0 ? Math.min(...liPrices) : 0,
      bestPlatformName: sortedOffers[0]?.platformName || '',
      dr: Math.max(...sortedOffers.map((o) => o.dr || 0), 0),
      da: Math.max(...sortedOffers.map((o) => o.da || 0), 0),
      traffic: Math.max(...sortedOffers.map((o) => o.traffic || 0), 0),
      similarwebTraffic: swMax > 0 ? swMax : undefined,
      ahrefsTraffic: ahMax > 0 ? ahMax : undefined,
    });
  }

  comparisons.sort((a, b) => {
    const aExact = searchTerms.includes(a.domain) ? 1 : 0;
    const bExact = searchTerms.includes(b.domain) ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;
    if (b.offers.length !== a.offers.length) return b.offers.length - a.offers.length;
    return b.dr - a.dr;
  });

  return { searchTerms, comparisons, diagnostics };
}
