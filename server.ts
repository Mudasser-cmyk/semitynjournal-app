import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildChromeExtensionZip } from './server/extensionBuilder.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BRIDGE_STORE_PATH = path.resolve('/tmp', 'semitynjournal-bridge.json');

interface BridgeReport {
  id: string;
  campaignId: string;
  platformId: string;
  itemId: string;
  domain: string;
  status: 'already_listed' | 'added' | 'updated' | 'skipped' | 'failed';
  message: string;
  browserProfile: string;
  reportedAt: string;
}

interface BridgeScan {
  id: string;
  platformId: string;
  domains: string[];
  browserProfile: string;
  scannedAt: string;
}

interface BridgeWorkspaceState {
  campaign: Record<string, unknown> | null;
  platform: Record<string, unknown> | null;
  items: Array<Record<string, unknown>>;
  knownDomains: string[];
  reports: BridgeReport[];
  scans: BridgeScan[];
  updatedAt: string;
}

const bridgeStore = new Map<string, BridgeWorkspaceState>();

function loadBridgeStore(): void {
  try {
    if (fs.existsSync(BRIDGE_STORE_PATH)) {
      const raw = fs.readFileSync(BRIDGE_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, BridgeWorkspaceState>;
      for (const [token, val] of Object.entries(parsed)) {
        bridgeStore.set(token, val);
      }
    }
  } catch {
    // Start fresh if tmp cache is unreadable
  }
}

function saveBridgeStore(): void {
  try {
    const obj: Record<string, BridgeWorkspaceState> = {};
    for (const [k, v] of bridgeStore.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(BRIDGE_STORE_PATH, JSON.stringify(obj), 'utf8');
  } catch {
    // Non-fatal tmp cache write failure
  }
}

loadBridgeStore();

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeDomain(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0];
}

function isValidToken(token: unknown): token is string {
  return typeof token === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(token);
}

function extractDomainsFromUnknown(payload: unknown, depth = 0): string[] {
  if (depth > 5 || payload == null) return [];
  const found = new Set<string>();
  const regex =
    /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|io|co|uk|de|es|fr|it|ca|au|in|pk|info|biz|tech|ai|news|blog|online|site|me|us|eu)\b/gi;

  if (typeof payload === 'string') {
    const matches = payload.match(regex) || [];
    for (const m of matches) {
      const clean = normalizeDomain(m);
      if (clean && !clean.endsWith('linkio.com') && !clean.endsWith('growwer.com')) {
        found.add(clean);
      }
    }
  } else if (Array.isArray(payload)) {
    for (const item of payload) {
      for (const d of extractDomainsFromUnknown(item, depth + 1)) found.add(d);
    }
  } else if (typeof payload === 'object') {
    for (const val of Object.values(payload as Record<string, unknown>)) {
      for (const d of extractDomainsFromUnknown(val, depth + 1)) found.add(d);
    }
  }
  return Array.from(found);
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Scoped CORS exclusively for browser extension bridge endpoints (authenticated via syncToken)
  app.use('/api/extension', (req, res, next) => {
    const origin = req.headers.origin || '*';
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-sync-token');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // 1. Download dynamically pre-configured Chrome Extension ZIP
  app.get('/api/extension/download', async (req, res) => {
    try {
      const rawToken = typeof req.query.token === 'string' ? req.query.token : '';
      const syncToken = isValidToken(rawToken) ? rawToken : 'sj_demo_token_configure_in_app';
      const workspaceName =
        typeof req.query.workspace === 'string' ? req.query.workspace.slice(0, 80) : 'SemitynJournal';

      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
      const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
      const derivedAppUrl = process.env.APP_URL || `${proto}://${host}`;

      const zipBuffer = await buildChromeExtensionZip({
        appUrl: derivedAppUrl,
        syncToken,
        workspaceName,
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="semitynjournal-extension.zip"');
      res.send(zipBuffer);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to package extension';
      res.status(500).json({ error: msg });
    }
  });

  // 2. Web App -> Push Active Campaign Queue to Extension Bridge
  app.post('/api/extension/publish-queue', (req, res) => {
    const { syncToken, campaign, platform, items, knownDomains } = req.body || {};
    if (!isValidToken(syncToken)) {
      res.status(400).json({ error: 'Valid syncToken is required.' });
      return;
    }
    if (!campaign || !platform || !Array.isArray(items)) {
      res.status(400).json({ error: 'campaign, platform, and items array are required.' });
      return;
    }

    const existing = bridgeStore.get(syncToken);
    bridgeStore.set(syncToken, {
      campaign,
      platform,
      items,
      knownDomains: Array.isArray(knownDomains) ? knownDomains.map(normalizeDomain) : [],
      reports: existing?.reports || [],
      scans: existing?.scans || [],
      updatedAt: new Date().toISOString(),
    });
    saveBridgeStore();

    res.json({ ok: true, queuedCount: items.length });
  });

  // 3. Chrome Extension -> Pull Active Queue
  app.get('/api/extension/queue', (req, res) => {
    const token = req.headers['x-sync-token'] || req.query.token;
    if (!isValidToken(token)) {
      res.status(401).json({ error: 'Missing or invalid syncToken.' });
      return;
    }
    const workspace = bridgeStore.get(token);
    if (!workspace) {
      res.json({ campaign: null, platform: null, items: [], knownDomains: [] });
      return;
    }
    res.json({
      campaign: workspace.campaign,
      platform: workspace.platform,
      items: workspace.items,
      knownDomains: workspace.knownDomains,
      updatedAt: workspace.updatedAt,
    });
  });

  // 4. Chrome Extension -> Report Item Submission Result
  app.post('/api/extension/report', (req, res) => {
    const token = req.headers['x-sync-token'];
    if (!isValidToken(token)) {
      res.status(401).json({ error: 'Missing or invalid syncToken.' });
      return;
    }
    const { campaignId, platformId, itemId, domain, status, message, browserProfile } = req.body || {};
    if (!campaignId || !itemId || !status) {
      res.status(400).json({ error: 'campaignId, itemId, and status are required.' });
      return;
    }

    const workspace = bridgeStore.get(token);
    if (!workspace) {
      res.status(404).json({ error: 'No active workspace queue for this token.' });
      return;
    }

    const allowedStatuses = new Set(['already_listed', 'added', 'updated', 'skipped', 'failed']);
    if (!allowedStatuses.has(status)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    workspace.items = workspace.items.map((it) =>
      it.id === itemId ? { ...it, status, message: String(message || '').slice(0, 400) } : it
    );

    if ((status === 'added' || status === 'updated') && domain) {
      const norm = normalizeDomain(domain);
      if (norm && !workspace.knownDomains.includes(norm)) {
        workspace.knownDomains.push(norm);
      }
    }

    workspace.reports.push({
      id: crypto.randomUUID(),
      campaignId: String(campaignId),
      platformId: String(platformId || ''),
      itemId: String(itemId),
      domain: normalizeDomain(String(domain || '')),
      status,
      message: String(message || '').slice(0, 400),
      browserProfile: String(browserProfile || 'Chrome Extension').slice(0, 100),
      reportedAt: new Date().toISOString(),
    });
    workspace.updatedAt = new Date().toISOString();
    saveBridgeStore();

    res.json({ ok: true });
  });

  // 5. Chrome Extension -> Report Scanned Existing Domains from Platform Tab
  app.post('/api/extension/scan', (req, res) => {
    const token = req.headers['x-sync-token'];
    if (!isValidToken(token)) {
      res.status(401).json({ error: 'Missing or invalid syncToken.' });
      return;
    }
    const { platformId, domains, browserProfile } = req.body || {};
    if (!platformId || !Array.isArray(domains)) {
      res.status(400).json({ error: 'platformId and domains array are required.' });
      return;
    }

    const cleanDomains = Array.from(
      new Set(domains.map((d) => normalizeDomain(String(d))).filter(Boolean))
    ).slice(0, 500);

    const workspace = bridgeStore.get(token) || {
      campaign: null,
      platform: null,
      items: [],
      knownDomains: [],
      reports: [],
      scans: [],
      updatedAt: new Date().toISOString(),
    };

    workspace.knownDomains = Array.from(new Set([...workspace.knownDomains, ...cleanDomains]));
    workspace.scans.push({
      id: crypto.randomUUID(),
      platformId: String(platformId),
      domains: cleanDomains,
      browserProfile: String(browserProfile || 'Browser Tab').slice(0, 100),
      scannedAt: new Date().toISOString(),
    });
    workspace.updatedAt = new Date().toISOString();
    bridgeStore.set(token, workspace);
    saveBridgeStore();

    res.json({ ok: true, count: cleanDomains.length });
  });

  // 6. Web App -> Pull & Flush Extension Reports and Scans into Firestore
  app.get('/api/extension/status', (req, res) => {
    const token = req.headers['x-sync-token'] || req.query.token;
    if (!isValidToken(token)) {
      res.status(401).json({ error: 'Missing or invalid syncToken.' });
      return;
    }
    const workspace = bridgeStore.get(token);
    if (!workspace) {
      res.json({ reports: [], scans: [], activeCampaignId: null });
      return;
    }

    const reports = [...workspace.reports];
    const scans = [...workspace.scans];
    if (req.query.ack === '1' && (reports.length > 0 || scans.length > 0)) {
      workspace.reports = [];
      workspace.scans = [];
      saveBridgeStore();
    }

    res.json({
      reports,
      scans,
      activeCampaignId: (workspace.campaign?.id as string) || null,
      updatedAt: workspace.updatedAt,
    });
  });

  // 7. Growwer Real API Sync & Upload Proxy (Official tool.growwer.com/api/v1)
  app.post('/api/platforms/growwer/sync', async (req, res) => {
    try {
      const { apiKey, sites, duplicatePolicy, priceMarkupPercent, priceFlatMarkup } = req.body || {};
      if (typeof apiKey !== 'string' || apiKey.trim().length < 8) {
        res.status(400).json({ error: 'Growwer API Key (gw_sk_...) is required.' });
        return;
      }
      if (!Array.isArray(sites) || sites.length === 0) {
        res.status(400).json({ error: 'At least one site is required.' });
        return;
      }

      const cleanKey = apiKey.trim();
      const headers = {
        Authorization: `Bearer ${cleanKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      };
      const baseApi = 'https://tool.growwer.com/api/v1';

      // Step 1: Fetch existing seller medias and official vocabulary (countries, languages, topics)
      const [existingResp, vocabResp] = await Promise.all([
        fetch(`${baseApi}/seller/medias`, { method: 'GET', headers }),
        fetch(`${baseApi}/vocabulary`, { method: 'GET', headers }),
      ]);

      const existingText = await existingResp.text();
      let existingJson: unknown = null;
      try {
        existingJson = JSON.parse(existingText);
      } catch {
        existingJson = existingText;
      }

      if (!existingResp.ok) {
        res.status(existingResp.status).json({
          error: `Growwer API returned HTTP ${existingResp.status}`,
          details: typeof existingJson === 'object' ? existingJson : String(existingText).slice(0, 300),
        });
        return;
      }

      let vocab: {
        countries?: Array<{ code: string; name: string }>;
        languages?: Array<{ code: string; name: string }>;
        topics?: Array<{ id: number; name: string }>;
      } = {};
      if (vocabResp.ok) {
        try {
          vocab = (await vocabResp.json()) as typeof vocab;
        } catch {
          vocab = {};
        }
      }

      const existingItems = Array.isArray((existingJson as { items?: unknown[] })?.items)
        ? ((existingJson as { items: Array<{ id?: string; rootUrl?: string; url?: string; domain?: string }> }).items)
        : [];
      const mediaIdByDomain = new Map<string, string>();
      for (const m of existingItems) {
        const d = normalizeDomain(String(m.rootUrl || m.url || m.domain || ''));
        if (d && m.id) mediaIdByDomain.set(d, String(m.id));
      }
      const existingDomains = Array.from(
        new Set([...extractDomainsFromUnknown(existingJson), ...mediaIdByDomain.keys()])
      );

      function mapCountryCode(input: unknown): string {
        const raw = String(input || '').trim();
        const lower = raw.toLowerCase();
        if (!lower || lower === 'global' || lower === 'worldwide' || lower === 'international') return 'US';
        if (lower === 'uk' || lower === 'united kingdom' || lower === 'great britain') return 'GB';
        if (lower === 'usa' || lower === 'united states') return 'US';
        const list = vocab.countries || [];
        const match = list.find(
          (c) => c.code.toLowerCase() === lower || c.name.toLowerCase() === lower
        );
        if (match) return match.code;
        if (/^[a-z]{2}$/i.test(raw)) return raw.toUpperCase();
        return 'US';
      }

      function mapLanguageCode(input: unknown): string {
        const raw = String(input || '').trim();
        const lower = raw.toLowerCase();
        if (!lower || lower.startsWith('eng')) return 'en';
        if (lower.startsWith('span') || lower === 'español') return 'es';
        const list = vocab.languages || [];
        const match = list.find(
          (l) => l.code.toLowerCase() === lower || l.name.toLowerCase() === lower
        );
        if (match) return match.code;
        if (/^[a-z]{2}$/i.test(raw)) return lower;
        return 'en';
      }

      function mapTopicIds(nicheInput: unknown): number[] {
        const raw = String(nicheInput || '').toLowerCase();
        const topics = vocab.topics || [];
        const matched = new Set<number>();
        const tokens = raw
          .split(/[,/|&]+/)
          .map((t) => t.trim())
          .filter((t) => t.length >= 3);
        for (const t of topics) {
          const tName = t.name.toLowerCase();
          if (tokens.some((tok) => tName.includes(tok))) {
            matched.add(t.id);
          }
        }
        if (matched.size > 0) return Array.from(matched).slice(0, 10);
        // Sensible general defaults: News/Society (11), Technology/IT (20), Economy/Business (28)
        return [11, 20, 28];
      }

      const markupPct = Number(priceMarkupPercent) || 0;
      const flatAdd = Number(priceFlatMarkup) || 0;

      interface PreparedMedia {
        siteId: string;
        domain: string;
        existingId?: string;
        priceMajor: number;
        createPayload: Record<string, unknown>;
        updatePayload?: Record<string, unknown>;
      }

      const toCreate: PreparedMedia[] = [];
      const toUpdate: PreparedMedia[] = [];
      const results: Array<{ siteId: string; domain: string; status: string; message: string }> = [];

      for (const s of sites) {
        const domain = normalizeDomain(String(s.domain || s.url || ''));
        const existingId = mediaIdByDomain.get(domain);
        const isExisting = Boolean(existingId) || existingDomains.includes(domain);

        if (isExisting && duplicatePolicy === 'skip_existing') {
          results.push({
            siteId: String(s.id),
            domain,
            status: 'already_listed',
            message: 'Already listed on Growwer (skipped by duplicate rule)',
          });
          continue;
        }

        const baseGp = Number(s.guestPostPrice) || 0;
        const computedGpMajor = Math.max(1, Math.round(baseGp * (1 + markupPct / 100) + flatAdd));
        const baseLi = Number(s.linkInsertionPrice) || 0;
        const computedLiMajor =
          baseLi > 0 ? Math.max(1, Math.round(baseLi * (1 + markupPct / 100) + flatAdd)) : 0;

        const rawLinkType = String(s.linkType || 'dofollow').toLowerCase();
        const linkType = rawLinkType.includes('nofollow') ? 'nofollow' : 'dofollow';
        const typology = /news|press|daily|times|post|journal|tribune/i.test(
          `${s.niche || ''} ${domain}`
        )
          ? 'press'
          : 'blog';

        const postOffer = {
          pricingOptions: [
            {
              linkType,
              feeWhenSellerWritesPost: { amount: computedGpMajor * 100, currency: 'EUR' },
              feeWhenSellerDoesNotWritePost: { amount: computedGpMajor * 100, currency: 'EUR' },
            },
          ],
          maximumLinks: 2,
          advertisingLabellingPolicy: 'never',
        };

        const linkAdditionOffer =
          computedLiMajor > 0
            ? {
                pricingOptions: [
                  {
                    linkType,
                    fee: { amount: computedLiMajor * 100, currency: 'EUR' },
                  },
                ],
              }
            : null;

        const rawRoot = String(s.url || `https://${domain}`).trim();
        const rootUrl = /^https?:\/\//i.test(rawRoot) ? rawRoot : `https://${domain}`;

        const prepared: PreparedMedia = {
          siteId: String(s.id),
          domain,
          existingId,
          priceMajor: computedGpMajor,
          createPayload: {
            rootUrl,
            typology,
            country: mapCountryCode(s.country),
            language: mapLanguageCode(s.language),
            topics: mapTopicIds(s.niche),
            postOffer,
            ...(linkAdditionOffer ? { linkAdditionOffer } : {}),
            acceptMediaPublishingTerms: true,
            declareMediaOwnership: true,
          },
          updatePayload: existingId
            ? {
                id: existingId,
                typology,
                postOffer,
                ...(linkAdditionOffer ? { linkAdditionOffer } : { linkAdditionOffer: null }),
              }
            : undefined,
        };

        if (isExisting && duplicatePolicy === 'update_or_readd' && existingId) {
          toUpdate.push(prepared);
        } else {
          toCreate.push(prepared);
        }
      }

      async function postGrowwerBatchWithRetry(endpoint: string, payloadItems: unknown[], keyPrefix: string) {
        const idempKey = `${keyPrefix}-${crypto.randomUUID()}`;
        for (let attempt = 0; attempt < 2; attempt++) {
          const resp = await fetch(`${baseApi}${endpoint}`, {
            method: 'POST',
            headers: { ...headers, 'Idempotency-Key': idempKey },
            body: JSON.stringify({ items: payloadItems }),
          });
          if (resp.status === 429 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 2500));
            continue;
          }
          const txt = await resp.text();
          let json: unknown = null;
          try {
            json = JSON.parse(txt);
          } catch {
            json = txt;
          }
          return { ok: resp.ok, status: resp.status, text: txt, json };
        }
        return { ok: false, status: 429, text: 'Rate limited', json: { message: 'Rate limited' } };
      }

      // Step 2A: Create new medias via Growwer bulk-create (max 50 per call)
      for (let offset = 0; offset < toCreate.length; offset += 50) {
        const chunk = toCreate.slice(offset, offset + 50);
        if (offset > 0) await new Promise((r) => setTimeout(r, 1200));

        const batchRes = await postGrowwerBatchWithRetry(
          '/seller/medias/bulk-create',
          chunk.map((m) => m.createPayload),
          'sj'
        );

        if (!batchRes.ok) {
          const errSummary =
            typeof batchRes.json === 'object'
              ? JSON.stringify(batchRes.json).slice(0, 260)
              : String(batchRes.text).slice(0, 260);
          for (const item of chunk) {
            results.push({
              siteId: item.siteId,
              domain: item.domain,
              status: 'failed',
              message: `Growwer API HTTP ${batchRes.status}: ${errSummary}`,
            });
          }
        } else {
          const pushJson = batchRes.json;
          const itemResults = Array.isArray(pushJson)
            ? pushJson
            : (pushJson as { results?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> })
                ?.results ||
              (pushJson as { items?: Array<Record<string, unknown>> })?.items ||
              [];

          chunk.forEach((item, idx) => {
            const resEntry = itemResults[idx] as
              | {
                  status?: number | string;
                  error?: { code?: string; message?: string; details?: { fields?: Record<string, unknown> } } | null;
                }
              | undefined;
            const entryErr = resEntry?.error;
            const entryStatus = Number(resEntry?.status);
            if (entryErr || (Number.isFinite(entryStatus) && entryStatus >= 400)) {
              const fieldsDetail = entryErr?.details?.fields
                ? ` (${JSON.stringify(entryErr.details.fields)})`
                : '';
              const errMsg = `${entryErr?.message || JSON.stringify(entryErr) || `HTTP ${entryStatus}`}${fieldsDetail}`;
              const isConflict =
                entryStatus === 409 ||
                entryErr?.code === 'media_already_registered' ||
                /exist|duplicate|already/i.test(errMsg);
              results.push({
                siteId: item.siteId,
                domain: item.domain,
                status: isConflict && duplicatePolicy === 'skip_existing' ? 'already_listed' : 'failed',
                message: `Growwer: ${errMsg.slice(0, 260)}`,
              });
            } else {
              results.push({
                siteId: item.siteId,
                domain: item.domain,
                status: 'added',
                message: `Submitted to Growwer API (EUR ${item.priceMajor}, pending review)`,
              });
            }
          });
        }
      }

      // Step 2B: Update existing medias via Growwer bulk-update (max 50 per call)
      for (let offset = 0; offset < toUpdate.length; offset += 50) {
        const chunk = toUpdate.slice(offset, offset + 50);
        if (offset > 0) await new Promise((r) => setTimeout(r, 1200));

        const batchRes = await postGrowwerBatchWithRetry(
          '/seller/medias/bulk-update',
          chunk.map((m) => m.updatePayload),
          'sj-upd'
        );

        if (!batchRes.ok) {
          const errSummary =
            typeof batchRes.json === 'object'
              ? JSON.stringify(batchRes.json).slice(0, 240)
              : String(batchRes.text).slice(0, 240);
          for (const item of chunk) {
            results.push({
              siteId: item.siteId,
              domain: item.domain,
              status: 'failed',
              message: `Growwer update HTTP ${batchRes.status}: ${errSummary}`,
            });
          }
        } else {
          const updJson = batchRes.json;
          const itemResults = Array.isArray(updJson)
            ? updJson
            : (updJson as { results?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> })
                ?.results ||
              (updJson as { items?: Array<Record<string, unknown>> })?.items ||
              [];

          chunk.forEach((item, idx) => {
            const resEntry = itemResults[idx] as
              | { status?: number | string; error?: { message?: string } | null }
              | undefined;
            const entryErr = resEntry?.error;
            const entryStatus = Number(resEntry?.status);
            if (entryErr || (Number.isFinite(entryStatus) && entryStatus >= 400)) {
              results.push({
                siteId: item.siteId,
                domain: item.domain,
                status: 'failed',
                message: `Growwer update: ${(entryErr?.message || `HTTP ${entryStatus}`).slice(0, 220)}`,
              });
            } else {
              results.push({
                siteId: item.siteId,
                domain: item.domain,
                status: 'updated',
                message: `Updated on Growwer API to EUR ${item.priceMajor}`,
              });
            }
          });
        }
      }

      res.json({ ok: true, existingDomains, results });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Growwer API request failed';
      res.status(502).json({ error: msg });
    }
  });

  // 8. Linkio Read-Only MCP Sync (Check already-listed sites before Extension run)
  app.post('/api/platforms/linkio/sync', async (req, res) => {
    try {
      const { apiKey } = req.body || {};
      if (typeof apiKey !== 'string' || apiKey.trim().length < 8) {
        res.status(400).json({ error: 'Linkio Publisher API key (pub_...) is required.' });
        return;
      }

      const cleanKey = apiKey.trim();
      const mcpHeaders = {
        Authorization: `Bearer ${cleanKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      };

      // Discover available MCP tools on https://mcp.linkio.com/mcp
      const listResp = await fetch('https://mcp.linkio.com/mcp', {
        method: 'POST',
        headers: mcpHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }),
      });

      const listText = await listResp.text();
      if (!listResp.ok) {
        res.status(listResp.status).json({
          error: `Linkio MCP returned HTTP ${listResp.status}`,
          details: listText.slice(0, 300),
        });
        return;
      }

      let toolsData: unknown = null;
      try {
        toolsData = JSON.parse(listText);
      } catch {
        toolsData = listText;
      }

      const toolsList =
        (toolsData as { result?: { tools?: Array<{ name: string }> } })?.result?.tools || [];
      const siteTool =
        toolsList.find((t) => /site|offering|media|domain/i.test(t.name))?.name || 'list_sites';

      const callResp = await fetch('https://mcp.linkio.com/mcp', {
        method: 'POST',
        headers: mcpHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: siteTool, arguments: {} },
        }),
      });

      const callText = await callResp.text();
      let callJson: unknown = callText;
      try {
        callJson = JSON.parse(callText);
      } catch {
        // Keep raw text for domain extraction
      }

      const existingDomains = extractDomainsFromUnknown(callJson);
      res.json({
        ok: true,
        toolUsed: siteTool,
        availableTools: toolsList.map((t) => t.name),
        existingDomains,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Linkio MCP connection failed';
      res.status(502).json({ error: msg });
    }
  });

  // 9. Gemini AI: Parse messy raw site lists / sheets / WhatsApp text into structured inventory
  app.post('/api/ai/parse-sites', async (req, res) => {
    try {
      const { rawText } = req.body || {};
      if (typeof rawText !== 'string' || rawText.trim().length < 4) {
        res.status(400).json({ error: 'Paste website URLs and prices to parse.' });
        return;
      }

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You extract publisher website inventory records from messy spreadsheets, text, or lists. Normalize domain names (no https:// or www.), infer sensible defaults if DA/DR/traffic/niche are absent (0 for unknown numbers, "General" for unknown niche, "English" for unknown language, "USD" for unknown currency, "Dofollow" for linkType). Never invent fake domains that were not in the input.',
        input: `Extract all publisher websites and prices from this text:\n\n${rawText.slice(0, 16000)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              sites: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    domain: { type: 'string' },
                    url: { type: 'string' },
                    niche: { type: 'string' },
                    language: { type: 'string' },
                    country: { type: 'string' },
                    guestPostPrice: { type: 'number' },
                    linkInsertionPrice: { type: 'number' },
                    currency: { type: 'string' },
                    da: { type: 'number' },
                    dr: { type: 'number' },
                    traffic: { type: 'number' },
                    turnaroundDays: { type: 'number' },
                    linkType: { type: 'string' },
                    editorialNotes: { type: 'string' },
                  },
                  required: [
                    'domain',
                    'url',
                    'niche',
                    'language',
                    'country',
                    'guestPostPrice',
                    'linkInsertionPrice',
                    'currency',
                    'da',
                    'dr',
                    'traffic',
                    'turnaroundDays',
                    'linkType',
                    'editorialNotes',
                  ],
                },
              },
            },
            required: ['sites'],
          },
        },
      });

      const text = interaction.output_text?.trim() || '{"sites":[]}';
      res.json(JSON.parse(text));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI parsing failed';
      res.status(500).json({ error: msg });
    }
  });

  // 10. Gemini AI: Optimize Pricing Tiers & Editorial Guidelines for a Publisher Site
  app.post('/api/ai/optimize-site', async (req, res) => {
    try {
      const { domain, niche, da, dr, traffic, currentGpPrice, currentLiPrice } = req.body || {};
      if (!domain) {
        res.status(400).json({ error: 'domain is required.' });
        return;
      }

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You are an SEO publisher monetization advisor. Given website metrics, recommend realistic Guest Post and Link Insertion pricing in USD, marketplace commission-adjusted markup percentage, best-matching marketplace categories, and crisp 2-sentence publisher editorial guidelines.',
        input: JSON.stringify({ domain, niche, da, dr, traffic, currentGpPrice, currentLiPrice }),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              recommendedGpPrice: { type: 'number' },
              recommendedLiPrice: { type: 'number' },
              suggestedMarketplaceMarkupPercent: { type: 'number' },
              suggestedCategories: { type: 'array', items: { type: 'string' } },
              editorialGuidelines: { type: 'string' },
              rationale: { type: 'string' },
            },
            required: [
              'recommendedGpPrice',
              'recommendedLiPrice',
              'suggestedMarketplaceMarkupPercent',
              'suggestedCategories',
              'editorialGuidelines',
              'rationale',
            ],
          },
        },
      });

      const text = interaction.output_text?.trim() || '{}';
      res.json(JSON.parse(text));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI optimization failed';
      res.status(500).json({ error: msg });
    }
  });

  // 11. Gemini AI: Map HTML Form Snippet to Chrome Extension Selectors for Any New Platform
  app.post('/api/ai/map-selectors', async (req, res) => {
    try {
      const { platformName, htmlSnippet } = req.body || {};
      if (typeof htmlSnippet !== 'string' || htmlSnippet.trim().length < 10) {
        res.status(400).json({ error: 'Paste the HTML or field labels of the platform Add Site form.' });
        return;
      }

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You generate precise CSS selectors for a Chrome Extension auto-filler from an HTML form snippet or field description. Return valid CSS selectors (prefer id, name, data-testid, or type attributes) and empty string "" for fields not present in the snippet.',
        input: `Platform: ${platformName || 'Custom Marketplace'}\n\nForm HTML / Description:\n${htmlSnippet.slice(0, 14000)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              urlInput: { type: 'string' },
              gpPriceInput: { type: 'string' },
              liPriceInput: { type: 'string' },
              nicheInput: { type: 'string' },
              languageInput: { type: 'string' },
              notesInput: { type: 'string' },
              submitButton: { type: 'string' },
              existingDomainRow: { type: 'string' },
            },
            required: [
              'urlInput',
              'gpPriceInput',
              'liPriceInput',
              'nicheInput',
              'languageInput',
              'notesInput',
              'submitButton',
              'existingDomainRow',
            ],
          },
        },
      });

      const text = interaction.output_text?.trim() || '{}';
      res.json(JSON.parse(text));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI selector mapping failed';
      res.status(500).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SemitynJournal server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
