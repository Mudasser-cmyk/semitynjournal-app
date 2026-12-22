import dns from 'node:dns/promises';
import net from 'node:net';

export interface InspectedSignupLink {
  label: string;
  url: string;
}

export interface InspectedAiBot {
  bot: string;
  allowed: boolean;
}

export interface PortalInspectionResult {
  inputUrl: string;
  finalUrl: string;
  domain: string;
  reachable: boolean;
  statusCode: number;
  https: boolean;
  responseMs: number;
  title: string;
  description: string;
  rolesDetected: string[];
  bulkUploadSupported: boolean;
  bulkSignals: string[];
  verificationLabel: string;
  verificationSignals: string[];
  payoutMethods: string[];
  commissionNote: string;
  signupLinks: InspectedSignupLink[];
  trustPages: string[];
  noindexWarning: boolean;
  robotsTxtFound: boolean;
  aiBots: InspectedAiBot[];
  aiVisibility: 'High' | 'Medium' | 'Low';
  trustScore: number;
  opportunityScore: number;
  warnings: string[];
  error?: string;
}

const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 350_000;
const FETCH_TIMEOUT_MS = 9_000;
const ROBOTS_TIMEOUT_MS = 4_000;
const USER_AGENT =
  'Mozilla/5.0 (compatible; SemitynJournalPortalChecker/1.0; +https://semitynjournal.local)';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  if (norm === '::' || norm === '::1' || norm === '0:0:0:0:0:0:0:1') return true;
  if (norm.startsWith('fc') || norm.startsWith('fd')) return true;
  if (norm.startsWith('fe80') || norm.startsWith('fe8') || norm.startsWith('fe9') || norm.startsWith('fea') || norm.startsWith('feb')) {
    return true;
  }
  if (norm.startsWith('ff')) return true;
  const v4Mapped = norm.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Mapped) return isPrivateOrReservedIpv4(v4Mapped[1]);
  return false;
}

function isDisallowedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateOrReservedIpv4(ip);
  if (family === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

function normalizeCandidateUrl(raw: string): URL {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('URL is empty.');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Only standard web ports (80/443) are allowed.');
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home')
  ) {
    throw new Error('Local or internal hostnames are blocked.');
  }
  return parsed;
}

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isDisallowedIp(host)) {
      throw new Error('Private or reserved IP addresses are blocked.');
    }
    return;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length) {
    throw new Error('Domain did not resolve to any IP address.');
  }
  for (const rec of records) {
    if (isDisallowedIp(rec.address)) {
      throw new Error('Domain resolves to a private or reserved network address.');
    }
  }
}

async function readLimitedText(resp: Response, maxBytes: number): Promise<string> {
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const take = Math.min(value.byteLength, maxBytes - total);
      chunks.push(take === value.byteLength ? value : value.subarray(0, take));
      total += take;
      if (total >= maxBytes) break;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function safeFetchPublicText(
  initialUrl: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ finalUrl: string; statusCode: number; html: string; elapsedMs: number; contentType: string }> {
  let current = normalizeCandidateUrl(initialUrl);
  const start = Date.now();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    try {
      resp = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc || hop === MAX_REDIRECTS) {
        return {
          finalUrl: current.toString(),
          statusCode: resp.status,
          html: '',
          elapsedMs: Date.now() - start,
          contentType: resp.headers.get('content-type') || '',
        };
      }
      current = normalizeCandidateUrl(new URL(loc, current).toString());
      continue;
    }

    const contentType = resp.headers.get('content-type') || '';
    const html = await readLimitedText(resp, MAX_BODY_BYTES);
    return {
      finalUrl: current.toString(),
      statusCode: resp.status,
      html,
      elapsedMs: Date.now() - start,
      contentType,
    };
  }

  throw new Error('Too many redirects.');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function extractMeta(html: string, attrName: string, attrValue: string): string {
  const re = new RegExp(
    `<meta[^>]*${attrName}=["']${attrValue}["'][^>]*content=["']([^"']{1,500})["']`,
    'i'
  );
  const m1 = html.match(re);
  if (m1) return decodeHtmlEntities(m1[1]).trim();
  const re2 = new RegExp(
    `<meta[^>]*content=["']([^"']{1,500})["'][^>]*${attrName}=["']${attrValue}["']`,
    'i'
  );
  const m2 = html.match(re2);
  return m2 ? decodeHtmlEntities(m2[1]).trim() : '';
}

function extractPlainText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRobotsAiBots(robotsTxt: string): InspectedAiBot[] {
  const targetBots = [
    { bot: 'Googlebot', key: 'googlebot' },
    { bot: 'GPTBot', key: 'gptbot' },
    { bot: 'Google-Extended', key: 'google-extended' },
    { bot: 'ClaudeBot', key: 'claudebot' },
    { bot: 'PerplexityBot', key: 'perplexitybot' },
  ];

  const blocks: Array<{ agents: string[]; rules: Array<{ type: 'allow' | 'disallow'; path: string }> }> = [];
  let current: { agents: string[]; rules: Array<{ type: 'allow' | 'disallow'; path: string }> } | null = null;

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const directive = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (directive === 'user-agent') {
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] };
        blocks.push(current);
      }
      current.agents.push(val.toLowerCase());
    } else if (current && (directive === 'disallow' || directive === 'allow')) {
      current.rules.push({ type: directive, path: val });
    }
  }

  return targetBots.map(({ bot, key }) => {
    const specific = blocks.filter((b) => b.agents.includes(key));
    const star = blocks.filter((b) => b.agents.includes('*'));
    const applicable = specific.length > 0 ? specific : star;
    let blockedRoot = false;
    for (const blk of applicable) {
      let disallowRoot = false;
      let allowRoot = false;
      for (const rule of blk.rules) {
        if (rule.type === 'disallow' && rule.path === '/') disallowRoot = true;
        if (rule.type === 'allow' && (rule.path === '/' || rule.path === '')) allowRoot = true;
      }
      if (disallowRoot && !allowRoot) blockedRoot = true;
    }
    return { bot, allowed: !blockedRoot };
  });
}

function extractSignupAndTrustLinks(
  html: string,
  baseUrl: string
): { signupLinks: InspectedSignupLink[]; trustPages: string[] } {
  const base = new URL(baseUrl);
  const signupMap = new Map<string, InspectedSignupLink>();
  const trustSet = new Set<string>();
  const anchorRe = /<a\b[^>]*href=["']([^"'#]{1,350})["'][^>]*>([\s\S]{0,160}?)<\/a>/gi;

  let match: RegExpExecArray | null;
  let scanned = 0;
  while ((match = anchorRe.exec(html)) !== null && scanned < 220) {
    scanned += 1;
    const rawHref = match[1].trim();
    if (/^(javascript:|mailto:|tel:|data:)/i.test(rawHref)) continue;
    let resolved: URL;
    try {
      resolved = new URL(rawHref, base);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
    const sameHost =
      resolved.hostname.replace(/^www\./i, '').toLowerCase() ===
      base.hostname.replace(/^www\./i, '').toLowerCase();
    const label = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const hay = `${resolved.pathname.toLowerCase()} ${label.toLowerCase()}`;

    if (/\b(about|about-us|quienes|über)\b/i.test(hay)) trustSet.add('About');
    if (/\b(contact|contacto|kontakt|support)\b/i.test(hay)) trustSet.add('Contact');
    if (/\b(terms|tos|agb|condiciones)\b/i.test(hay)) trustSet.add('Terms');
    if (/\b(privacy|privacidad|datenschutz)\b/i.test(hay)) trustSet.add('Privacy');
    if (/\b(faq|help|pricing|tarifas|preise)\b/i.test(hay)) trustSet.add('FAQ/Pricing');

    if (
      sameHost &&
      signupMap.size < 6 &&
      /(add-new-website|add-website|add-site|add-portal|submit-site|submit-website|submit-domain|become-a-publisher|publisher|webmaster|contributor|author|vendor|bulk|csv|upload|register|signup|sign-up|join|sell-guest|write-for-us)/i.test(
        hay
      ) &&
      !/\b(login|signin|sign-in|blog\/|privacy|terms)\b/i.test(resolved.pathname.toLowerCase())
    ) {
      const cleanUrl = `${resolved.origin}${resolved.pathname}${resolved.search}`;
      if (!signupMap.has(cleanUrl)) {
        signupMap.set(cleanUrl, {
          label: label || resolved.pathname || 'Signup / Add Site',
          url: cleanUrl,
        });
      }
    }
  }

  return {
    signupLinks: Array.from(signupMap.values()),
    trustPages: Array.from(trustSet),
  };
}

function uniq(arr: string[]): string[] {
  return Array.from(new Set(arr.filter(Boolean)));
}

export async function inspectPortalUrl(rawUrl: string): Promise<PortalInspectionResult> {
  const inputUrl = String(rawUrl || '').trim();
  let parsedDomain = '';
  try {
    const u = normalizeCandidateUrl(inputUrl);
    parsedDomain = u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch (err) {
    return {
      inputUrl,
      finalUrl: inputUrl,
      domain: '',
      reachable: false,
      statusCode: 0,
      https: /^https:/i.test(inputUrl),
      responseMs: 0,
      title: '',
      description: '',
      rolesDetected: [],
      bulkUploadSupported: false,
      bulkSignals: [],
      verificationLabel: 'Unreachable',
      verificationSignals: [],
      payoutMethods: [],
      commissionNote: '',
      signupLinks: [],
      trustPages: [],
      noindexWarning: false,
      robotsTxtFound: false,
      aiBots: [],
      aiVisibility: 'Low',
      trustScore: 0,
      opportunityScore: 0,
      warnings: [err instanceof Error ? err.message : 'Invalid URL'],
      error: err instanceof Error ? err.message : 'Invalid URL',
    };
  }

  try {
    const fetched = await safeFetchPublicText(inputUrl, FETCH_TIMEOUT_MS);
    const finalObj = new URL(fetched.finalUrl);
    const domain = finalObj.hostname.replace(/^www\./i, '').toLowerCase();
    const isHttps = finalObj.protocol === 'https:';
    const html = fetched.html || '';
    const titleMatch = html.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : domain;
    const isBotChallenge =
      (fetched.statusCode === 403 || fetched.statusCode === 503) &&
      /(attention required!\s*\|\s*cloudflare|just a moment\.\.\.|cf-browser-verification|checking your browser)/i.test(
        `${title} ${html.slice(0, 6000)}`
      );
    const description = isBotChallenge ? '' : extractMeta(html, 'name', 'description');
    const robotsMeta = isBotChallenge ? '' : extractMeta(html, 'name', 'robots').toLowerCase();
    const noindexWarning = !isBotChallenge && robotsMeta.includes('noindex');
    const text = isBotChallenge ? '' : extractPlainText(html);
    const lowerText = text.toLowerCase();
    const combinedSignals = isBotChallenge ? '' : `${title.toLowerCase()} ${description.toLowerCase()} ${lowerText}`;

    // Check robots.txt in parallel safely
    let robotsTxtFound = false;
    let aiBots: InspectedAiBot[] = [];
    try {
      const rResp = await safeFetchPublicText(`${finalObj.origin}/robots.txt`, ROBOTS_TIMEOUT_MS);
      if (rResp.statusCode >= 200 && rResp.statusCode < 300 && rResp.html.toLowerCase().includes('user-agent')) {
        robotsTxtFound = true;
        aiBots = parseRobotsAiBots(rResp.html);
      }
    } catch {
      robotsTxtFound = false;
    }

    const { signupLinks, trustPages } = extractSignupAndTrustLinks(html, fetched.finalUrl);

    // Role signals
    const roles: string[] = [];
    if (/(publisher|add your website|add your site|add your portal|submit your domain|sell guest post|monetize your blog|webseite hinzufügen|añadir tu web|alta de medios)/i.test(combinedSignals)) {
      roles.push('Publisher');
    }
    if (/(webmaster|site owner|website owner|media owner|portal owner)/i.test(combinedSignals)) {
      roles.push('Webmaster');
    }
    if (/(contributor|become a contributor|write for us|guest author|submit article|autor|redactor)/i.test(combinedSignals)) {
      roles.push('Author / Contributor');
    }
    if (/(link insertion|niche edit|existing article|insert link)/i.test(combinedSignals)) {
      roles.push('Link Insertion');
    }
    if (/(vendor|seller|list your website|marketplace|media kit)/i.test(combinedSignals)) {
      roles.push('Marketplace Seller');
    }

    // Bulk upload signals
    const bulkSignals: string[] = [];
    if (/\bbulk upload\b|\bupload in bulk\b|\bbatch import\b|\bbulk import\b/i.test(combinedSignals)) {
      bulkSignals.push('Bulk upload mention');
    }
    if (/\bcsv\b|\b\.xlsx\b|\bexcel template\b|\bspreadsheet\b/i.test(combinedSignals)) {
      bulkSignals.push('CSV / Excel mention');
    }
    if (/import (multiple |your )?(sites|websites|domains)/i.test(combinedSignals)) {
      bulkSignals.push('Multi-site import');
    }
    const bulkUploadSupported = bulkSignals.length > 0;

    // Verification signals
    const verSignals: string[] = [];
    let verificationLabel = 'Unknown (Check Signup)';
    if (/(no verification|without verification|instant approval|auto-approve|no admin approval)/i.test(combinedSignals)) {
      verSignals.push('Instant / no-admin wording');
      verificationLabel = 'No Admin Gate / Instant';
    }
    if (/(email verification|verify your email|self-serve|start selling in minutes|free signup|create account)/i.test(combinedSignals)) {
      verSignals.push('Self-serve / email signup');
      if (verificationLabel === 'Unknown (Check Signup)') {
        verificationLabel = 'Light / Self-Serve';
      }
    }
    if (/(meta tag|txt record|dns record|verify ownership|html file upload|google analytics|search console)/i.test(combinedSignals)) {
      verSignals.push('Ownership check (Meta/DNS/File)');
      if (verificationLabel === 'Unknown (Check Signup)') {
        verificationLabel = 'Meta / DNS / File Check';
      }
    }
    if (/(manual review|editorial review|admin approval|team reviews|reviewed within|moderation)/i.test(combinedSignals)) {
      verSignals.push('Manual / editorial review');
      if (!verSignals.includes('Instant / no-admin wording')) {
        verificationLabel = 'Manual Review';
      }
    }

    // Payout & commission signals
    const payoutMethods: string[] = [];
    if (/\bpaypal\b/i.test(combinedSignals)) payoutMethods.push('PayPal');
    if (/\bstripe\b/i.test(combinedSignals)) payoutMethods.push('Stripe');
    if (/\bwise\b|\btransferwise\b/i.test(combinedSignals)) payoutMethods.push('Wise');
    if (/\bpayoneer\b/i.test(combinedSignals)) payoutMethods.push('Payoneer');
    if (/\bbank transfer\b|\bwire transfer\b|\bsepa\b/i.test(combinedSignals)) payoutMethods.push('Bank/SEPA');
    if (/\busdt\b|\bcrypto\b|\bbitcoin\b/i.test(combinedSignals)) payoutMethods.push('Crypto/USDT');

    let commissionNote = '';
    const commMatch = text.match(/(\b(?:keep|earn|receive|get|payout|commission|fee)[^.]{0,35}\b\d{1,2}\s*%|\b\d{1,2}\s*%\s*(?:commission|fee|payout|revenue share))/i);
    if (commMatch) {
      commissionNote = commMatch[0].replace(/\s+/g, ' ').trim().slice(0, 120);
    }

    // Warnings & trust/spam checks
    const warnings: string[] = [];
    const reachable = fetched.statusCode >= 200 && fetched.statusCode < 400;
    if (isBotChallenge) {
      warnings.push('Protected by Cloudflare/bot shield — open manually in browser to inspect');
    } else if (!reachable) {
      warnings.push(`Returned HTTP ${fetched.statusCode}`);
    }
    if (!isHttps) warnings.push('No HTTPS encryption');
    if (noindexWarning) warnings.push('Page has meta noindex (hidden from search/AI)');
    if (/(domain is for sale|buy this domain|sedoparking|godaddy parked|parked free)/i.test(combinedSignals)) {
      warnings.push('Looks parked or for sale');
    }
    if (verSignals.includes('Instant / no-admin wording') && trustPages.length < 2) {
      warnings.push('Zero-verification + minimal trust pages — check buyer quality before uploading');
    }
    const blockedAiCount = aiBots.filter((b) => !b.allowed).length;
    if (aiBots.length > 0 && blockedAiCount >= 3) {
      warnings.push('robots.txt blocks most AI crawlers');
    }
    if (fetched.elapsedMs > 4500) {
      warnings.push('Slow server response (>4.5s)');
    }

    // AI / Search visibility rating
    let aiVisibility: 'High' | 'Medium' | 'Low' = 'Medium';
    if ((!reachable && !isBotChallenge) || noindexWarning || (aiBots.length > 0 && blockedAiCount >= 4)) {
      aiVisibility = 'Low';
    } else if (isBotChallenge && robotsTxtFound && blockedAiCount <= 1) {
      aiVisibility = 'Medium';
    } else if (isHttps && (aiBots.length === 0 || blockedAiCount <= 1) && description.length > 20) {
      aiVisibility = 'High';
    }

    // Trust Score (0-100)
    let trustScore = 20;
    if (reachable) trustScore += 20;
    if (isHttps) trustScore += 15;
    trustScore += Math.min(24, trustPages.length * 6);
    if (!noindexWarning) trustScore += 8;
    if (payoutMethods.length > 0) trustScore += 8;
    if (robotsTxtFound && blockedAiCount <= 1) trustScore += 5;
    if (warnings.some((w) => w.includes('parked'))) trustScore -= 45;
    if (verSignals.includes('Instant / no-admin wording')) trustScore -= 8;
    trustScore = Math.max(0, Math.min(100, trustScore));

    // Opportunity Score (0-100): best for publisher discovery workflow
    let oppScore = 15;
    if (reachable) oppScore += 15;
    oppScore += Math.min(24, roles.length * 8);
    if (bulkUploadSupported) oppScore += 20;
    if (verificationLabel.includes('No Admin') || verificationLabel.includes('Light')) oppScore += 16;
    else if (verificationLabel.includes('Meta')) oppScore += 8;
    if (signupLinks.length > 0) oppScore += 6;
    if (aiVisibility === 'High') oppScore += 6;
    if (payoutMethods.length > 0) oppScore += 4;
    if (trustScore < 40) oppScore -= 20;
    oppScore = Math.max(0, Math.min(100, oppScore));

    return {
      inputUrl,
      finalUrl: fetched.finalUrl,
      domain,
      reachable,
      statusCode: fetched.statusCode,
      https: isHttps,
      responseMs: fetched.elapsedMs,
      title: title.slice(0, 140),
      description: description.slice(0, 260),
      rolesDetected: roles.length > 0 ? uniq(roles) : ['Check manually'],
      bulkUploadSupported,
      bulkSignals: uniq(bulkSignals),
      verificationLabel,
      verificationSignals: uniq(verSignals),
      payoutMethods: uniq(payoutMethods),
      commissionNote,
      signupLinks,
      trustPages,
      noindexWarning,
      robotsTxtFound,
      aiBots,
      aiVisibility,
      trustScore,
      opportunityScore: oppScore,
      warnings: uniq(warnings),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not fetch URL';
    return {
      inputUrl,
      finalUrl: inputUrl,
      domain: parsedDomain,
      reachable: false,
      statusCode: 0,
      https: /^https:/i.test(inputUrl),
      responseMs: 0,
      title: parsedDomain || 'Unreachable',
      description: '',
      rolesDetected: [],
      bulkUploadSupported: false,
      bulkSignals: [],
      verificationLabel: 'Unreachable',
      verificationSignals: [],
      payoutMethods: [],
      commissionNote: '',
      signupLinks: [],
      trustPages: [],
      noindexWarning: false,
      robotsTxtFound: false,
      aiBots: [],
      aiVisibility: 'Low',
      trustScore: 0,
      opportunityScore: 0,
      warnings: [message],
      error: message,
    };
  }
}
