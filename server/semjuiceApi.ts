export interface SemjuiceSitePayload {
  id: string;
  domain: string;
  url: string;
  niche?: string;
  country?: string;
  language?: string;
  currency?: string;
  guestPostPrice: number;
  linkInsertionPrice?: number;
  linkType?: string;
  editorialNotes?: string;
}

export interface SemjuiceTestResult {
  ok: boolean;
  message: string;
  error?: string;
  status?: number;
  existingDomains?: string[];
  priceByDomain?: Record<string, number>;
}

export interface SemjuicePushResultItem {
  siteId: string;
  domain: string;
  status: 'added' | 'already_listed' | 'failed';
  message: string;
}

export interface SemjuicePushResult {
  ok: boolean;
  message: string;
  error?: string;
  results: SemjuicePushResultItem[];
  existingDomains: string[];
}

const DEFAULT_EDITORIAL_REQUIREMENT =
  'Maximum 20% allow for plagiarism and AI, Grammar score should be minimum 85%.';

function isAllowedSemjuiceUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'semjuice.com' || host.endsWith('.semjuice.com')) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeDomain(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0];
}

function buildAuthHeaders(publicKey: string, secretKey: string): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-API-Key': publicKey,
    'X-API-Secret': secretKey,
    Authorization: `Bearer ${secretKey}`,
    'User-Agent': 'SemitynJournal/1.0',
  };
}

function extractDomainsFromPayload(data: unknown): {
  domains: string[];
  priceByDomain: Record<string, number>;
} {
  const domainSet = new Set<string>();
  const priceByDomain: Record<string, number> = {};

  const candidates = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
      ? Array.isArray((data as Record<string, unknown>).data)
        ? ((data as Record<string, unknown>).data as unknown[])
        : Array.isArray((data as Record<string, unknown>).sites)
          ? ((data as Record<string, unknown>).sites as unknown[])
          : Array.isArray((data as Record<string, unknown>).items)
            ? ((data as Record<string, unknown>).items as unknown[])
            : []
      : [];

  for (const item of candidates) {
    if (typeof item === 'string') {
      const dom = normalizeDomain(item);
      if (dom && dom.includes('.')) domainSet.add(dom);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawDom = String(obj.domain || obj.url || obj.website || obj.site || '').trim();
    const dom = normalizeDomain(rawDom);
    if (!dom || !dom.includes('.')) continue;
    domainSet.add(dom);
    const price = Number(obj.price ?? obj.guest_post_price ?? obj.price_eur ?? 0);
    if (Number.isFinite(price) && price > 0) {
      priceByDomain[dom] = price;
    }
  }

  return { domains: Array.from(domainSet), priceByDomain };
}

function validateSemjuiceInputs(params: {
  publicKey?: string;
  secretKey?: string;
  baseUrl?: string;
}):
  | { ok: true; publicKey: string; secretKey: string; parsedUrl: URL }
  | { ok: false; error: string } {
  const publicKey = String(params.publicKey || '').trim();
  const secretKey = String(params.secretKey || '').trim();
  const rawBaseUrl = String(params.baseUrl || '').trim();

  if (publicKey.length < 10 || secretKey.length < 10) {
    return {
      ok: false,
      error: 'Both SEMJuice Public API Key and Secret API Key are required.',
    };
  }

  if (!rawBaseUrl) {
    return {
      ok: false,
      error:
        'SEMJuice private API endpoint URL is required. Open your API docs inside app.semjuice.com and paste the exact https://*.semjuice.com/... endpoint URL into the API Endpoint URL field.',
    };
  }

  const parsedUrl = isAllowedSemjuiceUrl(rawBaseUrl);
  if (!parsedUrl) {
    return {
      ok: false,
      error: 'SEMJuice API Endpoint URL must use https:// and point to semjuice.com.',
    };
  }

  return { ok: true, publicKey, secretKey, parsedUrl };
}

export async function testSemjuiceConnection(params: {
  publicKey?: string;
  secretKey?: string;
  baseUrl?: string;
}): Promise<SemjuiceTestResult> {
  const check = validateSemjuiceInputs(params);
  if (!check.ok) {
    return { ok: false, message: check.error, error: check.error };
  }

  try {
    const resp = await fetch(check.parsedUrl.toString(), {
      method: 'GET',
      headers: buildAuthHeaders(check.publicKey, check.secretKey),
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });

    const contentType = resp.headers.get('content-type') || '';
    let bodyJson: unknown = null;
    if (contentType.includes('json')) {
      bodyJson = await resp.json().catch(() => null);
    }

    if (resp.status >= 300 && resp.status < 400) {
      return {
        ok: false,
        status: resp.status,
        error:
          'SEMJuice returned a redirect (likely a login page rather than the JSON API endpoint). Verify the exact API endpoint URL from your SEMJuice dashboard.',
        message: 'Endpoint redirected to another page.',
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        error: `SEMJuice API responded with HTTP ${resp.status}. Double-check your Public/Secret keys and exact endpoint URL from app.semjuice.com.`,
        message: `HTTP ${resp.status}`,
      };
    }

    const { domains, priceByDomain } = extractDomainsFromPayload(bodyJson);
    return {
      ok: true,
      status: resp.status,
      existingDomains: domains,
      priceByDomain,
      message: `Connected to SEMJuice (${domains.length} existing site(s) detected).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach SEMJuice API endpoint.';
    return { ok: false, error: msg, message: msg };
  }
}

export async function pushSitesToSemjuice(params: {
  publicKey?: string;
  secretKey?: string;
  baseUrl?: string;
  sites: SemjuiceSitePayload[];
  usdToEurRate?: number;
}): Promise<SemjuicePushResult> {
  const check = validateSemjuiceInputs(params);
  if (!check.ok) {
    return {
      ok: false,
      error: check.error,
      message: check.error,
      results: [],
      existingDomains: [],
    };
  }

  const rate =
    Number.isFinite(params.usdToEurRate) && (params.usdToEurRate || 0) > 0
      ? Number(params.usdToEurRate)
      : 0.92;
  const headers = buildAuthHeaders(check.publicKey, check.secretKey);
  const results: SemjuicePushResultItem[] = [];
  const existingDomains: string[] = [];

  for (const site of params.sites.slice(0, 100)) {
    const domain = normalizeDomain(site.domain || site.url);
    if (!domain) {
      results.push({
        siteId: site.id,
        domain: site.domain || '',
        status: 'failed',
        message: 'Invalid domain',
      });
      continue;
    }

    const currency = String(site.currency || 'USD').toUpperCase();
    const gpEur =
      currency === 'EUR'
        ? Math.round(Number(site.guestPostPrice) || 0)
        : Math.round((Number(site.guestPostPrice) || 0) * rate);

    const payload = {
      url: site.url && /^https?:\/\//i.test(site.url) ? site.url : `https://${domain}`,
      domain,
      price: gpEur,
      currency: 'EUR',
      category: site.niche || 'General',
      language: site.language || 'English',
      country: site.country || 'Global',
      link_type: site.linkType || 'Dofollow',
      guidelines: `${DEFAULT_EDITORIAL_REQUIREMENT}${site.editorialNotes ? ` ${site.editorialNotes}` : ''}`.slice(0, 480),
    };

    try {
      const resp = await fetch(check.parsedUrl.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        redirect: 'manual',
        signal: AbortSignal.timeout(12000),
      });

      if (resp.status === 409) {
        existingDomains.push(domain);
        results.push({
          siteId: site.id,
          domain,
          status: 'already_listed',
          message: 'Already listed on SEMJuice (409)',
        });
      } else if (resp.ok) {
        existingDomains.push(domain);
        results.push({
          siteId: site.id,
          domain,
          status: 'added',
          message: `Submitted to SEMJuice (€${gpEur})`,
        });
      } else {
        results.push({
          siteId: site.id,
          domain,
          status: 'failed',
          message: `HTTP ${resp.status} — verify exact SEMJuice POST endpoint & field schema.`,
        });
      }
    } catch (err) {
      results.push({
        siteId: site.id,
        domain,
        status: 'failed',
        message: err instanceof Error ? err.message : 'Request failed',
      });
    }
  }

  const added = results.filter((r) => r.status === 'added').length;
  const skipped = results.filter((r) => r.status === 'already_listed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  return {
    ok: added > 0 || skipped > 0 || failed === 0,
    results,
    existingDomains,
    message: `SEMJuice finished: ${added} submitted, ${skipped} already listed, ${failed} failed.`,
  };
}
