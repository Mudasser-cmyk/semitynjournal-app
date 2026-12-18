import type {
  CustomLookupApiConfig,
  DomainPlatformComparison,
  PlatformCheckDiagnostic,
  PlatformOfferMatch,
} from '../src/types';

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
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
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
    // Handle text/event-stream MCP responses ("event: message\ndata: {...}")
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
    const raw = (val as { amount?: unknown }).amount;
    const n = toNumber(raw);
    return n;
  }
  return 0;
}

function extractGenericOffers(
  payload: unknown,
  platformId: string,
  platformName: string,
  searchTerms: string[],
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
    const traffic =
      toNumber(obj.traffic) ||
      toNumber(obj.organic_traffic) ||
      toNumber(obj.monthly_traffic) ||
      toNumber(obj.semrush_org_traffic) ||
      0;
    const currency =
      typeof obj.currency === 'string' && obj.currency.trim()
        ? obj.currency.trim().toUpperCase().slice(0, 6)
        : 'USD';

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
      linkType: typeof obj.link_type === 'string' ? obj.link_type : typeof obj.linkType === 'string' ? obj.linkType : 'dofollow',
      niche: typeof obj.niche === 'string' ? obj.niche : typeof obj.category === 'string' ? obj.category : undefined,
      language: typeof obj.language === 'string' ? obj.language : undefined,
      country: typeof obj.country === 'string' ? obj.country : undefined,
      listingUrl: typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url) ? obj.url : undefined,
    });
  };

  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        handleRecord(item as Record<string, unknown>);
      }
      results.push(...extractGenericOffers(item, platformId, platformName, searchTerms, depth + 1));
    }
  } else if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    handleRecord(obj);
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        results.push(...extractGenericOffers(val, platformId, platformName, searchTerms, depth + 1));
      }
    }
  }

  // Deduplicate within same platform by domain
  const dedup = new Map<string, PlatformOfferMatch>();
  for (const r of results) {
    const existing = dedup.get(r.domain);
    if (!existing || r.guestPostPrice > existing.guestPostPrice) {
      dedup.set(r.domain, r);
    }
  }
  return Array.from(dedup.values());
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
  searchTerms: string[]
): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const offers: PlatformOfferMatch[] = [];
  const terms = searchTerms.slice(0, 10);

  try {
    const seenIds = new Set<string>();
    for (const term of terms) {
      const url = new URL('https://collaborator.pro/api/v2/public/creator/list');
      url.searchParams.set('per_page', '20');
      url.searchParams.set('url', term);

      const resp = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'X-Api-Key': apiKey.trim(),
          Accept: 'application/json',
        },
      });
      const text = await resp.text();
      if (!resp.ok) {
        const errJson = parseJsonOrSse(text) as { detail?: string; title?: string } | null;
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
        const dom = visible ? normalizeDomain(item.name || '') : `${term} (Hidden ID #${item.id})`;
        const dedupKey = `${item.id}_${dom}`;
        if (!dom || seenIds.has(dedupKey)) continue;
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
          traffic: Number(item.traffic ?? item.organic_traffic ?? 0),
          linkType: articlePrice?.link_type || liPrice?.link_type || 'dofollow',
          turnaroundDays: item.placement_speed ? Number(item.placement_speed) : undefined,
          niche: (item.categories || []).map((c) => c.name).filter(Boolean).slice(0, 3).join(', '),
          language: (item.site_languages || []).map((l) => l.name).filter(Boolean).join(', '),
          country: (item.country || []).map((c) => c.name).filter(Boolean).join(', '),
          listingUrl: item.url || undefined,
        });
      }
    }

    return {
      offers,
      diagnostic: {
        platformId: 'collaborator',
        platformName: 'Collaborator.pro',
        ok: true,
        matchCount: offers.length,
        message: offers.length > 0 ? `Found ${offers.length} match(es)` : 'Connected (no matches for query)',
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
}): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const { platformId, platformName, endpointUrl, apiKey, authScheme, searchTerms } = params;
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
      tools.find((t) => /search_catalog|search_publisher|search_site|search_website|find_site/i.test(t.name)) ||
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

    for (const term of searchTerms.slice(0, 5)) {
      const args: Record<string, unknown> = {};
      if (propKeys.includes('domain')) args.domain = term;
      else if (propKeys.includes('url')) args.url = term;
      else if (propKeys.includes('query')) args.query = term;
      else if (propKeys.includes('search')) args.search = term;
      else if (propKeys.includes('keyword')) args.keyword = term;
      else if (propKeys.includes('q')) args.q = term;
      else if (propKeys.length === 0) {
        args.query = term;
        args.domain = term;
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
      allOffers.push(...extractGenericOffers(unwrapped, platformId, platformName, searchTerms));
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
        message: `Connected (${preferredTool.name}) · ${finalOffers.length} match(es)`,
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
  searchTerms: string[]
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
      items?: Array<{
        id?: string;
        rootUrl?: string;
        domain?: string;
        country?: string;
        language?: string;
        postOffer?: {
          pricingOptions?: Array<{
            linkType?: string;
            feeWhenSellerWritesPost?: { amount?: number; currency?: string };
          }>;
        };
        linkAdditionOffer?: {
          pricingOptions?: Array<{
            fee?: { amount?: number; currency?: string };
          }>;
        };
      }>;
    };

    const parseGrowwerMedia = (item: NonNullable<typeof sellerJson.items>[number] & Record<string, unknown>) => {
      const dom = normalizeDomain(String(item.rootUrl || item.domain || item.url || ''));
      if (!dom || !searchTerms.some((t) => dom.includes(t) || t.includes(dom))) return;

      const gpCents = Number(item.postOffer?.pricingOptions?.[0]?.feeWhenSellerWritesPost?.amount || 0);
      const liCents = Number(item.linkAdditionOffer?.pricingOptions?.[0]?.fee?.amount || 0);
      const gpMajor = gpCents > 0 ? Math.round(gpCents) / 100 : toNumber(item.price);
      const liMajor = liCents > 0 ? Math.round(liCents) / 100 : 0;
      const currency =
        item.postOffer?.pricingOptions?.[0]?.feeWhenSellerWritesPost?.currency || 'EUR';

      offers.push({
        platformId: 'growwer',
        platformName: 'Growwer',
        domain: dom,
        domainVisible: true,
        guestPostPrice: gpMajor,
        linkInsertionPrice: liMajor,
        currency,
        dr: toNumber(item.dr),
        da: toNumber(item.da),
        traffic: toNumber(item.traffic),
        linkType: item.postOffer?.pricingOptions?.[0]?.linkType || 'dofollow',
        country: typeof item.country === 'string' ? item.country : undefined,
        language: typeof item.language === 'string' ? item.language : undefined,
        listingUrl: `https://tool.growwer.com`,
      });
    };

    for (const item of sellerJson.items || []) {
      parseGrowwerMedia(item as NonNullable<typeof sellerJson.items>[number] & Record<string, unknown>);
    }

    // Also inspect first buyer project catalog if available on this Growwer key
    try {
      const projResp = await fetch('https://tool.growwer.com/api/v1/projects', { method: 'GET', headers });
      if (projResp.ok) {
        const projJson = (await projResp.json()) as { items?: Array<{ id?: string }> };
        const firstProjectId = projJson?.items?.[0]?.id;
        if (firstProjectId) {
          const buyerResp = await fetch(
            `https://tool.growwer.com/api/v1/projects/${encodeURIComponent(firstProjectId)}/medias?perPage=100`,
            { method: 'GET', headers }
          );
          if (buyerResp.ok) {
            const buyerJson = (await buyerResp.json()) as {
              items?: Array<Record<string, unknown>>;
            };
            for (const item of buyerJson.items || []) {
              parseGrowwerMedia(item as NonNullable<typeof sellerJson.items>[number] & Record<string, unknown>);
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
        message: `Connected · ${finalOffers.length} match(es)`,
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
  searchTerms: string[]
): Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }> {
  const cleanKey = apiKey.trim();
  const headers = {
    Authorization: `Bearer ${cleanKey}`,
    Accept: 'application/json',
  };

  // Try Linkwatcher Partner REST catalog first, then MCP fallback
  try {
    const firstTerm = searchTerms[0] || '';
    const candidateUrls = [
      `https://app.linkwatcher.io/api/v1/catalog?search=${encodeURIComponent(firstTerm)}`,
      `https://api.linkwatcher.io/v1/catalog?search=${encodeURIComponent(firstTerm)}`,
    ];

    for (const url of candidateUrls) {
      try {
        const resp = await fetch(url, { method: 'GET', headers });
        if (resp.ok) {
          const text = await resp.text();
          const json = parseJsonOrSse(text);
          const offers = extractGenericOffers(json, 'linkwatcher', 'Linkwatcher', searchTerms);
          return {
            offers,
            diagnostic: {
              platformId: 'linkwatcher',
              platformName: 'Linkwatcher',
              ok: true,
              matchCount: offers.length,
              message: `Connected API · ${offers.length} match(es)`,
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
  searchTerms: string[]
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
    for (const term of searchTerms.slice(0, 5)) {
      let targetUrl = cfg.endpointUrl.trim();
      if (targetUrl.includes('{domain}')) {
        targetUrl = targetUrl.replace(/\{domain\}/g, encodeURIComponent(term));
      } else {
        const u = new URL(targetUrl);
        if (!u.searchParams.has('domain') && !u.searchParams.has('q') && !u.searchParams.has('url')) {
          u.searchParams.set('domain', term);
          u.searchParams.set('q', term);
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
      offers.push(...extractGenericOffers(json, cfg.id, cfg.name, searchTerms));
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
        message: `Connected REST · ${finalOffers.length} match(es)`,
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

export async function runMultiPlatformCheck(params: {
  rawQuery: string;
  secrets: {
    collaboratorApiKey?: string;
    linkioApiKey?: string;
    growwerApiKey?: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
  };
}): Promise<{
  searchTerms: string[];
  comparisons: DomainPlatformComparison[];
  diagnostics: PlatformCheckDiagnostic[];
}> {
  const searchTerms = Array.from(
    new Set(
      params.rawQuery
        .split(/[\n,;]+/)
        .map((s) => normalizeDomain(s))
        .filter((s) => s.length >= 2)
    )
  ).slice(0, 15);

  if (searchTerms.length === 0) {
    return { searchTerms: [], comparisons: [], diagnostics: [] };
  }

  const tasks: Array<Promise<{ offers: PlatformOfferMatch[]; diagnostic: PlatformCheckDiagnostic }>> = [];

  if (params.secrets.collaboratorApiKey?.trim()) {
    tasks.push(searchCollaboratorCatalog(params.secrets.collaboratorApiKey, searchTerms));
  }
  if (params.secrets.linkioApiKey?.trim()) {
    tasks.push(
      queryMcpCatalogEndpoint({
        platformId: 'linkio',
        platformName: 'Linkio',
        endpointUrl: 'https://mcp.linkio.com/mcp',
        apiKey: params.secrets.linkioApiKey,
        authScheme: 'bearer',
        searchTerms,
      })
    );
  }
  if (params.secrets.growwerApiKey?.trim()) {
    tasks.push(searchGrowwerCatalog(params.secrets.growwerApiKey, searchTerms));
  }
  if (params.secrets.linkwatcherApiKey?.trim()) {
    tasks.push(searchLinkwatcherCatalog(params.secrets.linkwatcherApiKey, searchTerms));
  }
  for (const cfg of params.secrets.customLookupApis || []) {
    if (!cfg.enabled || !cfg.endpointUrl?.trim()) continue;
    if (cfg.protocol === 'rest_get') {
      tasks.push(searchCustomRestEndpoint(cfg, searchTerms));
    } else {
      tasks.push(
        queryMcpCatalogEndpoint({
          platformId: cfg.id,
          platformName: cfg.name,
          endpointUrl: cfg.endpointUrl,
          apiKey: cfg.apiKey,
          authScheme: cfg.authScheme || 'bearer',
          searchTerms,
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
