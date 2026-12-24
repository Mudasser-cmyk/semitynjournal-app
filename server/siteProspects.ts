import { isSafePublicHttpUrl } from './platformChecker.ts';

export interface ProspectVerificationInput {
  url: string;
  domain?: string;
  name?: string;
  targetPageUrl?: string;
  writeForUsUrl?: string;
  contactUrl?: string;
  keyword: string;
  country?: string;
  niche?: string;
  linkType?: 'guest_post' | 'link_insertion' | 'both';
  saasOnly?: boolean;
}

export interface VerifiedProspectResult {
  domain: string;
  name: string;
  url: string;
  targetPageUrl: string;
  writeForUsUrl: string;
  contactUrl: string;
  keyword: string;
  country: string;
  niche: string;
  linkType: 'guest_post' | 'link_insertion' | 'both';
  isSaasVerified: boolean;
  saasScore: number;
  saasSignals: string[];
  keywordMatched: boolean;
  liveStatus: 'verified' | 'blocked' | 'unreachable' | 'unverified';
  excludedReason?: string;
}

const EXCLUDED_DOMAINS = new Set([
  'reddit.com',
  'quora.com',
  'medium.com',
  'linkedin.com',
  'youtube.com',
  'youtu.be',
  'facebook.com',
  'instagram.com',
  'twitter.com',
  'x.com',
  'tiktok.com',
  'pinterest.com',
  'wikipedia.org',
  'g2.com',
  'capterra.com',
  'trustradius.com',
  'getapp.com',
  'softwareadvice.com',
  'clutch.co',
  'goodfirms.co',
  'sourceforge.net',
  'producthunt.com',
  'github.com',
  'gitlab.com',
  'stackoverflow.com',
  'forbes.com',
  'techcrunch.com',
  'bloomberg.com',
  'reuters.com',
  'bbc.com',
  'cnn.com',
  'nytimes.com',
  'wsj.com',
  'cnbc.com',
  'amazon.com',
  'microsoft.com',
  'google.com',
  'apple.com',
  'ibm.com',
  'oracle.com',
  'aicpa-cima.com',
  'aicpa.org',
  'iso.org',
  'nist.gov',
]);

const SAAS_SIGNAL_RULES: Array<{ label: string; regex: RegExp; weight: number }> = [
  { label: 'Pricing Page', regex: /\b(pricing|plans?\s*(&|and)\s*pricing|\/pricing)\b/i, weight: 20 },
  { label: 'Book Demo', regex: /\b(book\s+a?\s*demo|request\s+a?\s*demo|schedule\s+a?\s*demo|get\s+a?\s*demo)\b/i, weight: 20 },
  { label: 'Free Trial', regex: /\b(free\s+trial|start\s+(your\s+)?free|try\s+(it\s+)?free)\b/i, weight: 18 },
  { label: 'Sign Up / Login', regex: /\b(sign\s*up|log\s*in|get\s+started|create\s+account)\b/i, weight: 12 },
  { label: 'SaaS / Platform', regex: /\b(saas|b2b\s+software|cloud\s+platform|automation\s+platform|software\s+platform)\b/i, weight: 15 },
  { label: 'API / Docs', regex: /\b(api\s+docs?|documentation|developers?|webhooks?|integrations?)\b/i, weight: 12 },
  { label: 'Security / Trust', regex: /\b(soc\s*2|iso\s*27001|gdpr|hipaa|trust\s+center|compliance\s+automation)\b/i, weight: 10 },
  { label: 'Product / Features', regex: /\b(product\s+tour|features|solutions|enterprise|workflow|dashboard)\b/i, weight: 10 },
];

export function normalizeProspectHost(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0];
}

export function isExcludedDirectoryOrGiant(domain: string): string | null {
  const host = normalizeProspectHost(domain);
  if (!host || !host.includes('.')) return 'Invalid domain';
  if (/\.(gov|edu|mil)(\.[a-z]{2})?$/i.test(host)) return 'Government/Educational domain';
  for (const blocked of EXCLUDED_DOMAINS) {
    if (host === blocked || host.endsWith(`.${blocked}`)) {
      return `Directory/Social/Major site (${blocked})`;
    }
  }
  return null;
}

function safeAbsoluteHttpUrl(rawHref: string, baseUrl: string): string {
  try {
    const resolved = new URL(rawHref, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return '';
    return resolved.toString().slice(0, 600);
  } catch {
    return '';
  }
}

function decodeTitle(raw: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function stripTagsToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesKeyword(keyword: string, text: string, url: string): boolean {
  const cleanKw = String(keyword || '').trim().toLowerCase();
  if (!cleanKw) return true;
  const hay = `${url} ${text}`.toLowerCase();
  if (hay.includes(cleanKw)) return true;
  const compactKw = cleanKw.replace(/[\s_-]+/g, '');
  if (compactKw.length >= 3 && hay.replace(/[\s_-]+/g, '').includes(compactKw)) return true;
  const tokens = cleanKw.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length >= 2 && tokens.every((t) => hay.includes(t))) return true;
  return false;
}

async function fetchSafeHtml(targetUrl: string): Promise<{
  status: number;
  finalUrl: string;
  html: string;
  blocked: boolean;
  unreachable: boolean;
}> {
  let current = targetUrl;
  for (let hop = 0; hop < 3; hop++) {
    if (!isSafePublicHttpUrl(current)) {
      return { status: 0, finalUrl: current, html: '', blocked: true, unreachable: true };
    }
    try {
      const resp = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(4500),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SemitynJournalBot/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) {
          return { status: resp.status, finalUrl: current, html: '', blocked: false, unreachable: true };
        }
        const nextUrl = safeAbsoluteHttpUrl(loc, current);
        if (!nextUrl || !isSafePublicHttpUrl(nextUrl)) {
          return { status: resp.status, finalUrl: current, html: '', blocked: true, unreachable: true };
        }
        current = nextUrl;
        continue;
      }
      if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
        return { status: resp.status, finalUrl: current, html: '', blocked: true, unreachable: false };
      }
      if (resp.status >= 400) {
        return { status: resp.status, finalUrl: current, html: '', blocked: false, unreachable: true };
      }
      const ctype = (resp.headers.get('content-type') || '').toLowerCase();
      if (!ctype.includes('text/html') && !ctype.includes('xhtml')) {
        return { status: resp.status, finalUrl: current, html: '', blocked: false, unreachable: false };
      }
      let html = '';
      if (resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: false });
        while (html.length < 180000) {
          const { done, value } = await reader.read();
          if (done) break;
          html += decoder.decode(value, { stream: true });
        }
        await reader.cancel().catch(() => {});
      }
      return { status: resp.status, finalUrl: current, html, blocked: false, unreachable: false };
    } catch {
      return { status: 0, finalUrl: current, html: '', blocked: false, unreachable: true };
    }
  }
  return { status: 0, finalUrl: current, html: '', blocked: false, unreachable: true };
}

function extractOutreachLinks(html: string, baseUrl: string, domain: string): {
  writeForUsUrl: string;
  contactUrl: string;
} {
  let writeForUsUrl = '';
  let contactUrl = '';
  const anchorRe = /<a[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = anchorRe.exec(html)) && scanned < 250) {
    scanned += 1;
    const rawHref = m[1].trim();
    const label = decodeTitle(m[2]).toLowerCase();
    const hrefLower = rawHref.toLowerCase();
    if (!rawHref || /^(mailto:|tel:|javascript:)/i.test(rawHref)) continue;
    const abs = safeAbsoluteHttpUrl(rawHref, baseUrl);
    if (!abs) continue;
    const linkHost = normalizeProspectHost(abs);
    if (linkHost !== domain && !linkHost.endsWith(`.${domain}`)) continue;

    if (
      !writeForUsUrl &&
      /(write[-_\s]?for[-_\s]?us|guest[-_\s]?post|contribute|submit[-_\s]?(an[-_\s]?)?(article|post|guest)|editorial[-_\s]?guidelines|become[-_\s]?a[-_\s]?contributor)/i.test(
        `${hrefLower} ${label}`
      )
    ) {
      writeForUsUrl = abs;
    } else if (
      !contactUrl &&
      /(^|\/)(contact|contact-us|reach-us|get-in-touch|editorial|partnerships?)(\/|$|\?)|contact\s*us|get in touch|partnerships?/i.test(
        `${hrefLower} ${label}`
      )
    ) {
      contactUrl = abs;
    }
    if (writeForUsUrl && contactUrl) break;
  }
  return { writeForUsUrl, contactUrl };
}

export async function verifySingleSiteProspect(
  input: ProspectVerificationInput
): Promise<VerifiedProspectResult> {
  const domain = normalizeProspectHost(input.domain || input.url || input.targetPageUrl || '');
  const homeUrl = domain ? `https://${domain}` : '';
  const rawTarget = String(input.targetPageUrl || input.url || homeUrl).trim();
  const safeTarget = /^https?:\/\//i.test(rawTarget) ? rawTarget.slice(0, 600) : homeUrl;
  const keyword = String(input.keyword || '').trim().slice(0, 120);
  const country = String(input.country || 'Global').trim().slice(0, 80);
  const niche = String(input.niche || 'SaaS').trim().slice(0, 120);
  const linkType = input.linkType || 'both';

  const excluded = isExcludedDirectoryOrGiant(domain);
  if (excluded && input.saasOnly !== false) {
    return {
      domain,
      name: String(input.name || domain).slice(0, 120),
      url: homeUrl,
      targetPageUrl: safeTarget,
      writeForUsUrl: '',
      contactUrl: '',
      keyword,
      country,
      niche,
      linkType,
      isSaasVerified: false,
      saasScore: 0,
      saasSignals: [],
      keywordMatched: false,
      liveStatus: 'unverified',
      excludedReason: excluded,
    };
  }

  const targetFetch = await fetchSafeHtml(safeTarget);
  let targetIsHome = false;
  try {
    targetIsHome =
      normalizeProspectHost(safeTarget) === domain &&
      new URL(safeTarget).pathname.replace(/\/+$/, '') === '';
  } catch {
    targetIsHome = true;
  }
  const homeFetch =
    targetIsHome || !homeUrl
      ? targetFetch
      : await fetchSafeHtml(homeUrl);

  const combinedHtml = `${homeFetch.html}\n${targetFetch.html}`;
  const combinedText = stripTagsToText(combinedHtml).slice(0, 60000);
  const targetText = stripTagsToText(targetFetch.html).slice(0, 40000);

  const titleMatch = (homeFetch.html || targetFetch.html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch?.[1] ? decodeTitle(titleMatch[1]).split(/[|\-–—]/)[0].trim() : '';
  const cleanName = String(input.name || pageTitle || domain)
    .trim()
    .slice(0, 120) || domain;

  const saasSignals: string[] = [];
  let score = 0;
  for (const rule of SAAS_SIGNAL_RULES) {
    if (rule.regex.test(combinedHtml) || rule.regex.test(combinedText)) {
      saasSignals.push(rule.label);
      score += rule.weight;
    }
  }
  const saasScore = Math.min(100, score);
  const isSaasVerified = saasScore >= 30 || saasSignals.length >= 2;
  const keywordMatched = matchesKeyword(keyword, `${targetText} ${combinedText}`, safeTarget);

  const linksFromHome = extractOutreachLinks(homeFetch.html, homeFetch.finalUrl || homeUrl, domain);
  const linksFromTarget =
    targetIsHome
      ? linksFromHome
      : extractOutreachLinks(targetFetch.html, targetFetch.finalUrl || safeTarget, domain);

  const providedWfu = input.writeForUsUrl && /^https?:\/\//i.test(input.writeForUsUrl) ? input.writeForUsUrl.slice(0, 600) : '';
  const providedContact = input.contactUrl && /^https?:\/\//i.test(input.contactUrl) ? input.contactUrl.slice(0, 600) : '';

  const liveStatus: VerifiedProspectResult['liveStatus'] =
    homeFetch.status >= 200 && homeFetch.status < 400
      ? 'verified'
      : targetFetch.status >= 200 && targetFetch.status < 400
        ? 'verified'
        : homeFetch.blocked || targetFetch.blocked
          ? 'blocked'
          : 'unreachable';

  return {
    domain,
    name: cleanName,
    url: homeUrl,
    targetPageUrl: safeTarget !== homeUrl ? safeTarget : '',
    writeForUsUrl: linksFromTarget.writeForUsUrl || linksFromHome.writeForUsUrl || providedWfu,
    contactUrl: linksFromTarget.contactUrl || linksFromHome.contactUrl || providedContact,
    keyword,
    country,
    niche,
    linkType,
    isSaasVerified,
    saasScore,
    saasSignals: saasSignals.slice(0, 12),
    keywordMatched,
    liveStatus,
  };
}
