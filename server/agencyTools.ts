import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { BackgroundJob, BackgroundJobItem, DomainHealthResult, FxRatesMap, OpportunityInsight } from '../src/types';
import { isSafePublicHttpUrl } from './platformChecker.ts';

const JOBS_DATA_DIR = path.resolve(process.cwd(), '.data');
const JOBS_STORE_PATH = (() => {
  try {
    fs.mkdirSync(JOBS_DATA_DIR, { recursive: true });
    return path.join(JOBS_DATA_DIR, 'semitynjournal-jobs.json');
  } catch {
    return path.resolve('/tmp', 'semitynjournal-jobs.json');
  }
})();

// --- Live FX Rates (with 6h cache & safe fallback) ---
const FALLBACK_RATES: FxRatesMap = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.38,
  AUD: 1.52,
  source: 'fallback',
};

let fxCache: { rates: FxRatesMap; fetchedAtMs: number } | null = null;

export async function fetchLiveFxRates(): Promise<FxRatesMap> {
  const now = Date.now();
  if (fxCache && now - fxCache.fetchedAtMs < 6 * 3600 * 1000) {
    return fxCache.rates;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);

    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as { result?: string; rates?: Record<string, number> };
    const r = data?.rates;
    if (!r || !Number.isFinite(r.EUR) || !Number.isFinite(r.GBP)) {
      throw new Error('Incomplete rates payload');
    }

    const rates: FxRatesMap = {
      USD: 1,
      EUR: Math.round(r.EUR * 10000) / 10000,
      GBP: Math.round(r.GBP * 10000) / 10000,
      CAD: Number.isFinite(r.CAD) ? Math.round(r.CAD * 10000) / 10000 : FALLBACK_RATES.CAD,
      AUD: Number.isFinite(r.AUD) ? Math.round(r.AUD * 10000) / 10000 : FALLBACK_RATES.AUD,
      updatedAt: new Date().toISOString(),
      source: 'live',
    };
    fxCache = { rates, fetchedAtMs: now };
    return rates;
  } catch {
    return {
      ...FALLBACK_RATES,
      updatedAt: new Date().toISOString(),
      source: 'fallback',
    };
  }
}

// --- SSRF-Safe Domain Health Checker ---
function normalizeHost(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .replace(/[^a-z0-9.-]/g, '');
}

function extractTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i);
  if (!m) return '';
  return m[1].replace(/\s+/g, ' ').replace(/<[^>]+>/g, '').trim().slice(0, 120);
}

function detectNoindex(html: string): boolean {
  return /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html)
    || /<meta[^>]+content=["'][^"']*noindex[^"']*["'][^>]+name=["']robots["']/i.test(html);
}

export async function checkSingleDomainHealth(input: {
  domain: string;
  url?: string;
  dr?: number;
  traffic?: number;
}): Promise<DomainHealthResult> {
  const domain = normalizeHost(input.domain || input.url || '');
  const nowIso = new Date().toISOString();
  const baseUrl = domain ? `https://${domain}` : '';

  if (!domain || !domain.includes('.') || domain.length < 4) {
    return {
      domain: input.domain || 'invalid',
      url: input.url || '',
      checkedUrl: '',
      ok: false,
      statusCode: 0,
      sslValid: false,
      redirected: false,
      finalUrl: '',
      responseMs: 0,
      title: '',
      noindexWarning: false,
      qualityScore: 0,
      issues: ['Invalid domain format'],
      checkedAt: nowIso,
    };
  }

  const candidateUrl = input.url && /^https?:\/\//i.test(input.url) ? input.url : baseUrl;
  if (!isSafePublicHttpUrl(candidateUrl)) {
    return {
      domain,
      url: candidateUrl,
      checkedUrl: candidateUrl,
      ok: false,
      statusCode: 0,
      sslValid: false,
      redirected: false,
      finalUrl: '',
      responseMs: 0,
      title: '',
      noindexWarning: false,
      qualityScore: 0,
      issues: ['Blocked unsafe or private URL'],
      checkedAt: nowIso,
    };
  }

  const issues: string[] = [];
  let statusCode = 0;
  let sslValid = false;
  let redirected = false;
  let finalUrl = candidateUrl;
  let responseMs = 0;
  let title = '';
  let noindexWarning = false;
  let ok = false;

  const attemptFetch = async (target: string, isHttps: boolean) => {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const resp = await fetch(target, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SemitynJournalHealthBot/1.0)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        },
      });
      clearTimeout(timer);
      const elapsed = Date.now() - start;
      const bodyText = (await resp.text()).slice(0, 65000);
      return {
        status: resp.status,
        finalUrl: resp.url || target,
        redirected: resp.redirected || (resp.url && normalizeHost(resp.url) !== domain),
        elapsed,
        bodyText,
        https: isHttps && (resp.url ? resp.url.startsWith('https://') : true),
        error: '',
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        status: 0,
        finalUrl: '',
        redirected: false,
        elapsed: Date.now() - start,
        bodyText: '',
        https: false,
        error: err instanceof Error ? err.message : 'Network error',
      };
    }
  };

  let res = await attemptFetch(baseUrl, true);
  if (res.status > 0) {
    sslValid = res.https;
  } else {
    issues.push(`HTTPS failed: ${res.error.slice(0, 80)}`);
    const httpUrl = `http://${domain}`;
    if (isSafePublicHttpUrl(httpUrl)) {
      res = await attemptFetch(httpUrl, false);
      sslValid = res.https;
    }
  }

  statusCode = res.status;
  responseMs = res.elapsed;
  finalUrl = res.finalUrl || baseUrl;
  redirected = Boolean(res.redirected);

  if (statusCode >= 200 && statusCode < 400) {
    ok = true;
    title = extractTitle(res.bodyText);
    noindexWarning = detectNoindex(res.bodyText);
    if (!sslValid) issues.push('No valid HTTPS / SSL');
    if (redirected && finalUrl && normalizeHost(finalUrl) !== domain) {
      issues.push(`Redirects to ${normalizeHost(finalUrl)}`);
    }
    if (noindexWarning) issues.push('Page has meta robots noindex');
    if (responseMs > 4000) issues.push(`Slow response (${responseMs}ms)`);
  } else if (statusCode > 0) {
    issues.push(`HTTP ${statusCode} error`);
  } else {
    issues.push(res.error ? `Unreachable: ${res.error.slice(0, 80)}` : 'Unreachable');
  }

  const dr = Number(input.dr || 0);
  const traffic = Number(input.traffic || 0);
  if (dr > 0 && dr < 20) issues.push(`Low DR (${dr})`);
  if (traffic > 0 && traffic < 500) issues.push(`Low traffic (${traffic})`);

  let score = 100;
  if (!ok) score -= 55;
  if (!sslValid) score -= 20;
  if (noindexWarning) score -= 25;
  if (redirected && finalUrl && normalizeHost(finalUrl) !== domain) score -= 12;
  if (responseMs > 4000) score -= 8;
  if (dr > 0 && dr < 20) score -= 10;
  if (traffic > 0 && traffic < 500) score -= 10;
  score = Math.max(0, Math.min(100, score));

  return {
    domain,
    url: candidateUrl,
    checkedUrl: baseUrl,
    ok,
    statusCode,
    sslValid,
    redirected,
    finalUrl,
    responseMs,
    title,
    noindexWarning,
    qualityScore: score,
    issues: Array.from(new Set(issues)),
    checkedAt: nowIso,
  };
}

export async function runBulkDomainHealthCheck(
  items: Array<{ domain: string; url?: string; dr?: number; traffic?: number }>,
  concurrency = 5
): Promise<DomainHealthResult[]> {
  const clean = items.slice(0, 60);
  const results: DomainHealthResult[] = new Array(clean.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(concurrency, clean.length || 1) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= clean.length) break;
      results[idx] = await checkSingleDomainHealth(clean[idx]);
    }
  });

  await Promise.all(workers);
  return results;
}

// --- Instant Alerts Dispatcher (Telegram Bot API + SSRF-safe Webhook) ---
export async function dispatchAlerts(params: {
  title: string;
  message: string;
  severity?: 'info' | 'warning' | 'error' | 'success';
  telegramBotToken?: string;
  telegramChatId?: string;
  webhookUrl?: string;
}): Promise<{
  ok: boolean;
  channels: Array<{ channel: 'telegram' | 'webhook'; ok: boolean; detail: string }>;
}> {
  const channels: Array<{ channel: 'telegram' | 'webhook'; ok: boolean; detail: string }> = [];
  const prefix =
    params.severity === 'error'
      ? 'ALERT'
      : params.severity === 'warning'
        ? 'WARNING'
        : params.severity === 'success'
          ? 'OK'
          : 'INFO';
  const text = `[SemitynJournal · ${prefix}] ${params.title}\n${params.message}`.slice(0, 3500);

  if (params.telegramBotToken?.trim() && params.telegramChatId?.trim()) {
    const token = params.telegramBotToken.trim();
    const chatId = params.telegramChatId.trim();
    if (!/^[0-9]+:[A-Za-z0-9_-]{20,}$/.test(token)) {
      channels.push({ channel: 'telegram', ok: false, detail: 'Invalid Telegram Bot Token format' });
    } else {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const resp = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          channels.push({ channel: 'telegram', ok: true, detail: 'Sent to Telegram' });
        } else {
          const errText = (await resp.text()).slice(0, 160);
          channels.push({ channel: 'telegram', ok: false, detail: `Telegram HTTP ${resp.status}: ${errText}` });
        }
      } catch (err) {
        channels.push({
          channel: 'telegram',
          ok: false,
          detail: err instanceof Error ? err.message : 'Telegram request failed',
        });
      }
    }
  }

  if (params.webhookUrl?.trim()) {
    const hook = params.webhookUrl.trim();
    if (!isSafePublicHttpUrl(hook)) {
      channels.push({ channel: 'webhook', ok: false, detail: 'Blocked unsafe or private webhook URL' });
    } else {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const resp = await fetch(hook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'SemitynJournal',
            severity: params.severity || 'info',
            title: params.title,
            message: params.message,
            text, // Compatible with Slack / Mattermost
            content: text, // Compatible with Discord
            timestamp: new Date().toISOString(),
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          channels.push({ channel: 'webhook', ok: true, detail: `Webhook HTTP ${resp.status}` });
        } else {
          channels.push({ channel: 'webhook', ok: false, detail: `Webhook HTTP ${resp.status}` });
        }
      } catch (err) {
        channels.push({
          channel: 'webhook',
          ok: false,
          detail: err instanceof Error ? err.message : 'Webhook request failed',
        });
      }
    }
  }

  return {
    ok: channels.length > 0 && channels.some((c) => c.ok),
    channels,
  };
}

// --- Persistent Background Job Queue with Auto-Retry ---
const jobsByToken = new Map<string, BackgroundJob[]>();
const activeJobIds = new Set<string>();
const cancelledJobIds = new Set<string>();

function loadJobsStore(): void {
  try {
    if (!fs.existsSync(JOBS_STORE_PATH)) return;
    const raw = fs.readFileSync(JOBS_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, BackgroundJob[]>;
    for (const [token, list] of Object.entries(parsed)) {
      if (Array.isArray(list)) jobsByToken.set(token, list.slice(0, 30));
    }
  } catch {
    // Ignore corrupted cache
  }
}

function saveJobsStore(): void {
  try {
    const obj: Record<string, BackgroundJob[]> = {};
    for (const [token, list] of jobsByToken.entries()) {
      obj[token] = list.slice(0, 30);
    }
    const tmp = `${JOBS_STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
    fs.renameSync(tmp, JOBS_STORE_PATH);
  } catch {
    // Non-fatal
  }
}

loadJobsStore();

export function listJobsForWorkspace(token: string): BackgroundJob[] {
  return (jobsByToken.get(token) || []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function updateJobCounters(job: BackgroundJob): void {
  job.doneCount = job.items.filter((i) => i.status === 'done' || i.status === 'skipped').length;
  job.failedCount = job.items.filter((i) => i.status === 'failed').length;
  job.updatedAt = new Date().toISOString();
}

async function processJobAsync(job: BackgroundJob, alertConfig?: {
  telegramBotToken?: string;
  telegramChatId?: string;
  webhookUrl?: string;
}): Promise<void> {
  if (activeJobIds.has(job.id)) return;
  activeJobIds.add(job.id);
  cancelledJobIds.delete(job.id);
  job.status = 'running';
  job.updatedAt = new Date().toISOString();
  saveJobsStore();

  try {
    for (const item of job.items) {
      if (cancelledJobIds.has(job.id)) break;
      if (item.status === 'done' || item.status === 'skipped') continue;

      item.status = 'running';
      item.attempts += 1;
      item.updatedAt = new Date().toISOString();
      saveJobsStore();

      try {
        if (job.type === 'health_check') {
          const check = await checkSingleDomainHealth({ domain: item.domain || item.label });
          if (check.ok) {
            item.status = 'done';
            item.message = `HTTP ${check.statusCode} · SSL ${check.sslValid ? 'OK' : 'Missing'} · Score ${check.qualityScore}/100`;
          } else if (item.attempts < item.maxAttempts) {
            // One retry with backoff on transient unreachable error
            await new Promise((r) => setTimeout(r, 800 * item.attempts));
            const retryRes = await checkSingleDomainHealth({ domain: item.domain || item.label });
            item.attempts += 1;
            if (retryRes.ok) {
              item.status = 'done';
              item.message = `Recovered on retry · HTTP ${retryRes.statusCode} · Score ${retryRes.qualityScore}/100`;
            } else {
              item.status = 'failed';
              item.message = retryRes.issues.join('; ') || `HTTP ${retryRes.statusCode}`;
            }
          } else {
            item.status = 'failed';
            item.message = check.issues.join('; ') || `HTTP ${check.statusCode}`;
          }
        } else if (job.type === 'alert_test') {
          const alertRes = await dispatchAlerts({
            title: job.title,
            message: item.label,
            severity: 'info',
            telegramBotToken: alertConfig?.telegramBotToken,
            telegramChatId: alertConfig?.telegramChatId,
            webhookUrl: alertConfig?.webhookUrl,
          });
          item.status = alertRes.ok ? 'done' : 'failed';
          item.message =
            alertRes.channels.map((c) => `${c.channel}: ${c.detail}`).join(' | ') ||
            'No alert channel configured';
        } else {
          item.status = 'skipped';
          item.message = 'Manual queue job recorded';
        }
      } catch (err) {
        item.status = 'failed';
        item.message = err instanceof Error ? err.message : 'Job item failed';
      }

      item.updatedAt = new Date().toISOString();
      updateJobCounters(job);
      saveJobsStore();
    }

    if (!cancelledJobIds.has(job.id)) {
      updateJobCounters(job);
      if (job.failedCount === 0) job.status = 'completed';
      else if (job.doneCount > 0) job.status = 'partial_failed';
      else job.status = 'failed';
      saveJobsStore();
    }
  } finally {
    activeJobIds.delete(job.id);
    cancelledJobIds.delete(job.id);
  }
}

export function enqueueBackgroundJob(params: {
  workspaceToken: string;
  type: BackgroundJob['type'];
  title: string;
  items: Array<{ label: string; domain?: string }>;
  alertConfig?: { telegramBotToken?: string; telegramChatId?: string; webhookUrl?: string };
}): BackgroundJob {
  const nowIso = new Date().toISOString();
  const job: BackgroundJob = {
    id: `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
    workspaceToken: params.workspaceToken,
    type: params.type,
    title: String(params.title || 'Background Job').slice(0, 120),
    status: 'queued',
    totalCount: Math.min(80, params.items.length),
    doneCount: 0,
    failedCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    items: params.items.slice(0, 80).map((it, idx): BackgroundJobItem => ({
      id: `ji_${idx + 1}`,
      label: String(it.label || it.domain || `Item ${idx + 1}`).slice(0, 160),
      domain: it.domain ? normalizeHost(it.domain) : undefined,
      status: 'pending',
      attempts: 0,
      maxAttempts: 2,
      message: 'Queued',
      updatedAt: nowIso,
    })),
  };

  const existing = jobsByToken.get(params.workspaceToken) || [];
  jobsByToken.set(params.workspaceToken, [job, ...existing].slice(0, 30));
  saveJobsStore();
  void processJobAsync(job, params.alertConfig);
  return job;
}

export function retryFailedJob(token: string, jobId: string): BackgroundJob | null {
  const list = jobsByToken.get(token) || [];
  const job = list.find((j) => j.id === jobId);
  if (!job) return null;
  for (const item of job.items) {
    if (item.status === 'failed') {
      item.status = 'pending';
      item.message = 'Queued for retry';
      item.updatedAt = new Date().toISOString();
    }
  }
  job.status = 'queued';
  updateJobCounters(job);
  saveJobsStore();
  void processJobAsync(job);
  return job;
}

export function cancelJob(token: string, jobId: string): BackgroundJob | null {
  const list = jobsByToken.get(token) || [];
  const job = list.find((j) => j.id === jobId);
  if (!job) return null;
  cancelledJobIds.add(job.id);
  job.status = 'cancelled';
  job.updatedAt = new Date().toISOString();
  saveJobsStore();
  return job;
}

// --- Deterministic + Optional AI Opportunity Finder ---
export function buildDeterministicOpportunities(params: {
  sites: Array<{ domain: string; dr?: number; da?: number; traffic?: number; guestPostPrice?: number; linkInsertionPrice?: number; currency?: string; niche?: string }>;
  platforms: Array<{ id: string; name: string; priceMarkupPercent?: number; priceFlatMarkup?: number }>;
  knownSites: Array<{ platformId: string; domain: string }>;
  minProfitPercent: number;
  platformCommissions: Record<string, number>;
}): OpportunityInsight[] {
  const insights: OpportunityInsight[] = [];
  const knownByPlatform = new Map<string, Set<string>>();
  for (const k of params.knownSites) {
    const set = knownByPlatform.get(k.platformId) || new Set<string>();
    set.add(normalizeHost(k.domain));
    knownByPlatform.set(k.platformId, set);
  }

  // 1. High-DR missing listings per platform
  for (const plat of params.platforms.slice(0, 12)) {
    const existing = knownByPlatform.get(plat.id) || new Set<string>();
    const missingHighDr = params.sites
      .filter((s) => !existing.has(normalizeHost(s.domain)) && (s.dr || 0) >= 35)
      .sort((a, b) => (b.dr || 0) - (a.dr || 0));
    if (missingHighDr.length > 0) {
      insights.push({
        id: `opp_missing_${plat.id}`,
        severity: missingHighDr.length >= 10 ? 'high' : 'medium',
        category: 'missing_listing',
        title: `${missingHighDr.length} high-DR sites missing on ${plat.name}`,
        detail: `Top unlisted domains (DR 35+) are not yet recorded on ${plat.name}. Listing them expands buyer reach immediately.`,
        actionHint: `Open Campaign Runner -> select ${plat.name} -> click Select Not Listed.`,
        domains: missingHighDr.slice(0, 8).map((s) => s.domain),
      });
    }
  }

  // 2. Margin risk (markup vs platform commission)
  for (const plat of params.platforms.slice(0, 12)) {
    const commKey = plat.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const commEntry = Object.entries(params.platformCommissions || {}).find(([k]) =>
      commKey.includes(k.toLowerCase().replace(/[^a-z0-9]/g, ''))
    );
    const commPct = commEntry ? Number(commEntry[1] || 0) : 0;
    const markupPct = Number(plat.priceMarkupPercent || 0);
    const effectiveMargin = ((1 + markupPct / 100) * (1 - commPct / 100) - 1) * 100;
    if (commPct > 0 && effectiveMargin < (params.minProfitPercent || 10)) {
      insights.push({
        id: `opp_margin_${plat.id}`,
        severity: effectiveMargin < 0 ? 'high' : 'medium',
        category: 'margin_risk',
        title: `${plat.name} margin risk (${Math.round(effectiveMargin * 10) / 10}% net)`,
        detail: `Current markup (+${markupPct}%) minus ${commPct}% platform commission leaves less than your ${params.minProfitPercent}% minimum profit floor.`,
        actionHint: `Increase ${plat.name} markup in Platforms & Rules or apply Guardrail Floor.`,
        domains: [],
      });
    }
  }

  // 3. Pricing outliers (zero or very low price on high-DR sites)
  const underpriced = params.sites.filter(
    (s) => (s.dr || 0) >= 40 && (s.guestPostPrice || 0) > 0 && (s.guestPostPrice || 0) < 60
  );
  if (underpriced.length > 0) {
    insights.push({
      id: 'opp_underpriced',
      severity: 'medium',
      category: 'pricing',
      title: `${underpriced.length} high-DR sites may be underpriced`,
      detail: `These DR 40+ sites are listed under 60 ${underpriced[0].currency || 'USD'} guest post cost. Check if markup or base rate should be raised.`,
      actionHint: 'Review prices in Master Inventory or Margin Guardrails.',
      domains: underpriced.slice(0, 8).map((s) => s.domain),
    });
  }

  const missingPrice = params.sites.filter((s) => !(s.guestPostPrice || 0) && !(s.linkInsertionPrice || 0));
  if (missingPrice.length > 0) {
    insights.push({
      id: 'opp_noprice',
      severity: 'high',
      category: 'quality',
      title: `${missingPrice.length} sites have no GP or LI price`,
      detail: 'Unpriced domains can block API uploads or show $0 inside client pitch lists.',
      actionHint: 'Edit or run AI Enrich on these sites in Master Inventory.',
      domains: missingPrice.slice(0, 8).map((s) => s.domain),
    });
  }

  // 4. Low quality / missing metrics warning
  const missingMetrics = params.sites.filter((s) => !(s.dr || 0) && !(s.da || 0) && !(s.traffic || 0));
  if (missingMetrics.length > 0) {
    insights.push({
      id: 'opp_metrics',
      severity: 'low',
      category: 'quality',
      title: `${missingMetrics.length} sites missing DR/DA/Traffic metrics`,
      detail: 'Complete SEO metrics improve acceptance rates and make Client Portal pitch lists convert better.',
      actionHint: 'Fill metrics or run Domain Health check before pitching clients.',
      domains: missingMetrics.slice(0, 8).map((s) => s.domain),
    });
  }

  return insights.slice(0, 12);
}
