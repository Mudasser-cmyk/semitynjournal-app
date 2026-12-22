import JSZip from 'jszip';

export interface ExtensionBuildOptions {
  appUrl: string;
  syncToken: string;
  workspaceName: string;
}

export async function buildChromeExtensionZip(options: ExtensionBuildOptions): Promise<Buffer> {
  const zip = new JSZip();
  const safeAppUrl = options.appUrl.replace(/\/+$/, '');
  const safeToken = options.syncToken;

  const manifest = {
    manifest_version: 3,
    name: 'SemitynJournal — Multi-Platform Publisher Auto-Uploader',
    version: '3.3.0',
    description:
      'Background-resilient MV3 auto-uploader (v3.3.0) with unthrottled background timers, exact Linkio catalog-offering flow & Prensalink multi-page flow, account-only duplicate skip, and live Sample Post fetcher.',
    permissions: ['activeTab', 'scripting', 'storage', 'tabs', 'alarms'],
    host_permissions: ['https://*/*', 'http://*/*'],
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_popup: 'popup.html',
      default_title: 'SemitynJournal Auto-Uploader',
    },
    content_scripts: [
      {
        matches: ['https://*/*', 'http://*/*'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
  };

  const defaultConfig = {
    appUrl: safeAppUrl,
    syncToken: safeToken,
    workspaceName: options.workspaceName || 'Main Workspace',
    browserProfile: 'Chrome Profile 1',
  };

  const popupHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>SemitynJournal Auto-Uploader</title>
  <link rel="stylesheet" href="popup.css" />
</head>
<body>
  <div class="shell">
    <header class="header">
      <div>
        <div class="brand">SemitynJournal <span style="font-size:10px;font-weight:600;color:#1d4ed8;vertical-align:middle;">v3.3.0</span></div>
        <div class="sub" id="profileTag">Extension Bridge</div>
      </div>
      <span class="conn-badge" id="connStatus">Ready</span>
    </header>

    <div class="tabs">
      <button type="button" class="tab active" data-tab="runner">Campaign Runner</button>
      <button type="button" class="tab" data-tab="setup">Sync &amp; Browser</button>
      <button type="button" class="tab" data-tab="offline">JSON Bundle</button>
    </div>

    <section id="tab-runner" class="panel active">
      <div class="row-between">
        <button type="button" id="syncBtn" class="btn btn-primary">Sync Platforms &amp; Queue</button>
        <button type="button" id="scanBtn" class="btn btn-secondary">Scan Existing Sites</button>
      </div>

      <label class="platform-picker-label">Platform (Platforms &amp; Rules / Queues)
        <select id="platformSelect" class="platform-select">
          <option value="">Sync to load platforms...</option>
        </select>
      </label>

      <div id="campaignMeta" class="meta-box">
        <div class="meta-line"><strong>Campaign:</strong> <span id="campName">Not synced yet</span></div>
        <div class="meta-line"><strong>Platform:</strong> <span id="campPlatform">—</span></div>
        <div class="meta-line"><strong>Duplicate Rule:</strong> <span id="campPolicy">—</span></div>
        <div class="meta-line"><strong>Steps Configured:</strong> <span id="campSteps">Smart Auto-Detect</span></div>
        <div class="meta-line"><strong>Queue:</strong> <span id="campCounts">0 pending / 0 total</span></div>
      </div>

      <div class="controls-grid">
        <div class="toggle-stack">
          <label class="toggle-row">
            <input type="checkbox" id="autoSaveCheck" checked />
            <span>Auto-click Save / Submit button</span>
          </label>
          <label class="toggle-row">
            <input type="checkbox" id="allowReaddCheck" />
            <span>Add / update even if site already exists</span>
          </label>
          <label class="toggle-row ai-toggle-row">
            <input type="checkbox" id="aiHumanModeCheck" checked />
            <span>AI Human Mode (understand any page)</span>
          </label>
          <label class="toggle-row">
            <input type="checkbox" id="skipErrorsCheck" checked />
            <span>Skip errors &amp; keep going</span>
          </label>
        </div>
        <div class="right-controls">
          <label class="delay-row">
            <span>Delay (sec):</span>
            <input type="number" id="delayInput" min="1" max="60" value="4" />
          </label>
          <label class="start-step-row">
            <span>Start:</span>
            <select id="startStepSelect" class="start-step-select">
              <option value="auto">Auto (S1/S2)</option>
              <option value="step_1">Always Step 1</option>
              <option value="step_2">Step 2</option>
              <option value="step_3">Step 3</option>
              <option value="step_4">Step 4</option>
              <option value="step_5">Step 5</option>
            </select>
          </label>
        </div>
      </div>

      <div class="action-bar">
        <button type="button" id="fillOneBtn" class="btn btn-secondary">Fill Next 1</button>
        <button type="button" id="startLoopBtn" class="btn btn-accent">Start Auto</button>
        <button type="button" id="markDoneBtn" class="btn btn-secondary" title="Mark top pending site as Added after manual review">Mark Added</button>
        <button type="button" id="stopLoopBtn" class="btn btn-danger" disabled>Stop</button>
      </div>

      <div class="recorder-box" id="recorderBox">
        <div class="recorder-head">
          <span class="recorder-title">1-Site Step Recorder</span>
          <span class="recorder-status" id="recorderStatus">Idle</span>
        </div>
        <label class="rec-platform-label">Recording For Platform
          <select id="recorderPlatformSelect" class="platform-select rec-platform-select">
            <option value="">Sync to load platforms...</option>
          </select>
        </label>
        <div class="recorder-actions">
          <button type="button" id="recordStartBtn" class="btn btn-record">Record Steps (Add 1 Site)</button>
          <button type="button" id="recordStopBtn" class="btn btn-save-rec" disabled>Stop &amp; Save Steps</button>
        </div>
      </div>

      <div class="queue-header">Next Up in Queue</div>
      <div id="queueList" class="queue-list">
        <div class="empty-msg">Click "Sync Platforms &amp; Queue" to load platforms and sites from SemitynJournal.</div>
      </div>

      <div id="logBox" class="log-box">Ready. Select a platform from Platforms &amp; Rules and open its Add Site form.</div>
    </section>

    <section id="tab-setup" class="panel">
      <label class="field-label">SemitynJournal App URL
        <input type="url" id="appUrlInput" placeholder="https://..." />
      </label>
      <label class="field-label">Workspace Sync Token
        <input type="text" id="syncTokenInput" placeholder="sj_..." />
      </label>
      <label class="field-label">This Browser / Profile Name
        <input type="text" id="browserProfileInput" placeholder="e.g. Chrome Main, Brave Adsy, AdsPower #2" />
      </label>
      <div class="row-between">
        <button type="button" id="saveConfigBtn" class="btn btn-primary">Save Settings</button>
        <button type="button" id="highlightBtn" class="btn btn-secondary">Test Fields</button>
        <button type="button" id="aiInspectBtn" class="btn btn-accent">AI Read Page</button>
      </div>
      <div class="row-between">
        <button type="button" id="clearCacheBtn" class="btn btn-secondary">Clear Local Extension Queue</button>
      </div>
      <p class="hint">
        Install this exact ZIP in any Chromium browser (Chrome, Edge, Brave, Opera, AdsPower, Dolphin Anty). Auto-Runner continues running in the background even if the popup closes or the form redirects.
      </p>
    </section>

    <section id="tab-offline" class="panel">
      <label class="field-label">Paste Campaign JSON Bundle (Offline Mode)
        <textarea id="bundleInput" rows="7" placeholder='{"platform":{...},"items":[...]}'></textarea>
      </label>
      <button type="button" id="loadBundleBtn" class="btn btn-primary">Load Offline Bundle</button>
      <p class="hint">
        If your workspace sleeps or you prefer offline mode, export a Campaign Bundle from SemitynJournal and paste it here.
      </p>
    </section>
  </div>
  <script src="popup.js"></script>
</body>
</html>
`;

  const popupCss = `* { box-sizing: border-box; }
body {
  margin: 0;
  width: 396px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: #f8fafc;
  color: #0f172a;
  font-size: 13px;
}
.shell { padding: 14px; }
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 10px;
  border-bottom: 1px solid #e2e8f0;
}
.brand { font-weight: 700; font-size: 15px; color: #0f172a; letter-spacing: -0.02em; }
.sub { font-size: 11px; color: #64748b; }
.conn-badge {
  font-size: 11px;
  font-weight: 600;
  color: #1d4ed8;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  padding: 2px 8px;
  border-radius: 6px;
}
.tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  background: #e2e8f0;
  padding: 3px;
  border-radius: 8px;
  margin: 10px 0;
}
.tab {
  border: none;
  background: transparent;
  padding: 6px 4px;
  font-size: 11px;
  font-weight: 600;
  color: #475569;
  border-radius: 6px;
  cursor: pointer;
}
.tab.active { background: #ffffff; color: #0f172a; }
.panel { display: none; }
.panel.active { display: block; }
.row-between { display: flex; gap: 8px; margin-bottom: 10px; }
.platform-picker-label {
  display: block;
  font-size: 11px;
  font-weight: 700;
  color: #475569;
  margin-bottom: 8px;
}
.platform-select {
  width: 100%;
  margin-top: 4px;
  padding: 6px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
  background: #ffffff;
  color: #0f172a;
  font-size: 12px;
  font-weight: 600;
}
.btn {
  flex: 1;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
  font-size: 12px;
  font-weight: 600;
  padding: 7px 10px;
  border-radius: 7px;
  cursor: pointer;
}
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary { background: #0f172a; color: #ffffff; border-color: #0f172a; }
.btn-accent { background: #1d4ed8; color: #ffffff; border-color: #1d4ed8; }
.btn-danger { background: #dc2626; color: #ffffff; border-color: #dc2626; flex: 0.6; }
.meta-box {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 9px 10px;
  margin-bottom: 10px;
}
.meta-line { font-size: 12px; line-height: 1.5; color: #334155; }
.controls-grid {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 12px;
}
.toggle-stack { display: flex; flex-direction: column; gap: 4px; }
.toggle-row { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.ai-toggle-row { color: #1d4ed8; font-weight: 600; }
.right-controls { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
.delay-row, .start-step-row { display: flex; align-items: center; gap: 5px; font-size: 11px; }
.delay-row input {
  width: 48px;
  padding: 3px 5px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 11px;
}
.start-step-select {
  padding: 3px 5px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 11px;
  background: #ffffff;
  color: #0f172a;
}
.action-bar { display: flex; gap: 6px; margin-bottom: 8px; }
.recorder-box {
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 8px 9px;
  margin-bottom: 10px;
}
.recorder-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.recorder-title { font-size: 11px; font-weight: 700; color: #0f172a; }
.recorder-status { font-size: 11px; font-weight: 600; color: #64748b; }
.recorder-status.recording { color: #dc2626; }
.rec-platform-label {
  display: block;
  font-size: 10px;
  font-weight: 700;
  color: #475569;
  margin-bottom: 7px;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.rec-platform-select {
  margin-top: 3px;
  padding: 5px 7px;
  font-size: 11px;
  text-transform: none;
  letter-spacing: normal;
}
.recorder-actions { display: flex; gap: 6px; }
.btn-record { background: #fff1f2; color: #be123c; border-color: #fecdd3; }
.btn-save-rec { background: #15803d; color: #ffffff; border-color: #15803d; }
.queue-header { font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 4px; }
.queue-list {
  max-height: 140px;
  overflow-y: auto;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  margin-bottom: 10px;
}
.queue-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 9px;
  border-bottom: 1px solid #f1f5f9;
  font-size: 12px;
}
.queue-item:last-child { border-bottom: none; }
.q-domain { font-family: ui-monospace, monospace; font-weight: 600; color: #0f172a; }
.q-price { font-family: ui-monospace, monospace; font-size: 11px; color: #475569; }
.q-status { font-size: 11px; font-weight: 600; }
.st-pending { color: #1d4ed8; }
.st-added, .st-updated { color: #16a34a; }
.st-skipped, .st-already_listed { color: #d97706; }
.st-failed { color: #dc2626; }
.empty-msg { padding: 14px; text-align: center; color: #64748b; font-size: 12px; }
.log-box {
  background: #0f172a;
  color: #e2e8f0;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  padding: 8px;
  border-radius: 7px;
  min-height: 44px;
  max-height: 76px;
  overflow-y: auto;
}
.field-label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 10px; color: #334155; }
.field-label input, .field-label textarea {
  width: 100%;
  margin-top: 4px;
  padding: 7px 9px;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
  font-size: 12px;
  font-family: inherit;
}
.hint { font-size: 11px; color: #64748b; line-height: 1.45; margin-top: 8px; }
`;

  const backgroundJs = `const DEFAULT_CONFIG = ${JSON.stringify(defaultConfig, null, 2)};

let stopRequested = false;
let isLoopRunning = false;
let currentRunId = 0;
let lastLoopActivityTs = 0;
const KEEP_ALIVE_ALARM = 'sj_autorun_keepalive';
const SITE_MSG_TIMEOUT_MS = 75000;
const STALE_LOCK_MS = 95000;
const wizardCheckpoints = new Map();

function touchLoopActivity() {
  lastLoopActivityTs = Date.now();
}

function setTabDiscardableSafe(tabId, allowDiscard) {
  if (!tabId) return;
  try {
    chrome.tabs.update(tabId, { autoDiscardable: Boolean(allowDiscard) }).catch(() => {});
  } catch {}
}

function ensureKeepAliveAlarm() {
  try {
    chrome.alarms.create(KEEP_ALIVE_ALARM, { periodInMinutes: 0.5 });
  } catch {}
}

function clearKeepAliveAlarm() {
  try {
    chrome.alarms.clear(KEEP_ALIVE_ALARM).catch(() => {});
  } catch {}
}

function normalizeDomain(url) {
  return String(url || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\\/\\//, '')
    .replace(/^www\\./, '')
    .split('/')[0]
    .split('?')[0];
}

const DUPLICATE_SITE_REGEX = /\\b(?:already\\s+(?:exists?|added|listed|registered|submitted|published|claimed|present|verified|on\\s+(?:our|your|this)\\s+(?:platform|site|catalog|catalogue|list|account)|in\\s+(?:your|our|the)\\s+(?:account|catalog|catalogue|database|system|inventory|list|portfolio|websites?|sites?|marketplace))|has\\s+already\\s+been\\s+(?:added|taken|registered|submitted|listed|claimed|created|published)|(?:domain|website|site|url|listing)\\s+(?:already\\s+exists?|is\\s+already\\s+(?:added|listed|registered|in\\s+use|submitted|claimed|present|active|pending|in\\s+(?:your|our)\\s+(?:account|system|catalog|database))|already\\s+in\\s+(?:use|your\\s+account|our\\s+(?:system|catalog|database))|has\\s+already\\s+been\\s+(?:added|taken|registered|submitted|listed))|duplicate\\s+(?:domain|website|site|url|listing|entry)|you(?:'ve|\\s+have)?\\s+already\\s+(?:have|added|own|submitted|listed|registered)\\s+(?:this|the)\\s+(?:website|domain|site|url|listing)|you\\s+already\\s+(?:have|added|own)\\s+this|existing\\s+(?:website|domain|listing|site)\\s+(?:found|detected|in\\s+your\\s+account)|ya\\s+existe|ya\\s+est[aá]\\s+(?:registrada?|agregada?|a[nñ]adida?|listada?)|bereits\\s+(?:vorhanden|eingetragen|hinzugef[uü]gt|registriert)|existe\\s+d[eé]j[aà]|d[eé]j[aà]\\s+(?:ajout[eé]|enregistr[eé]|list[eé]))(?=$|[\\s.,;:!?()\\[\\]"'/-])/i;

const DUPLICATE_FALSE_POSITIVE_REGEX = /\\b(?:already\\s+have\\s+an\\s+account|already\\s+(?:logged|signed)\\s+in|already\\s+a\\s+member|if\\s+(?:your|a|the)\\s+(?:website|site|domain)\\s+already|websites?\\s+that\\s+are\\s+already|domains?\\s+that\\s+are\\s+already|what\\s+if\\s+.*already|creating\\s+your\\s+(?:unique|own)\\s+offer|unique\\s+offering\\s+for\\s+it|you(?:'ll|\\s+will)\\s+be\\s+creating\\s+your\\s+(?:unique|own)\\s+offer|you\\s+can\\s+(?:still\\s+)?(?:create|add)\\s+your\\s+(?:own|unique)\\s+offer)\\b/i;

function isDuplicateSiteMessage(msg) {
  const t = String(msg || '').replace(/\\s+/g, ' ').trim();
  if (!t || DUPLICATE_FALSE_POSITIVE_REGEX.test(t)) return false;
  return DUPLICATE_SITE_REGEX.test(t);
}

function getPlatformKey(payload) {
  if (!payload) return 'default';
  return String(payload.platform?.id || payload.campaign?.platformId || payload.platform?.slug || 'default');
}

async function getConfig() {
  const stored = await chrome.storage.local.get(['sjConfig']);
  const base = { ...DEFAULT_CONFIG, ...(stored.sjConfig || {}) };
  if (
    DEFAULT_CONFIG.syncToken &&
    !DEFAULT_CONFIG.syncToken.startsWith('sj_demo_token') &&
    (!base.syncToken || base.syncToken.startsWith('sj_demo_token'))
  ) {
    base.syncToken = DEFAULT_CONFIG.syncToken;
    base.appUrl = DEFAULT_CONFIG.appUrl;
  }
  return base;
}

async function setAutoRunState(patch) {
  const stored = await chrome.storage.local.get(['sjAutoRun']);
  const next = {
    active: false,
    platformId: '',
    tabId: 0,
    delaySeconds: 4,
    autoSave: true,
    allowExisting: undefined,
    startStepMode: 'auto',
    aiHumanMode: true,
    skipErrors: true,
    statusText: 'Ready.',
    currentDomain: '',
    ...(stored.sjAutoRun || {}),
    ...patch,
    lastUpdatedAt: Date.now()
  };
  await chrome.storage.local.set({ sjAutoRun: next });
  return next;
}

function pruneItemsByInventory(items, activeIds, activeDomains) {
  const list = Array.isArray(items) ? items : [];
  const hasFilter = Array.isArray(activeIds) || Array.isArray(activeDomains);
  if (!hasFilter) return list;
  const idSet = Array.isArray(activeIds) ? new Set(activeIds.map(x => String(x))) : null;
  const domSet = Array.isArray(activeDomains) ? new Set(activeDomains.map(normalizeDomain).filter(Boolean)) : null;
  return list.filter(it => {
    const sid = String(it?.siteId || '');
    const dom = normalizeDomain(it?.domain || '');
    if (idSet && sid && idSet.has(sid)) return true;
    if (domSet && dom && domSet.has(dom)) return true;
    return false;
  });
}

async function saveConfiguredPlatforms(payload) {
  if (!payload || !Array.isArray(payload.platforms)) return false;
  const stored = await chrome.storage.local.get(['sjConfig', 'sjQueuesByPlatform', 'sjActivePlatformId', 'sjPlatform', 'sjItems', 'sjCampaign']);
  const prevToken = (stored.sjConfig?.syncToken || '').trim();
  const incomingToken = payload.syncToken ? String(payload.syncToken).trim() : '';
  const accountSwitched = Boolean(
    prevToken &&
    !prevToken.startsWith('sj_demo_token') &&
    incomingToken &&
    !incomingToken.startsWith('sj_demo_token') &&
    prevToken !== incomingToken
  );

  const nextConfig = {
    ...DEFAULT_CONFIG,
    ...(stored.sjConfig || {}),
    ...(payload.appUrl ? { appUrl: String(payload.appUrl).replace(/\\/+$/, '') } : {}),
    ...(incomingToken ? { syncToken: incomingToken } : {})
  };
  const incomingList = payload.platforms.filter(p => p && (p.id || p.slug));
  let queues = accountSwitched ? {} : { ...(stored.sjQueuesByPlatform || {}) };

  const hasInvFilter = Array.isArray(payload.activeSiteIds) || Array.isArray(payload.activeDomains);
  for (const [k, slice] of Object.entries(queues)) {
    if (hasInvFilter && slice) {
      queues[k] = {
        ...slice,
        items: pruneItemsByInventory(slice.items, payload.activeSiteIds, payload.activeDomains)
      };
    }
  }

  for (const p of incomingList) {
    const pid = String(p.id || p.slug);
    if (queues[pid]) {
      queues[pid] = {
        ...queues[pid],
        platform: { ...(queues[pid].platform || {}), ...p }
      };
    }
  }

  let nextActiveId = accountSwitched ? '' : (stored.sjActivePlatformId || '');
  if (!nextActiveId && incomingList.length > 0) {
    nextActiveId = String(incomingList[0].id || incomingList[0].slug);
  }
  const activeFromList = incomingList.find(p => String(p.id || p.slug) === nextActiveId);
  const nextPlatform = activeFromList || (nextActiveId && queues[nextActiveId]?.platform) || (accountSwitched ? null : stored.sjPlatform) || null;
  const activeSlice = nextActiveId ? queues[nextActiveId] : null;
  const nextItems = accountSwitched
    ? []
    : (activeSlice
        ? activeSlice.items
        : pruneItemsByInventory(stored.sjItems, payload.activeSiteIds, payload.activeDomains));

  const storageUpdate = {
    sjConfig: nextConfig,
    sjPlatforms: incomingList,
    sjQueuesByPlatform: queues,
    sjItems: nextItems,
    sjActivePlatformId: nextActiveId,
    sjPlatform: nextPlatform
  };
  if (hasInvFilter) {
    storageUpdate.sjActiveSiteIds = Array.isArray(payload.activeSiteIds) ? payload.activeSiteIds : [];
    storageUpdate.sjActiveDomains = Array.isArray(payload.activeDomains) ? payload.activeDomains : [];
  }
  if (accountSwitched) {
    storageUpdate.sjCampaign = null;
    storageUpdate.sjKnown = [];
    storageUpdate.sjReaddOverrides = {};
    storageUpdate.sjRecorder = { active: false, steps: [] };
  }

  await chrome.storage.local.set(storageUpdate);
  return true;
}

async function saveIncomingPayload(payload) {
  if (!payload) return false;
  if (Array.isArray(payload.platforms)) {
    await saveConfiguredPlatforms(payload);
  }

  const stored = await chrome.storage.local.get(['sjConfig', 'sjQueuesByPlatform', 'sjActivePlatformId', 'sjActiveSiteIds', 'sjActiveDomains']);
  const prevToken = (stored.sjConfig?.syncToken || '').trim();
  const incomingToken = payload.syncToken ? String(payload.syncToken).trim() : '';
  const accountSwitched = Boolean(
    prevToken &&
    !prevToken.startsWith('sj_demo_token') &&
    incomingToken &&
    !incomingToken.startsWith('sj_demo_token') &&
    prevToken !== incomingToken
  );

  const activeIds = Array.isArray(payload.activeSiteIds) ? payload.activeSiteIds : stored.sjActiveSiteIds;
  const activeDomains = Array.isArray(payload.activeDomains) ? payload.activeDomains : stored.sjActiveDomains;

  if (!payload.campaign || !Array.isArray(payload.items)) {
    if (payload.replaceQueues) {
      const resetQueues = {};
      if (payload.queuesByPlatform && typeof payload.queuesByPlatform === 'object') {
        for (const [k, slice] of Object.entries(payload.queuesByPlatform)) {
          if (slice && slice.campaign && Array.isArray(slice.items)) {
            resetQueues[k] = {
              campaign: slice.campaign,
              platform: slice.platform || null,
              items: pruneItemsByInventory(slice.items, activeIds, activeDomains),
              knownDomains: Array.isArray(slice.knownDomains) ? slice.knownDomains.map(normalizeDomain) : [],
              pushedAt: Number(slice.pushedAt || Date.now())
            };
          }
        }
      }
      await chrome.storage.local.set({
        sjQueuesByPlatform: resetQueues,
        sjCampaign: null,
        sjItems: [],
        sjKnown: []
      });
    }
    return Array.isArray(payload.platforms) || Boolean(payload.replaceQueues);
  }

  const nextConfig = {
    ...DEFAULT_CONFIG,
    ...(stored.sjConfig || {}),
    ...(payload.appUrl ? { appUrl: String(payload.appUrl).replace(/\\/+$/, '') } : {}),
    ...(incomingToken ? { syncToken: incomingToken } : {})
  };
  const platKey = getPlatformKey(payload);
  const queuesByPlatform = (accountSwitched || payload.replaceQueues) ? {} : { ...(stored.sjQueuesByPlatform || {}) };

  const incomingSlices = payload.queuesByPlatform && typeof payload.queuesByPlatform === 'object'
    ? payload.queuesByPlatform
    : null;
  if (incomingSlices) {
    for (const [k, slice] of Object.entries(incomingSlices)) {
      if (slice && slice.campaign && Array.isArray(slice.items)) {
        queuesByPlatform[k] = {
          campaign: slice.campaign,
          platform: slice.platform || null,
          items: pruneItemsByInventory(slice.items, activeIds, activeDomains),
          knownDomains: Array.isArray(slice.knownDomains) ? slice.knownDomains.map(normalizeDomain) : [],
          pushedAt: Number(slice.pushedAt || Date.now())
        };
      }
    }
  }

  queuesByPlatform[platKey] = {
    campaign: { ...payload.campaign, _pushedAt: payload.pushedAt || Date.now() },
    platform: payload.platform || null,
    items: pruneItemsByInventory(payload.items, activeIds, activeDomains),
    knownDomains: Array.isArray(payload.knownDomains) ? payload.knownDomains.map(normalizeDomain) : [],
    pushedAt: Number(payload.pushedAt || Date.now())
  };

  const activeKey = platKey || (accountSwitched ? '' : stored.sjActivePlatformId) || Object.keys(queuesByPlatform)[0] || '';
  const activeSlice = queuesByPlatform[activeKey] || queuesByPlatform[platKey];

  await chrome.storage.local.set({
    sjConfig: nextConfig,
    sjQueuesByPlatform: queuesByPlatform,
    sjActivePlatformId: activeKey,
    sjCampaign: activeSlice.campaign,
    sjPlatform: activeSlice.platform,
    sjItems: activeSlice.items,
    sjKnown: activeSlice.knownDomains
  });
  return true;
}

async function selectPlatformQueue(platformId) {
  const stored = await chrome.storage.local.get(['sjQueuesByPlatform', 'sjPlatforms']);
  const queues = stored.sjQueuesByPlatform || {};
  const list = Array.isArray(stored.sjPlatforms) ? stored.sjPlatforms : [];
  const platFromList = list.find(p => String(p.id || p.slug) === String(platformId));
  const slice = queues[platformId];
  if (slice) {
    await chrome.storage.local.set({
      sjActivePlatformId: platformId,
      sjCampaign: slice.campaign,
      sjPlatform: platFromList ? { ...(slice.platform || {}), ...platFromList } : slice.platform,
      sjItems: slice.items,
      sjKnown: slice.knownDomains || []
    });
    return true;
  }
  if (platFromList) {
    await chrome.storage.local.set({
      sjActivePlatformId: platformId,
      sjCampaign: null,
      sjPlatform: platFromList,
      sjItems: [],
      sjKnown: []
    });
    return true;
  }
  return false;
}

async function updateItemStatusInStorage(platformId, itemId, domain, status, message) {
  const stored = await chrome.storage.local.get(['sjQueuesByPlatform', 'sjActivePlatformId']);
  const queues = { ...(stored.sjQueuesByPlatform || {}) };
  const slice = queues[platformId];
  if (slice) {
    slice.items = (slice.items || []).map(it => it.id === itemId ? { ...it, status, message } : it);
    const norm = normalizeDomain(domain);
    if ((status === 'added' || status === 'updated' || status === 'already_listed') && norm) {
      slice.knownDomains = Array.from(new Set([...(slice.knownDomains || []), norm]));
    }
    queues[platformId] = slice;
  }
  const updateObj = { sjQueuesByPlatform: queues };
  if (!stored.sjActivePlatformId || stored.sjActivePlatformId === platformId) {
    if (slice) {
      updateObj.sjItems = slice.items;
      updateObj.sjKnown = slice.knownDomains;
    }
  }
  await chrome.storage.local.set(updateObj);

  const cfg = await getConfig();
  const baseUrl = (cfg.appUrl || '').replace(/\\/+$/, '');
  const token = (cfg.syncToken || '').trim();
  if (baseUrl && token && slice?.campaign) {
    await fetch(baseUrl + '/api/extension/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sync-token': token },
      body: JSON.stringify({
        campaignId: slice.campaign.id,
        platformId: slice.campaign.platformId || platformId,
        itemId,
        domain,
        status,
        message,
        browserProfile: cfg.browserProfile || 'Chrome Profile 1'
      })
    }).catch(() => {});
  }
}

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise(resolve => {
    let done = false;
    let pollTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (pollTimer) clearInterval(pollTimer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);

    function listener(updatedId, info) {
      if (updatedId === tabId && info.status === 'complete' && !done) {
        setTimeout(finish, 650);
      }
    }
    chrome.tabs.onUpdated.addListener(listener);

    // Background-window fallback: poll tab status in case onUpdated is throttled
    pollTimer = setInterval(async () => {
      if (done) return;
      try {
        const t = await chrome.tabs.get(tabId);
        if (t && t.status === 'complete') {
          setTimeout(finish, 650);
        }
      } catch {
        finish();
      }
    }, 900);
  });
}

function getBaseDomain(host) {
  const clean = String(host || '').toLowerCase().replace(/^www\\./, '').trim();
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 2) return clean;
  return parts.slice(-2).join('.');
}

async function ensureAddSiteFormReady(tabId, platform) {
  const addUrl = (platform?.addSiteUrl || '').trim();
  if (!addUrl) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    const currentUrl = (tab?.url || '').split('#')[0].replace(/\\/+$/, '');
    const targetClean = addUrl.split('#')[0].replace(/\\/+$/, '');
    const targetHost = new URL(targetClean).hostname;
    const currentHost = currentUrl.startsWith('http') ? new URL(currentUrl).hostname : '';
    const sameSite = currentHost && (currentHost === targetHost || getBaseDomain(currentHost) === getBaseDomain(targetHost));

    // If user is already on this platform's domain and an Add Site form is visible on screen, NEVER navigate away
    if (sameSite) {
      try {
        const probe = await sendMessageToTabSafe(tabId, { type: 'HAS_FORM_INPUTS' }, 4500);
        if (probe && probe.hasForm) return;
      } catch {}
    }

    const onTargetPage = currentUrl.includes(targetClean) || (currentHost === targetHost && currentUrl.endsWith(new URL(targetClean).pathname));
    if (!onTargetPage) {
      await chrome.tabs.update(tabId, { url: addUrl });
      await waitForTabComplete(tabId, 15000);
    }
  } catch {
    // Ignore invalid URL comparisons and continue with active tab
  }
}

function sendMessageWithTimeout(tabId, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Tab response timed out (' + Math.round(timeoutMs / 1000) + 's)'));
      }
    }, timeoutMs);

    chrome.tabs.sendMessage(tabId, payload).then(
      res => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(res);
        }
      },
      err => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    );
  });
}

async function sendMessageToTabSafe(tabId, payload, timeoutMs = 20000) {
  try {
    return await sendMessageWithTimeout(tabId, payload, timeoutMs);
  } catch (err) {
    const errMsg = String(err?.message || '');
    if (/timed out/i.test(errMsg)) throw err;
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await new Promise(r => setTimeout(r, 300));
    return await sendMessageWithTimeout(tabId, payload, timeoutMs);
  }
}

async function processNextForPlatform(platformId, tabId, autoSave, allowExistingArg, startStepModeArg, aiHumanModeArg, skipErrorsArg, runId) {
  const isStaleRun = () => Boolean(runId && runId !== currentRunId);
  touchLoopActivity();

  try {
    await chrome.tabs.get(tabId);
  } catch {
    if (!isStaleRun()) {
      clearKeepAliveAlarm();
      await setAutoRunState({
        active: false,
        statusText: 'Working tab was closed — open the platform tab & click Start Auto.'
      });
    }
    return { continueLoop: false };
  }

  const stored = await chrome.storage.local.get(['sjQueuesByPlatform', 'sjReaddOverrides', 'sjStartStepOverrides', 'sjAiHumanOverrides', 'sjSkipErrorsOverrides']);
  if (isStaleRun()) return { continueLoop: false };
  const queues = stored.sjQueuesByPlatform || {};
  const slice = queues[platformId];
  if (!slice || !Array.isArray(slice.items)) {
    await setAutoRunState({ active: false, statusText: 'No queued items found for selected platform.' });
    return { continueLoop: false };
  }

  const overrideReadd = typeof allowExistingArg === 'boolean'
    ? allowExistingArg
    : (stored.sjReaddOverrides || {})[platformId];
  const policy = overrideReadd === true
    ? 'update_or_readd'
    : (overrideReadd === false
        ? 'skip_existing'
        : (slice.campaign?.duplicatePolicy || slice.platform?.duplicatePolicy || 'skip_existing'));
  const allowExisting = policy === 'update_or_readd';
  const startStepMode = startStepModeArg || (stored.sjStartStepOverrides || {})[platformId] || 'auto';
  const overrideAiHuman = typeof aiHumanModeArg === 'boolean'
    ? aiHumanModeArg
    : (stored.sjAiHumanOverrides || {})[platformId];
  const aiHumanMode = overrideAiHuman !== false;
  const overrideSkipErrors = typeof skipErrorsArg === 'boolean'
    ? skipErrorsArg
    : (stored.sjSkipErrorsOverrides || {})[platformId];
  const skipErrors = overrideSkipErrors !== false;

  const next = slice.items.find(i => i.status === 'pending') ||
    (allowExisting ? slice.items.find(i => i.status === 'already_listed') : null);
  if (!next) {
    await setAutoRunState({ active: false, currentDomain: '', statusText: 'All queued sites processed for ' + (slice.platform?.name || 'platform') + '.' });
    return { continueLoop: false };
  }

  const dom = normalizeDomain(next.domain);
  const existsOnPlatform = (slice.knownDomains || []).includes(dom);
  const isAgainAdd = (existsOnPlatform && allowExisting) || next.status === 'already_listed';

  if (existsOnPlatform && policy === 'skip_existing') {
    await updateItemStatusInStorage(platformId, next.id, next.domain, 'already_listed', 'Skipped: Already listed on platform');
    await setAutoRunState({ currentDomain: dom, statusText: 'Skipped existing: ' + dom });
    return { continueLoop: true };
  }

  const cfg = await getConfig();
  const steps = Array.isArray(slice.platform?.automationSteps) ? slice.platform.automationSteps : [];
  let startStepIndex = 0;
  if (steps.length > 0) {
    const m = String(startStepMode || 'auto').match(/^step_(\\d+)$/);
    if (m) {
      startStepIndex = Math.min(Math.max(0, Number(m[1]) - 1), steps.length - 1);
    } else if (startStepMode === 'auto' && isAgainAdd && steps.length > 1) {
      startStepIndex = 1; // Auto-start from Step 2 for Again-Add / already-existing sites
    }
  }

  const startLabel = steps.length > 0
    ? ('Step ' + (startStepIndex + 1) + '/' + steps.length)
    : 'Smart Form';
  await setAutoRunState({
    currentDomain: dom,
    statusText: (isAgainAdd ? 'Again-Add ' : 'Running ') + dom + ' from ' + startLabel + '...'
  });
  await ensureAddSiteFormReady(tabId, slice.platform);

  async function skipAlreadyAddedAndReset(reasonMsg) {
    const cleanReason = String(reasonMsg || '').replace(/\\s+/g, ' ').trim().slice(0, 140);
    const note = cleanReason
      ? ('Skipped: Already added on platform (' + cleanReason + ')')
      : 'Skipped: Already added on platform';
    await updateItemStatusInStorage(platformId, next.id, next.domain, 'already_listed', note);
    await setAutoRunState({
      currentDomain: dom,
      statusText: 'Skipped already added: ' + dom + ' — moving to next...'
    });
    const addUrl = (slice.platform?.addSiteUrl || '').trim();
    if (addUrl) {
      try {
        await chrome.tabs.update(tabId, { url: addUrl });
        await waitForTabComplete(tabId, 12000);
      } catch {}
    }
    return { continueLoop: true };
  }

  let result = null;
  let hopCount = 0;
  let platformStage = '';

  try {
    wizardCheckpoints.delete(tabId);
    while (hopCount < 8) {
      hopCount += 1;
      try {
        result = await sendMessageToTabSafe(tabId, {
          type: 'FILL_SITE',
          platformId,
          platformName: slice.platform?.name || '',
          platformSlug: slice.platform?.slug || '',
          site: next,
          selectors: slice.platform?.selectors || {},
          automationSteps: steps,
          startStepIndex,
          platformStage,
          isAgainAdd,
          autoSave,
          allowExisting,
          aiHumanMode
        }, SITE_MSG_TIMEOUT_MS);
        wizardCheckpoints.delete(tabId);
        touchLoopActivity();
        break;
      } catch (hopErr) {
        if (isStaleRun()) return { continueLoop: false };
        touchLoopActivity();
        const cp = wizardCheckpoints.get(tabId);
        const hopMsg = String(hopErr?.message || '');
        const likelyNavigation = /port closed|receiving end|back\\/forward|navigat|frame/i.test(hopMsg);
        const hasStageHop = Boolean(cp && cp.itemId === next.id && cp.platformStage && likelyNavigation);
        const hasStepHop = Boolean(cp && cp.itemId === next.id && cp.nextStepIndex > startStepIndex && cp.nextStepIndex < steps.length && likelyNavigation);
        if (hasStageHop || hasStepHop) {
          if (cp.platformStage) platformStage = cp.platformStage;
          if (cp.nextStepIndex > startStepIndex) startStepIndex = cp.nextStepIndex;
          wizardCheckpoints.delete(tabId);
          await setAutoRunState({
            currentDomain: dom,
            statusText: cp.platformStage
              ? ('Continuing ' + dom + ' (' + cp.platformStage + ')...')
              : ('Continuing ' + dom + ' on Step ' + (startStepIndex + 1) + '...')
          });
          await waitForTabComplete(tabId, 12000);
          continue;
        }
        throw hopErr;
      }
    }

    if (isStaleRun()) return { continueLoop: false };

    // Always gracefully skip sites already added in the user's account — never fail or pause!
    if (result?.alreadyExists === true || (!allowExisting && !result?.ok && isDuplicateSiteMessage(result?.error || result?.message || ''))) {
      return await skipAlreadyAddedAndReset(result?.message || result?.error || '');
    }

    if (!result || !result.ok) {
      if (result?.needsManualReview) {
        const msg = result.error || 'Complete highlighted dropdowns & click Save';
        const isHardStop = /captcha|cloudflare|log\\s?in|sign\\s?in|2fa|payment|billing|auto-save is paused/i.test(msg);
        if (isLoopRunning && skipErrors && !isHardStop) {
          await updateItemStatusInStorage(platformId, next.id, next.domain, 'failed', 'Auto-skipped: ' + msg);
          await setAutoRunState({
            currentDomain: dom,
            statusText: 'Skipped error on ' + dom + ' — moving to next...'
          });
          const addUrl = (slice.platform?.addSiteUrl || '').trim();
          if (addUrl) {
            try {
              await chrome.tabs.update(tabId, { url: addUrl });
              await waitForTabComplete(tabId, 12000);
            } catch {}
          }
          return { continueLoop: true };
        }
        const queuesUpdated = { ...(stored.sjQueuesByPlatform || {}) };
        if (queuesUpdated[platformId]) {
          queuesUpdated[platformId].items = queuesUpdated[platformId].items.map(it =>
            it.id === next.id ? { ...it, message: msg } : it
          );
          await chrome.storage.local.set({ sjQueuesByPlatform: queuesUpdated, sjItems: queuesUpdated[platformId].items });
        }
        await setAutoRunState({
          active: false,
          currentDomain: dom,
          statusText: 'Paused for review on ' + dom + ': ' + msg
        });
        return { continueLoop: false };
      }

      const failMsg = result?.error || 'Could not locate form fields on tab';
      await updateItemStatusInStorage(platformId, next.id, next.domain, 'failed', failMsg);
      await setAutoRunState({ currentDomain: dom, statusText: 'Failed ' + dom + ': ' + failMsg });
      if (isLoopRunning && skipErrors && (slice.platform?.addSiteUrl || '').trim()) {
        try {
          await chrome.tabs.update(tabId, { url: slice.platform.addSiteUrl.trim() });
          await waitForTabComplete(tabId, 12000);
        } catch {}
      }
      return { continueLoop: true };
    }

    const finalStatus = existsOnPlatform && policy === 'update_or_readd' ? 'updated' : 'added';
    const aiSuffix = result?.aiUsed
      ? (' · AI ' + (result.aiTurns || 1) + ' screen(s)')
      : '';
    const stepSuffix = result?.stepsTotal > 0
      ? (' (' + (result.stepsExecuted || 0) + '/' + result.stepsTotal + ' steps' + (isAgainAdd && startStepIndex > 0 ? ', from Step ' + (startStepIndex + 1) : '') + ')' + aiSuffix)
      : aiSuffix;
    const note = autoSave
      ? (result.clickedSubmit ? 'Auto-filled & submitted' + stepSuffix + ' via ' + cfg.browserProfile : 'Filled' + stepSuffix + '; click Save manually')
      : 'Auto-filled' + stepSuffix + ' (Auto-Save paused)';
    await updateItemStatusInStorage(platformId, next.id, next.domain, finalStatus, note);
    await setAutoRunState({
      currentDomain: dom,
      statusText: (finalStatus === 'updated' ? 'Updated ' : 'Submitted ') + dom + stepSuffix
    });
    return { continueLoop: true };
  } catch (err) {
    wizardCheckpoints.delete(tabId);
    const errMsg = err?.message || 'Tab execution error';
    if (!allowExisting && isDuplicateSiteMessage(errMsg)) {
      return await skipAlreadyAddedAndReset(errMsg);
    }
    await updateItemStatusInStorage(platformId, next.id, next.domain, 'failed', errMsg);
    await setAutoRunState({ currentDomain: dom, statusText: 'Error ' + dom + ': ' + errMsg });
    return { continueLoop: true };
  }
}

async function runAutoLoop(platformId, tabId, delaySeconds, autoSave, allowExisting, startStepMode, aiHumanMode, skipErrors, opts = {}) {
  const forceStart = Boolean(opts && opts.forceStart);
  const now = Date.now();
  const isStale = isLoopRunning && lastLoopActivityTs > 0 && (now - lastLoopActivityTs > STALE_LOCK_MS);

  // Never silently ignore explicit Start click — cancel any previous/stuck run and start fresh!
  if (isLoopRunning && !forceStart && !isStale) return;

  currentRunId += 1;
  const myRunId = currentRunId;
  isLoopRunning = true;
  stopRequested = false;
  touchLoopActivity();

  const safeDelay = Math.max(1, Number(delaySeconds) || 4);
  setTabDiscardableSafe(tabId, false);
  ensureKeepAliveAlarm();

  await setAutoRunState({
    active: true,
    platformId,
    tabId,
    delaySeconds: safeDelay,
    autoSave: autoSave !== false,
    allowExisting: typeof allowExisting === 'boolean' ? allowExisting : undefined,
    startStepMode: startStepMode || 'auto',
    aiHumanMode: aiHumanMode !== false,
    skipErrors: skipErrors !== false,
    statusText: opts?.resumed ? 'Resuming auto runner in background...' : 'Starting 1-by-1 auto runner...'
  });

  try {
    while (!stopRequested && myRunId === currentRunId) {
      touchLoopActivity();
      const outcome = await processNextForPlatform(platformId, tabId, autoSave, allowExisting, startStepMode, aiHumanMode, skipErrors, myRunId);
      if (myRunId !== currentRunId || stopRequested) break;
      if (!outcome.continueLoop) break;

      const stored = await chrome.storage.local.get(['sjQueuesByPlatform', 'sjReaddOverrides']);
      if (myRunId !== currentRunId || stopRequested) break;
      const slice = (stored.sjQueuesByPlatform || {})[platformId];
      const overrideReadd = typeof allowExisting === 'boolean'
        ? allowExisting
        : (stored.sjReaddOverrides || {})[platformId];
      const effAllow = overrideReadd === true || slice?.campaign?.duplicatePolicy === 'update_or_readd';
      const stillPending = (slice?.items || []).some(i => i.status === 'pending' || (effAllow && i.status === 'already_listed'));
      if (!stillPending || stopRequested || myRunId !== currentRunId) {
        if (myRunId === currentRunId) {
          clearKeepAliveAlarm();
          await setAutoRunState({ active: false, currentDomain: '', statusText: 'All queued sites processed.' });
        }
        break;
      }

      await setAutoRunState({ statusText: 'Waiting ' + safeDelay + 's before next site...' });
      // Chunked sleep keeps stop instantaneous & refreshes MV3 heartbeat during longer delays
      let waitedMs = 0;
      const totalWaitMs = safeDelay * 1000;
      while (waitedMs < totalWaitMs && !stopRequested && myRunId === currentRunId) {
        const chunk = Math.min(500, totalWaitMs - waitedMs);
        await new Promise(r => setTimeout(r, chunk));
        waitedMs += chunk;
        touchLoopActivity();
      }
    }
  } finally {
    // Only clean up shared state if THIS run is still the active generation!
    if (myRunId === currentRunId) {
      isLoopRunning = false;
      stopRequested = false;
      clearKeepAliveAlarm();
      setTabDiscardableSafe(tabId, true);
      const current = await chrome.storage.local.get(['sjAutoRun']);
      if (current.sjAutoRun?.active) {
        await setAutoRunState({ active: false });
      }
    }
  }
}

async function ensureAutoRunAlive(reason = 'watchdog') {
  try {
    const stored = await chrome.storage.local.get(['sjAutoRun']);
    const run = stored.sjAutoRun;
    if (!run || !run.active || !run.platformId || !run.tabId) {
      clearKeepAliveAlarm();
      return false;
    }

    const now = Date.now();
    const lastTs = Math.max(lastLoopActivityTs || 0, Number(run.lastUpdatedAt) || 0);
    const isStale = isLoopRunning && lastTs > 0 && (now - lastTs > STALE_LOCK_MS);
    if (!isLoopRunning || isStale) {
      try {
        await chrome.tabs.get(run.tabId);
      } catch {
        clearKeepAliveAlarm();
        await setAutoRunState({ active: false, statusText: 'Working tab was closed — open platform tab & click Start Auto.' });
        return false;
      }
      runAutoLoop(
        run.platformId,
        run.tabId,
        run.delaySeconds || 4,
        run.autoSave !== false,
        run.allowExisting,
        run.startStepMode || 'auto',
        run.aiHumanMode !== false,
        run.skipErrors !== false,
        { forceStart: isStale, resumed: true }
      );
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === 'PING_AUTORUN') {
    ensureAutoRunAlive('popup_ping').then(resumed => sendResponse({ ok: true, resumed, isLoopRunning }));
    return true;
  }

  if (msg.type === 'SJ_WAIT') {
    touchLoopActivity();
    const ms = Math.min(8000, Math.max(20, Number(msg.ms) || 200));
    setTimeout(() => {
      touchLoopActivity();
      sendResponse({ ok: true });
    }, ms);
    return true;
  }

  if (msg.type === 'SJ_STEP_CHECKPOINT') {
    touchLoopActivity();
    const tId = sender?.tab?.id;
    if (tId) {
      wizardCheckpoints.set(tId, {
        itemId: msg.itemId || '',
        nextStepIndex: Number(msg.nextStepIndex) || 0,
        platformStage: String(msg.platformStage || ''),
      });
    }
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'SJ_CLEAR_CHECKPOINT') {
    const tId = sender?.tab?.id;
    if (tId) wizardCheckpoints.delete(tId);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'BRIDGE_PUSH_QUEUE') {
    saveIncomingPayload(msg.payload).then(ok => sendResponse({ ok }));
    return true;
  }

  if (msg.type === 'BRIDGE_PUSH_PLATFORMS') {
    saveConfiguredPlatforms(msg.payload).then(ok => sendResponse({ ok }));
    return true;
  }

  if (msg.type === 'CLEAR_EXTENSION_QUEUE') {
    chrome.storage.local.set({
      sjQueuesByPlatform: {},
      sjCampaign: null,
      sjItems: [],
      sjKnown: []
    }).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'SELECT_PLATFORM_QUEUE') {
    selectPlatformQueue(msg.platformId).then(ok => sendResponse({ ok }));
    return true;
  }

  if (msg.type === 'PROCESS_ONE_SITE') {
    processNextForPlatform(msg.platformId, msg.tabId, Boolean(msg.autoSave), msg.allowExisting, msg.startStepMode, msg.aiHumanMode, msg.skipErrors).then(res => sendResponse({ ok: true, ...res }));
    return true;
  }

  if (msg.type === 'START_AUTO_LOOP') {
    runAutoLoop(
      msg.platformId,
      msg.tabId,
      msg.delaySeconds || 4,
      msg.autoSave !== false,
      msg.allowExisting,
      msg.startStepMode,
      msg.aiHumanMode,
      msg.skipErrors,
      { forceStart: true }
    );
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'STOP_AUTO_LOOP') {
    currentRunId += 1;
    stopRequested = true;
    isLoopRunning = false;
    clearKeepAliveAlarm();
    chrome.storage.local.get(['sjAutoRun']).then(st => {
      if (st?.sjAutoRun?.tabId) setTabDiscardableSafe(st.sjAutoRun.tabId, true);
      return setAutoRunState({ active: false, statusText: 'Stopped by user.' });
    }).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'MARK_ITEM_STATUS') {
    updateItemStatusInStorage(msg.platformId, msg.itemId, msg.domain, msg.status, msg.message)
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'MATCH_DROPDOWN_OPTIONS') {
    (async () => {
      try {
        const cfg = await getConfig();
        const baseUrl = (cfg.appUrl || '').replace(/\\/+$/, '');
        const token = (cfg.syncToken || '').trim();
        const options = Array.isArray(msg.availableOptions) ? msg.availableOptions.slice(0, 150) : [];
        if (!baseUrl || !token || options.length === 0) {
          sendResponse({ ok: false, bestMatches: [] });
          return;
        }
        const cacheKey = [
          msg.platformId || 'default',
          msg.fieldName || 'category',
          (msg.desiredValues || []).join(',').toLowerCase().slice(0, 80),
          options.slice(0, 12).join('|').toLowerCase().slice(0, 120)
        ].join('::');

        const stored = await chrome.storage.local.get(['sjOptionCache']);
        const cache = stored.sjOptionCache || {};
        if (Array.isArray(cache[cacheKey]) && cache[cacheKey].length > 0) {
          sendResponse({ ok: true, bestMatches: cache[cacheKey], cached: true });
          return;
        }

        const resp = await fetch(baseUrl + '/api/extension/match-option', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-sync-token': token },
          body: JSON.stringify({
            fieldName: msg.fieldName || 'category',
            desiredValues: msg.desiredValues || [],
            siteContext: msg.siteContext || {},
            availableOptions: options
          })
        });
        const data = await resp.json();
        const matches = Array.isArray(data?.bestMatches) ? data.bestMatches : [];
        if (matches.length > 0) {
          const keys = Object.keys(cache);
          if (keys.length > 150) delete cache[keys[0]];
          cache[cacheKey] = matches;
          await chrome.storage.local.set({ sjOptionCache: cache });
        }
        sendResponse({ ok: resp.ok, bestMatches: matches, reason: data?.reason || '' });
      } catch {
        sendResponse({ ok: false, bestMatches: [] });
      }
    })();
    return true;
  }

  if (msg.type === 'AI_DECIDE_PAGE') {
    touchLoopActivity();
    (async () => {
      try {
        const cfg = await getConfig();
        const baseUrl = (cfg.appUrl || '').replace(/\\/+$/, '');
        const token = (cfg.syncToken || '').trim();
        if (!baseUrl || !token) {
          sendResponse({ ok: false, error: 'Configure App URL and Sync Token in Sync & Browser tab.' });
          return;
        }

        let screenshotBase64 = '';
        if (msg.includeScreenshot !== false) {
          try {
            const winId = sender?.tab?.windowId ?? null;
            screenshotBase64 = await chrome.tabs.captureVisibleTab(winId, { format: 'jpeg', quality: 52 });
          } catch {
            screenshotBase64 = '';
          }
        }

        const resp = await fetch(baseUrl + '/api/extension/ai-decide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-sync-token': token },
          body: JSON.stringify({
            platformName: msg.platformName || '',
            url: msg.url || '',
            title: msg.title || '',
            headings: msg.headings || [],
            pageText: msg.pageText || '',
            alerts: msg.alerts || [],
            elements: msg.elements || [],
            screenshotBase64,
            site: msg.site || null,
            isAgainAdd: Boolean(msg.isAgainAdd),
            autoSave: msg.autoSave !== false,
            history: msg.history || [],
            mode: msg.mode || 'act',
            reasonContext: msg.reasonContext || ''
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          sendResponse({ ok: false, error: data?.error || 'AI decision failed (' + resp.status + ')' });
          return;
        }
        sendResponse({ ok: true, decision: data, usedScreenshot: Boolean(screenshotBase64) });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'AI request failed' });
      }
    })();
    return true;
  }

  if (msg.type === 'FIND_SAMPLE_POST') {
    touchLoopActivity();
    (async () => {
      const cleanDom = normalizeDomain(msg.domain || msg.url || '');
      const fallback = cleanDom ? ('https://' + cleanDom) : '';
      try {
        const cfg = await getConfig();
        const baseUrl = (cfg.appUrl || '').replace(/\\/+$/, '');
        const token = (cfg.syncToken || '').trim();
        if (!baseUrl || !token || !cleanDom) {
          sendResponse({ ok: true, sampleUrl: fallback, foundArticle: false });
          return;
        }
        const resp = await fetch(baseUrl + '/api/extension/find-sample-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-sync-token': token },
          body: JSON.stringify({ domain: cleanDom, url: msg.url || '' })
        });
        const data = await resp.json().catch(() => ({}));
        sendResponse({
          ok: true,
          sampleUrl: (data && data.sampleUrl) || fallback,
          foundArticle: Boolean(data && data.foundArticle)
        });
      } catch {
        sendResponse({ ok: true, sampleUrl: fallback, foundArticle: false });
      }
    })();
    return true;
  }

  if (msg.type === 'MAIN_WORLD_SET_FIELD') {
    touchLoopActivity();
    (async () => {
      const tabId = sender?.tab?.id;
      if (!tabId || !msg.tagId) {
        sendResponse({ ok: false, error: 'missing_tab_or_tag' });
        return;
      }
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          args: [String(msg.tagId), String(msg.value ?? ''), Boolean(msg.isNumber), Boolean(msg.forceReactChange)],
          func: (tagId, nextVal, isNumber, forceReactChange) => {
            const el = document.querySelector('[data-sj-target="' + tagId + '"]');
            if (!el) return { ok: false, error: 'not_found' };
            try {
              const tag = el.tagName.toLowerCase();
              const prevVal = String(el.value ?? '');
              el.focus();
              try { el.dispatchEvent(new FocusEvent('focus', { bubbles: false })); } catch {}
              try { el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); } catch {}

              if (tag === 'select') {
                const target = nextVal.toLowerCase().trim();
                const options = Array.from(el.options || []).filter(o => !o.disabled);
                const pick = options.find(o => o.text.toLowerCase().trim() === target || o.value.toLowerCase().trim() === target) ||
                  options.find(o => target && (o.text.toLowerCase().includes(target) || target.includes(o.text.toLowerCase())));
                if (!pick) return { ok: false, error: 'no_option' };
                const selSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
                if (selSetter) selSetter.call(el, pick.value);
                else el.value = pick.value;
                if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
                  try { el._valueTracker.setValue(prevVal === pick.value ? '__sj__' : prevVal); } catch {}
                }
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                el.dispatchEvent(new Event('blur', { bubbles: true }));
                return { ok: true, value: el.value, type: 'select' };
              }

              const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
              const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
              const lastChar = nextVal.length > 0 ? nextVal[nextVal.length - 1] : '';
              const numVal = nextVal === '' ? NaN : Number(nextVal.replace(/[^0-9.-]/g, ''));

              const findReactProps = (node) => {
                const keys = Object.keys(node || {});
                const pk = keys.find(k => k.startsWith('__reactProps$') || k.startsWith('__reactEventHandlers$'));
                if (pk && node[pk]) return node[pk];
                const fk = keys.find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
                if (fk && node[fk] && node[fk].memoizedProps) return node[fk].memoizedProps;
                return null;
              };
              const rProps = findReactProps(el);

              const setTrackerDiff = (targetStr) => {
                if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
                  try { el._valueTracker.setValue(prevVal === targetStr ? '__sj__' : prevVal); } catch {}
                }
              };

              const fireNativeSequence = (valStr) => {
                try { el.dispatchEvent(new KeyboardEvent('keydown', { key: lastChar, bubbles: true, cancelable: true })); } catch {}
                try { el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: valStr, inputType: 'insertReplacementText' })); } catch {}
                if (setter) setter.call(el, valStr);
                else el.value = valStr;
                setTrackerDiff(valStr);
                try {
                  el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: valStr, inputType: 'insertText' }));
                } catch {
                  el.dispatchEvent(new Event('input', { bubbles: true }));
                }
                el.dispatchEvent(new Event('change', { bubbles: true }));
                try { el.dispatchEvent(new KeyboardEvent('keyup', { key: lastChar, bubbles: true })); } catch {}
              };

              const makeSynth = (evType) => ({
                type: evType,
                bubbles: true,
                cancelable: true,
                target: el,
                currentTarget: el,
                nativeEvent: { target: el, currentTarget: el, data: nextVal, inputType: 'insertText' },
                persist: () => {},
                preventDefault: () => {},
                stopPropagation: () => {},
                isDefaultPrevented: () => false,
                isPropagationStopped: () => false
              });

              const valueMatches = () => {
                const cur = String(el.value ?? '').trim();
                if (cur === nextVal.trim()) return true;
                if (isNumber && Number.isFinite(numVal) && cur !== '') {
                  const curNum = Number(cur);
                  return Number.isFinite(curNum) && Math.abs(curNum - numVal) < 0.0001 && !/\\.(?!00$)\\d+/.test(cur);
                }
                return false;
              };

              // 1) Fire full native focus/keydown/beforeinput/value/input/change/keyup sequence in MAIN world
              fireNativeSequence(nextVal);

              // 2) Explicitly invoke React onChange if requested or DOM didn't stick (handles React 16/17/18/19 controlled inputs)
              let invokedReactOnChange = false;
              if (rProps && typeof rProps.onChange === 'function' && (forceReactChange || !valueMatches() || !el._valueTracker)) {
                try {
                  if (setter) setter.call(el, nextVal);
                  else el.value = nextVal;
                  rProps.onChange(makeSynth('change'));
                  invokedReactOnChange = true;
                } catch {}
              }

              // 3) Extra stepDown/stepUp fallback for stubborn <input type="number"> (e.g. Max Links Per Post 3 -> 1)
              if (isNumber && !valueMatches() && String(el.type || '').toLowerCase() === 'number' && Number.isFinite(numVal)) {
                let guard = 0;
                while (guard < 25) {
                  const curNum = Number(String(el.value ?? '').trim());
                  if (!Number.isFinite(curNum) || curNum === numVal) break;
                  if (curNum > numVal && typeof el.stepDown === 'function') el.stepDown();
                  else if (curNum < numVal && typeof el.stepUp === 'function') el.stepUp();
                  else break;
                  if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
                    try { el._valueTracker.setValue(String(curNum)); } catch {}
                  }
                  el.dispatchEvent(new Event('input', { bubbles: true }));
                  el.dispatchEvent(new Event('change', { bubbles: true }));
                  if (rProps && typeof rProps.onChange === 'function') {
                    try { rProps.onChange(makeSynth('change')); invokedReactOnChange = true; } catch {}
                  }
                  guard += 1;
                }
              }

              try { el.dispatchEvent(new FocusEvent('blur', { bubbles: false })); } catch { el.dispatchEvent(new Event('blur', { bubbles: true })); }
              try { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); } catch {}
              if (rProps && typeof rProps.onBlur === 'function') {
                try { rProps.onBlur(makeSynth('blur')); } catch {}
              }

              return {
                ok: true,
                value: String(el.value ?? ''),
                type: String(el.type || tag),
                hadReactProps: Boolean(rProps),
                hasOnChange: Boolean(rProps && typeof rProps.onChange === 'function'),
                invokedReactOnChange,
                hadTracker: Boolean(el._valueTracker),
                prevVal
              };
            } finally {
              el.removeAttribute('data-sj-target');
            }
          }
        });
        sendResponse(results?.[0]?.result || { ok: false, error: 'empty_result' });
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || 'exec_error') });
      }
    })();
    return true;
  }

  if (msg.type === 'START_RECORDING') {
    (async () => {
      try {
        let tabId = msg.tabId;
        const stored = await chrome.storage.local.get(['sjQueuesByPlatform', 'sjPlatforms', 'sjActivePlatformId', 'sjPlatform']);
        const activePid = msg.platformId || stored.sjActivePlatformId || '';
        const slice = (stored.sjQueuesByPlatform || {})[activePid];
        const platList = Array.isArray(stored.sjPlatforms) ? stored.sjPlatforms : [];
        const platFromList = platList.find(p => String(p.id || p.slug) === String(activePid));
        const platObj = platFromList || slice?.platform || (activePid && stored.sjPlatform?.id === activePid ? stored.sjPlatform : null) || {};

        let tabUrl = '';
        let tabHost = '';
        if (tabId) {
          try {
            const t = await chrome.tabs.get(tabId);
            tabUrl = t?.url || '';
          } catch {}
        }

        const isRestrictedTab = !tabUrl || !/^https?:\\/\\//i.test(tabUrl);
        if (isRestrictedTab) {
          const targetAddUrl = String(platObj?.addSiteUrl || '').trim();
          if (/^https?:\\/\\//i.test(targetAddUrl)) {
            const created = await chrome.tabs.create({ url: targetAddUrl, active: true });
            if (created?.id) {
              tabId = created.id;
              await waitForTabComplete(tabId, 15000);
              tabUrl = targetAddUrl;
            }
          } else {
            sendResponse({
              ok: false,
              error: 'Open the platform Add Site website page first (cannot record on browser system pages).'
            });
            return;
          }
        }

        tabHost = tabUrl.startsWith('http') ? new URL(tabUrl).hostname.replace(/^www\\./, '') : '';

        const recState = {
          active: true,
          tabId,
          platformId: activePid || tabHost || 'custom',
          platformName: platObj?.name || tabHost || 'Custom Platform',
          host: tabHost,
          addSiteUrl: tabUrl || platObj?.addSiteUrl || '',
          steps: [],
          selectors: {
            urlInput: '',
            gpPriceInput: '',
            liPriceInput: '',
            nicheInput: '',
            languageInput: '',
            notesInput: '',
            submitButton: '',
            existingDomainRow: ''
          },
          startedAt: Date.now()
        };
        await chrome.storage.local.set({ sjRecorder: recState });
        try {
          await sendMessageToTabSafe(tabId, { type: 'SET_RECORDER_STATE', active: true, stepCount: 0 });
        } catch (tabErr) {
          await chrome.storage.local.set({ sjRecorder: { ...recState, active: false } });
          sendResponse({
            ok: false,
            error: 'Could not attach recorder to this tab: ' + (tabErr?.message || 'Reload the webpage and try again.')
          });
          return;
        }
        sendResponse({ ok: true, recState });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Failed to start recording' });
      }
    })();
    return true;
  }

  if (msg.type === 'RECORDER_STEP_CAPTURED') {
    (async () => {
      const stored = await chrome.storage.local.get(['sjRecorder']);
      const rec = stored.sjRecorder;
      if (!rec || !rec.active) {
        sendResponse({ ok: false });
        return;
      }
      const incoming = msg.step || {};
      const selKey = msg.selectorKey || '';
      const selVal = String(msg.selectorVal || '').slice(0, 300);
      if (selKey && selVal && rec.selectors && selKey in rec.selectors) {
        rec.selectors[selKey] = selVal;
      }

      const steps = Array.isArray(rec.steps) ? [...rec.steps] : [];
      const prev = steps[steps.length - 1];
      const nextStep = {
        id: 'rec_' + Date.now() + '_' + (steps.length + 1),
        action: String(incoming.action || 'click_button'),
        labelOrSelector: String(incoming.labelOrSelector || '').slice(0, 300),
        valueHint: String(incoming.valueHint || '').slice(0, 120),
        waitMs: Number(incoming.waitMs) || 350
      };

      if (
        prev &&
        prev.action === nextStep.action &&
        prev.labelOrSelector === nextStep.labelOrSelector
      ) {
        steps[steps.length - 1] = { ...prev, valueHint: nextStep.valueHint };
      } else if (steps.length < 50) {
        steps.push(nextStep);
      }

      rec.steps = steps;
      await chrome.storage.local.set({ sjRecorder: rec });
      if (rec.tabId) {
        chrome.tabs.sendMessage(rec.tabId, {
          type: 'SET_RECORDER_STATE',
          active: true,
          stepCount: steps.length,
          lastAction: nextStep.action
        }).catch(() => {});
      }
      sendResponse({ ok: true, stepCount: steps.length, lastAction: nextStep.action });
    })();
    return true;
  }

  if (msg.type === 'STOP_AND_SAVE_RECORDING') {
    (async () => {
      const stored = await chrome.storage.local.get(['sjRecorder', 'sjQueuesByPlatform', 'sjPlatforms', 'sjActivePlatformId', 'sjPlatform']);
      const rec = stored.sjRecorder;
      if (!rec) {
        sendResponse({ ok: false, error: 'No active recording session' });
        return;
      }
      const tabId = rec.tabId || msg.tabId;
      if (tabId) {
        chrome.tabs.sendMessage(tabId, { type: 'SET_RECORDER_STATE', active: false, stepCount: 0 }).catch(() => {});
      }

      const finalSteps = Array.isArray(rec.steps) ? rec.steps.slice(0, 50) : [];
      const finalSelectors = rec.selectors || {};

      // Persist locally in queue slice and configured platforms so Start Auto works immediately
      const queues = { ...(stored.sjQueuesByPlatform || {}) };
      const pid = rec.platformId;
      if (pid && queues[pid]) {
        queues[pid].platform = {
          ...(queues[pid].platform || {}),
          automationSteps: finalSteps,
          selectors: { ...(queues[pid].platform?.selectors || {}), ...finalSelectors }
        };
      }
      const nextPlatformsList = Array.isArray(stored.sjPlatforms)
        ? stored.sjPlatforms.map(p => {
            if (String(p.id || p.slug) === String(pid)) {
              return {
                ...p,
                automationSteps: finalSteps,
                selectors: { ...(p.selectors || {}), ...finalSelectors }
              };
            }
            return p;
          })
        : [];
      const nextPlatform = stored.sjPlatform
        ? {
            ...stored.sjPlatform,
            automationSteps: finalSteps,
            selectors: { ...(stored.sjPlatform.selectors || {}), ...finalSelectors }
          }
        : stored.sjPlatform;

      await chrome.storage.local.set({
        sjRecorder: { ...rec, active: false },
        sjQueuesByPlatform: queues,
        sjPlatforms: nextPlatformsList,
        ...(nextPlatform ? { sjPlatform: nextPlatform } : {})
      });

      let syncedToApp = false;
      if (finalSteps.length > 0) {
        const cfg = await getConfig();
        const baseUrl = (cfg.appUrl || '').replace(/\\/+$/, '');
        const token = (cfg.syncToken || '').trim();
        if (baseUrl && token) {
          try {
            const resp = await fetch(baseUrl + '/api/extension/recorded-steps', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-sync-token': token },
              body: JSON.stringify({
                platformId: rec.platformId,
                platformName: rec.platformName,
                host: rec.host,
                addSiteUrl: rec.addSiteUrl,
                automationSteps: finalSteps,
                selectors: finalSelectors
              })
            });
            syncedToApp = resp.ok;
          } catch {}
        }
      }

      sendResponse({ ok: true, stepCount: finalSteps.length, syncedToApp, platformName: rec.platformName });
    })();
    return true;
  }

  return false;
});

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== 'complete' && !info.url) return;
  try {
    const stored = await chrome.storage.local.get(['sjRecorder']);
    const rec = stored.sjRecorder;
    if (rec && rec.active && rec.tabId === tabId) {
      await sendMessageToTabSafe(tabId, {
        type: 'SET_RECORDER_STATE',
        active: true,
        stepCount: Array.isArray(rec.steps) ? rec.steps.length : 0
      });
    }
  } catch {}
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === KEEP_ALIVE_ALARM) {
    ensureAutoRunAlive('alarm_watchdog');
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensureAutoRunAlive('browser_startup');
});

chrome.windows.onFocusChanged.addListener(() => {
  ensureAutoRunAlive('window_focus');
});

chrome.tabs.onActivated.addListener(() => {
  ensureAutoRunAlive('tab_activated');
});
`;

  const popupJs = `const DEFAULT_CONFIG = ${JSON.stringify(defaultConfig, null, 2)};

let state = {
  config: { ...DEFAULT_CONFIG },
  platforms: [],
  queuesByPlatform: {},
  activePlatformId: '',
  campaign: null,
  platform: null,
  knownDomains: [],
  items: [],
  autoRun: { active: false, statusText: '' },
  recorder: { active: false, steps: [] },
  aiHumanOverrides: {},
  skipErrorsOverrides: {}
};

function log(msg) {
  const box = document.getElementById('logBox');
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  box.textContent = '[' + time + '] ' + msg;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeDomain(url) {
  return String(url || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\\/\\//, '')
    .replace(/^www\\./, '')
    .split('/')[0]
    .split('?')[0];
}

function getMergedPlatforms() {
  const byId = new Map();
  for (const p of Array.isArray(state.platforms) ? state.platforms : []) {
    const pid = String(p.id || p.slug || '');
    if (!pid) continue;
    byId.set(pid, p);
  }
  for (const [pid, slice] of Object.entries(state.queuesByPlatform || {})) {
    const existing = byId.get(pid);
    const plat = slice?.platform || { id: pid, name: slice?.campaign?.platformName || pid };
    byId.set(pid, existing ? { ...plat, ...existing } : plat);
  }
  return Array.from(byId.values());
}

function renderPlatformSelector() {
  const selEl = document.getElementById('platformSelect');
  const recSelEl = document.getElementById('recorderPlatformSelect');
  const allPlatforms = getMergedPlatforms();

  if (allPlatforms.length === 0) {
    const emptyOpt = '<option value="">Add platforms in SemitynJournal -> Platforms &amp; Rules</option>';
    selEl.innerHTML = emptyOpt;
    if (recSelEl) recSelEl.innerHTML = emptyOpt;
    return;
  }

  const optionsHtml = allPlatforms.map(plat => {
    const pid = String(plat.id || plat.slug || '');
    const slice = (state.queuesByPlatform || {})[pid];
    const pname = escapeHtml(plat.name || slice?.campaign?.platformName || pid);
    let suffix = '';
    if (slice && Array.isArray(slice.items) && slice.items.length > 0) {
      const pending = slice.items.filter(i => i.status === 'pending').length;
      suffix = ' (' + pending + ' pending / ' + slice.items.length + ' total)';
    } else {
      const stepsLen = Array.isArray(plat.automationSteps) ? plat.automationSteps.length : 0;
      suffix = stepsLen > 0 ? ' (Configured · ' + stepsLen + ' steps)' : ' (Configured · Ready to record)';
    }
    const selected = pid === state.activePlatformId ? ' selected' : '';
    return '<option value="' + escapeHtml(pid) + '"' + selected + '>' + pname + suffix + '</option>';
  }).join('');

  selEl.innerHTML = optionsHtml;
  if (recSelEl) {
    recSelEl.innerHTML = optionsHtml;
    recSelEl.disabled = Boolean(state.recorder?.active);
  }
}

function renderQueue() {
  renderPlatformSelector();
  const campName = document.getElementById('campName');
  const campPlatform = document.getElementById('campPlatform');
  const campPolicy = document.getElementById('campPolicy');
  const campSteps = document.getElementById('campSteps');
  const campCounts = document.getElementById('campCounts');
  const list = document.getElementById('queueList');

  const running = Boolean(state.autoRun?.active);
  const recording = Boolean(state.recorder?.active);
  const hasQueueItems = Array.isArray(state.items) && state.items.length > 0;
  document.getElementById('startLoopBtn').disabled = running || recording || !hasQueueItems;
  document.getElementById('fillOneBtn').disabled = running || recording || !hasQueueItems;
  document.getElementById('stopLoopBtn').disabled = !running;

  const recStatusEl = document.getElementById('recorderStatus');
  const recStartBtn = document.getElementById('recordStartBtn');
  const recStopBtn = document.getElementById('recordStopBtn');
  const recStepsCount = Array.isArray(state.recorder?.steps) ? state.recorder.steps.length : 0;
  recStartBtn.disabled = recording || running;
  recStopBtn.disabled = !recording;
  if (recording) {
    recStatusEl.textContent = 'REC (' + recStepsCount + ' step' + (recStepsCount === 1 ? '' : 's') + ')';
    recStatusEl.classList.add('recording');
  } else {
    recStatusEl.textContent = recStepsCount > 0 ? 'Last: ' + recStepsCount + ' step(s)' : 'Idle';
    recStatusEl.classList.remove('recording');
  }

  const stepCount = Array.isArray(state.platform?.automationSteps) ? state.platform.automationSteps.length : 0;

  if (!state.campaign) {
    campName.textContent = state.platform ? 'Ready to Record / No Queue Pushed' : 'Not synced yet';
    campPlatform.textContent = state.platform ? (state.platform.name + ' (' + (state.platform.browserProfile || 'Any browser') + ')') : '—';
    campPolicy.textContent = state.platform
      ? (state.platform.duplicatePolicy === 'update_or_readd' ? 'Update Price / Re-Add if Exists' : 'Skip if Already Exists')
      : '—';
    campSteps.textContent = stepCount > 0 ? ('AI Human + ' + stepCount + ' Step(s)') : 'AI Human Mode (Auto-Understand)';
    campCounts.textContent = '0 pending / 0 total';
    list.innerHTML = state.platform
      ? '<div class="empty-msg">Platform selected from Platforms &amp; Rules. You can click "Record Steps (Add 1 Site)" now, or push a Campaign Queue from SemitynJournal.</div>'
      : '<div class="empty-msg">Click "Sync Platforms &amp; Queue" to load platforms from SemitynJournal.</div>';
    return;
  }

  campName.textContent = state.campaign.name;
  campPlatform.textContent = state.campaign.platformName + ' (' + (state.campaign.browserProfile || 'Any browser') + ')';
  campPolicy.textContent = state.campaign.duplicatePolicy === 'update_or_readd'
    ? 'Update Price / Re-Add if Exists'
    : 'Skip if Already Exists';
  campSteps.textContent = stepCount > 0 ? ('AI Human + ' + stepCount + ' Step(s)') : 'AI Human Mode (Auto-Understand)';

  const pending = state.items.filter(i => i.status === 'pending').length;
  campCounts.textContent = pending + ' pending / ' + state.items.length + ' total';

  if (state.items.length === 0) {
    list.innerHTML = '<div class="empty-msg">No items in this campaign.</div>';
    return;
  }

  list.innerHTML = state.items.slice(0, 30).map(item => \`
    <div class="queue-item">
      <div>
        <div class="q-domain">\${item.domain}</div>
        <div class="q-price">GP: \${item.currency} \${item.guestPostPrice} · LI: \${item.currency} \${item.linkInsertionPrice}</div>
      </div>
      <span class="q-status st-\${item.status}">\${item.status.replace('_', ' ')}</span>
    </div>
  \`).join('');
}

async function autoMatchActiveTabPlatform() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.startsWith('http')) return;
    const tabHost = new URL(tab.url).hostname.replace(/^www\\./, '').toLowerCase();
    const allPlatforms = getMergedPlatforms();
    const matchPlat = allPlatforms.find(plat => {
      const addUrl = plat?.addSiteUrl || '';
      const myUrl = plat?.mySitesUrl || '';
      return (addUrl && addUrl.toLowerCase().includes(tabHost)) || (myUrl && myUrl.toLowerCase().includes(tabHost));
    });
    const matchedPid = matchPlat ? String(matchPlat.id || matchPlat.slug || '') : '';
    if (matchedPid && matchedPid !== state.activePlatformId) {
      await chrome.runtime.sendMessage({ type: 'SELECT_PLATFORM_QUEUE', platformId: matchedPid });
      await hydrateFromStorage();
    }
  } catch {
    // Ignore tab hostname parsing errors
  }
}

async function hydrateFromStorage() {
  chrome.runtime.sendMessage({ type: 'PING_AUTORUN' }).catch(() => {});
  const stored = await chrome.storage.local.get([
    'sjConfig',
    'sjPlatforms',
    'sjQueuesByPlatform',
    'sjActivePlatformId',
    'sjCampaign',
    'sjPlatform',
    'sjItems',
    'sjKnown',
    'sjAutoRun',
    'sjRecorder',
    'sjReaddOverrides',
    'sjStartStepOverrides',
    'sjAiHumanOverrides',
    'sjSkipErrorsOverrides'
  ]);
  if (stored.sjConfig) {
    const merged = { ...DEFAULT_CONFIG, ...stored.sjConfig };
    if (
      DEFAULT_CONFIG.syncToken &&
      !DEFAULT_CONFIG.syncToken.startsWith('sj_demo_token') &&
      (!stored.sjConfig.syncToken || stored.sjConfig.syncToken.startsWith('sj_demo_token'))
    ) {
      merged.syncToken = DEFAULT_CONFIG.syncToken;
      merged.appUrl = DEFAULT_CONFIG.appUrl;
    }
    state.config = merged;
  }

  let recState = stored.sjRecorder || { active: false, steps: [] };
  if (recState.active && recState.tabId) {
    try {
      await chrome.tabs.get(recState.tabId);
    } catch {
      recState = { ...recState, active: false };
      await chrome.storage.local.set({ sjRecorder: recState });
    }
  }

  state.platforms = Array.isArray(stored.sjPlatforms) ? stored.sjPlatforms : [];
  state.queuesByPlatform = stored.sjQueuesByPlatform || {};
  const firstFallbackId = state.platforms[0]?.id || state.platforms[0]?.slug || Object.keys(state.queuesByPlatform)[0] || '';
  state.activePlatformId = stored.sjActivePlatformId || firstFallbackId;
  const activeSlice = state.queuesByPlatform[state.activePlatformId];
  const matchedPlatFromList = state.platforms.find(p => String(p.id || p.slug) === String(state.activePlatformId));

  state.campaign = activeSlice?.campaign || (state.activePlatformId ? null : stored.sjCampaign) || null;
  state.platform = matchedPlatFromList || activeSlice?.platform || stored.sjPlatform || null;
  state.items = activeSlice?.items || (state.campaign && Array.isArray(stored.sjItems) ? stored.sjItems : []);
  state.knownDomains = activeSlice?.knownDomains || (Array.isArray(stored.sjKnown) ? stored.sjKnown : []);
  state.autoRun = stored.sjAutoRun || { active: false, statusText: '' };
  state.recorder = recState;
  state.readdOverrides = stored.sjReaddOverrides || {};
  state.startStepOverrides = stored.sjStartStepOverrides || {};
  state.aiHumanOverrides = stored.sjAiHumanOverrides || {};
  state.skipErrorsOverrides = stored.sjSkipErrorsOverrides || {};

  document.getElementById('appUrlInput').value = state.config.appUrl || '';
  document.getElementById('syncTokenInput').value = state.config.syncToken || '';
  document.getElementById('browserProfileInput').value = state.config.browserProfile || 'Chrome Profile 1';
  document.getElementById('profileTag').textContent = state.config.browserProfile || 'Extension Bridge';
  if (state.platform) {
    document.getElementById('autoSaveCheck').checked = state.platform.autoSaveEnabled !== false;
    document.getElementById('delayInput').value = state.platform.delaySeconds || 4;
  }
  const readdEl = document.getElementById('allowReaddCheck');
  if (readdEl) {
    const pid = state.activePlatformId || '';
    if (typeof state.readdOverrides[pid] === 'boolean') {
      readdEl.checked = state.readdOverrides[pid];
    } else {
      readdEl.checked = (state.campaign?.duplicatePolicy || state.platform?.duplicatePolicy) === 'update_or_readd';
    }
  }
  const aiHumanEl = document.getElementById('aiHumanModeCheck');
  if (aiHumanEl) {
    const pid = state.activePlatformId || '';
    aiHumanEl.checked = state.aiHumanOverrides[pid] !== false;
  }
  const skipErrEl = document.getElementById('skipErrorsCheck');
  if (skipErrEl) {
    const pid = state.activePlatformId || '';
    skipErrEl.checked = state.skipErrorsOverrides[pid] !== false;
  }
  const startStepEl = document.getElementById('startStepSelect');
  if (startStepEl) {
    const pid = state.activePlatformId || '';
    startStepEl.value = state.startStepOverrides[pid] || 'auto';
  }
  if (state.autoRun?.statusText) {
    log(state.autoRun.statusText);
  }
  renderQueue();
}

async function applyBridgePayload(data) {
  if (!data) return false;
  let updated = false;
  if (Array.isArray(data.platforms)) {
    await chrome.runtime.sendMessage({ type: 'BRIDGE_PUSH_PLATFORMS', payload: data });
    updated = true;
  }
  if ((data.campaign && Array.isArray(data.items)) || data.replaceQueues) {
    await chrome.runtime.sendMessage({ type: 'BRIDGE_PUSH_QUEUE', payload: data });
    updated = true;
  }
  if (updated) {
    await hydrateFromStorage();
  }
  return updated;
}

async function pullFromOpenAppTab() {
  let foundAny = false;
  try {
    const allTabs = await chrome.tabs.query({});
    for (const t of allTabs) {
      if (!t.id || !t.url || !t.url.startsWith('http')) continue;
      try {
        const res = await chrome.tabs.sendMessage(t.id, { type: 'READ_WEB_QUEUE' });
        if (res && res.ok) {
          if (res.platformsPayload) {
            await applyBridgePayload(res.platformsPayload);
            foundAny = true;
          }
          if (res.payload && res.payload.campaign) {
            await applyBridgePayload(res.payload);
            foundAny = true;
          }
        }
      } catch {
        // Tab does not have SemitynJournal bridge data
      }
    }
  } catch {
    // Ignore tab query failure
  }
  return foundAny;
}

async function syncQueue(opts = {}) {
  if (!opts.silentIfLocalExists) {
    const tabLoaded = await pullFromOpenAppTab();
    if (tabLoaded) {
      document.getElementById('connStatus').textContent = 'Synced';
    }
  }

  const baseUrl = (state.config.appUrl || '').replace(/\\/+$/, '');
  const token = (state.config.syncToken || '').trim();
  if (!baseUrl || !token) {
    if (!state.campaign && getMergedPlatforms().length === 0) {
      log('Enter App URL and Sync Token in Sync & Browser tab.');
    }
    return;
  }
  document.getElementById('connStatus').textContent = 'Syncing...';
  try {
    const res = await fetch(baseUrl + '/api/extension/queue?token=' + encodeURIComponent(token));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sync failed');

    await applyBridgePayload({
      ...data,
      appUrl: baseUrl,
      syncToken: token,
      replaceQueues: true
    });
    await autoMatchActiveTabPlatform();

    const platCount = getMergedPlatforms().length;
    if (!data.campaign) {
      if (state.campaign && state.items.length > 0) {
        document.getElementById('connStatus').textContent = 'Synced';
      } else if (platCount > 0) {
        document.getElementById('connStatus').textContent = 'Platforms Ready';
        if (!opts.silentIfLocalExists) {
          log('Loaded ' + platCount + ' platform(s) from Platforms & Rules. Pick one & click "Record Steps (Add 1 Site)".');
        }
      } else {
        document.getElementById('connStatus').textContent = 'Connected';
        log('Connected. Add a platform in SemitynJournal -> Platforms & Rules or push a campaign.');
      }
      return;
    }

    document.getElementById('connStatus').textContent = 'Synced';
    log('Loaded ' + state.items.length + ' site(s) and ' + platCount + ' platform(s).');
  } catch (err) {
    if ((state.campaign && state.items.length > 0) || getMergedPlatforms().length > 0) {
      document.getElementById('connStatus').textContent = 'Local Ready';
      if (!opts.silentIfLocalExists) {
        log('Using browser-synced data (' + getMergedPlatforms().length + ' platform(s)).');
      }
    } else {
      document.getElementById('connStatus').textContent = 'Offline';
      log('Sync error: ' + err.message);
    }
  }
}

async function sendTabMessage(payload) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error('No active browser tab');
  try {
    return await chrome.tabs.sendMessage(tab.id, payload);
  } catch {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    return await chrome.tabs.sendMessage(tab.id, payload);
  }
}

async function scanCurrentTab() {
  try {
    const resp = await sendTabMessage({
      type: 'SCAN_DOMAINS',
      rowSelector: state.platform?.selectors?.existingDomainRow || ''
    });
    const found = Array.from(new Set((resp?.domains || []).map(normalizeDomain).filter(Boolean)));
    const baseUrl = (state.config.appUrl || '').replace(/\\/+$/, '');
    const token = (state.config.syncToken || '').trim();
    if (baseUrl && token && state.platform) {
      await fetch(baseUrl + '/api/extension/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-token': token },
        body: JSON.stringify({
          platformId: state.platform.id,
          domains: found,
          browserProfile: state.config.browserProfile
        })
      }).catch(() => {});
    }
    log('Scanned ' + found.length + ' existing domains on this tab.');
  } catch (err) {
    log('Scan failed: ' + err.message);
  }
}

async function loadLocalState() {
  await hydrateFromStorage();
  const pulledFromTab = await pullFromOpenAppTab();
  if (pulledFromTab) {
    document.getElementById('connStatus').textContent = 'Synced';
  }
  await autoMatchActiveTabPlatform();
  await syncQueue({ silentIfLocalExists: true });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.sjPlatforms || changes.sjQueuesByPlatform || changes.sjActivePlatformId || changes.sjAutoRun || changes.sjItems || changes.sjRecorder) {
    hydrateFromStorage();
  }
});

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});

async function handleSelectPlatform(pid) {
  if (!pid) return;
  await chrome.runtime.sendMessage({ type: 'SELECT_PLATFORM_QUEUE', platformId: pid });
  await hydrateFromStorage();
  log('Selected platform: ' + (state.platform?.name || pid) + '.');
}

document.getElementById('platformSelect').addEventListener('change', (e) => {
  handleSelectPlatform(e.target.value);
});

const recSelectEl = document.getElementById('recorderPlatformSelect');
if (recSelectEl) {
  recSelectEl.addEventListener('change', (e) => {
    handleSelectPlatform(e.target.value);
  });
}

document.getElementById('syncBtn').addEventListener('click', () => syncQueue());
document.getElementById('scanBtn').addEventListener('click', scanCurrentTab);

const allowReaddCheckEl = document.getElementById('allowReaddCheck');
if (allowReaddCheckEl) {
  allowReaddCheckEl.addEventListener('change', async () => {
    const pid = state.activePlatformId || 'default';
    const nextOverrides = { ...(state.readdOverrides || {}), [pid]: allowReaddCheckEl.checked };
    state.readdOverrides = nextOverrides;
    await chrome.storage.local.set({ sjReaddOverrides: nextOverrides });
    log((allowReaddCheckEl.checked ? 'Enabled' : 'Disabled') + ' Re-Add / Update even if already listed.');
  });
}

const startStepSelectEl = document.getElementById('startStepSelect');
if (startStepSelectEl) {
  startStepSelectEl.addEventListener('change', async () => {
    const pid = state.activePlatformId || 'default';
    const nextOverrides = { ...(state.startStepOverrides || {}), [pid]: startStepSelectEl.value };
    state.startStepOverrides = nextOverrides;
    await chrome.storage.local.set({ sjStartStepOverrides: nextOverrides });
    log('Start step mode set to: ' + startStepSelectEl.options[startStepSelectEl.selectedIndex].text);
  });
}

const aiHumanCheckEl = document.getElementById('aiHumanModeCheck');
if (aiHumanCheckEl) {
  aiHumanCheckEl.addEventListener('change', async () => {
    const pid = state.activePlatformId || 'default';
    const nextOverrides = { ...(state.aiHumanOverrides || {}), [pid]: aiHumanCheckEl.checked };
    state.aiHumanOverrides = nextOverrides;
    await chrome.storage.local.set({ sjAiHumanOverrides: nextOverrides });
    log('AI Human Mode ' + (aiHumanCheckEl.checked ? 'enabled (auto-understands any page).' : 'disabled (recorded/classic only).'));
  });
}

const skipErrorsCheckEl = document.getElementById('skipErrorsCheck');
if (skipErrorsCheckEl) {
  skipErrorsCheckEl.addEventListener('change', async () => {
    const pid = state.activePlatformId || 'default';
    const nextOverrides = { ...(state.skipErrorsOverrides || {}), [pid]: skipErrorsCheckEl.checked };
    state.skipErrorsOverrides = nextOverrides;
    await chrome.storage.local.set({ sjSkipErrorsOverrides: nextOverrides });
    log('Auto-skip errors ' + (skipErrorsCheckEl.checked ? 'enabled (queue continues on error).' : 'disabled (pauses on error).'));
  });
}

document.getElementById('fillOneBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !state.activePlatformId) {
    log('Sync a platform queue first.');
    return;
  }
  const autoSave = document.getElementById('autoSaveCheck').checked;
  const allowExisting = Boolean(document.getElementById('allowReaddCheck')?.checked);
  const startStepMode = document.getElementById('startStepSelect')?.value || 'auto';
  const aiHumanMode = document.getElementById('aiHumanModeCheck')?.checked !== false;
  const skipErrors = document.getElementById('skipErrorsCheck')?.checked !== false;
  await chrome.runtime.sendMessage({
    type: 'PROCESS_ONE_SITE',
    platformId: state.activePlatformId,
    tabId: tab.id,
    autoSave,
    allowExisting,
    startStepMode,
    aiHumanMode,
    skipErrors
  });
});

document.getElementById('startLoopBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !state.activePlatformId) {
    log('Sync a platform queue first.');
    return;
  }
  const delaySeconds = Math.max(1, Number(document.getElementById('delayInput').value) || 4);
  const autoSave = document.getElementById('autoSaveCheck').checked;
  const allowExisting = Boolean(document.getElementById('allowReaddCheck')?.checked);
  const startStepMode = document.getElementById('startStepSelect')?.value || 'auto';
  const aiHumanMode = document.getElementById('aiHumanModeCheck')?.checked !== false;
  const skipErrors = document.getElementById('skipErrorsCheck')?.checked !== false;
  await chrome.runtime.sendMessage({
    type: 'START_AUTO_LOOP',
    platformId: state.activePlatformId,
    tabId: tab.id,
    delaySeconds,
    autoSave,
    allowExisting,
    startStepMode,
    aiHumanMode,
    skipErrors
  });
});

document.getElementById('stopLoopBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'STOP_AUTO_LOOP' });
});

document.getElementById('recordStartBtn').addEventListener('click', async () => {
  try {
    const recPid = document.getElementById('recorderPlatformSelect')?.value || state.activePlatformId || '';
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      log('Open a browser tab first.');
      return;
    }
    const res = await chrome.runtime.sendMessage({
      type: 'START_RECORDING',
      tabId: tab.id,
      platformId: recPid
    });
    await hydrateFromStorage();
    if (res && res.ok) {
      log('Recording for ' + (res.recState?.platformName || 'Platform') + '! Add 1 site manually, then click "Stop & Save Steps".');
    } else {
      log(res?.error || 'Could not start recording. Open the platform Add Site page and reload.');
    }
  } catch (err) {
    log('Recorder error: ' + (err?.message || 'Reload extension or webpage and try again.'));
  }
});

document.getElementById('recordStopBtn').addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const res = await chrome.runtime.sendMessage({
      type: 'STOP_AND_SAVE_RECORDING',
      tabId: tab?.id || 0
    });
    await hydrateFromStorage();
    if (res && res.ok) {
      log(
        'Saved ' + res.stepCount + ' step(s) for ' + (res.platformName || 'platform') +
        (res.syncedToApp ? ' & synced to SemitynJournal!' : ' locally!')
      );
    } else {
      log(res?.error || 'Stopped recording.');
    }
  } catch (err) {
    log('Stop recorder error: ' + (err?.message || 'Unknown error'));
  }
});

document.getElementById('markDoneBtn').addEventListener('click', async () => {
  const next = state.items.find(i => i.status === 'pending' || i.status === 'failed');
  if (!next || !state.activePlatformId) {
    log('No pending site to mark.');
    return;
  }
  await chrome.runtime.sendMessage({
    type: 'MARK_ITEM_STATUS',
    platformId: state.activePlatformId,
    itemId: next.id,
    domain: next.domain,
    status: 'added',
    message: 'Confirmed manually via ' + state.config.browserProfile
  });
  log('Marked ' + next.domain + ' as Added.');
});

document.getElementById('saveConfigBtn').addEventListener('click', async () => {
  state.config.appUrl = document.getElementById('appUrlInput').value.trim();
  state.config.syncToken = document.getElementById('syncTokenInput').value.trim();
  state.config.browserProfile = document.getElementById('browserProfileInput').value.trim() || 'Chrome Profile 1';
  await chrome.storage.local.set({ sjConfig: state.config });
  document.getElementById('profileTag').textContent = state.config.browserProfile;
  log('Settings saved.');
});

document.getElementById('highlightBtn').addEventListener('click', async () => {
  try {
    const res = await sendTabMessage({ type: 'HIGHLIGHT_FIELDS', selectors: state.platform?.selectors || {} });
    log('Matched ' + (res?.matchedCount || 0) + ' form fields on active tab.');
  } catch (err) {
    log('Inspect error: ' + err.message);
  }
});

const aiInspectBtnEl = document.getElementById('aiInspectBtn');
if (aiInspectBtnEl) {
  aiInspectBtnEl.addEventListener('click', async () => {
    try {
      log('AI is reading this page like a human...');
      document.querySelector('.tab[data-tab="runner"]').click();
      const sampleSite = state.items.find(i => i.status === 'pending') || state.items[0] || null;
      const res = await sendTabMessage({
        type: 'AI_INSPECT_PAGE',
        platformName: state.platform?.name || '',
        site: sampleSite,
        autoSave: document.getElementById('autoSaveCheck')?.checked !== false
      });
      if (res && res.ok) {
        const d = res.decision || {};
        const actCount = Array.isArray(d.actions) ? d.actions.length : 0;
        log('AI [' + (d.stage || 'page') + (res.usedScreenshot ? ' + visual' : '') + ']: ' + (d.pageSummary || 'Analyzed') + ' (' + actCount + ' next action(s))');
      } else {
        log('AI Read error: ' + (res?.error || 'Could not inspect page'));
      }
    } catch (err) {
      log('AI Read error: ' + (err?.message || 'Reload webpage and try again'));
    }
  });
}

const clearCacheBtnEl = document.getElementById('clearCacheBtn');
if (clearCacheBtnEl) {
  clearCacheBtnEl.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'CLEAR_EXTENSION_QUEUE' });
    await hydrateFromStorage();
    log('Cleared local extension queue cache.');
  });
}

document.getElementById('loadBundleBtn').addEventListener('click', async () => {
  try {
    const parsed = JSON.parse(document.getElementById('bundleInput').value);
    await applyBridgePayload(parsed);
    document.querySelector('.tab[data-tab="runner"]').click();
    log('Offline bundle loaded (' + (parsed.items?.length || 0) + ' sites).');
  } catch (err) {
    log('Invalid JSON bundle: ' + err.message);
  }
});

loadLocalState();
`;

  const contentJs = `(function () {
  if (window.__semitynJournalLoaded) return;
  window.__semitynJournalLoaded = true;

  async function forwardPayloadToBackground(payload) {
    if (!payload || !payload.campaign || !Array.isArray(payload.items)) return;
    try {
      await chrome.runtime.sendMessage({ type: 'BRIDGE_PUSH_QUEUE', payload });
    } catch {
      // Fallback to direct storage if service worker is waking up
      try {
        const stored = await chrome.storage.local.get(['sjConfig']);
        await chrome.storage.local.set({
          sjConfig: {
            ...(stored.sjConfig || {}),
            ...(payload.appUrl ? { appUrl: String(payload.appUrl).replace(/\\/+$/, '') } : {}),
            ...(payload.syncToken ? { syncToken: String(payload.syncToken).trim() } : {})
          },
          sjCampaign: { ...payload.campaign, _pushedAt: payload.pushedAt || Date.now() },
          sjPlatform: payload.platform || null,
          sjItems: payload.items,
          sjKnown: Array.isArray(payload.knownDomains) ? payload.knownDomains : []
        });
      } catch {
        // Ignore storage errors
      }
    }
  }

  async function forwardPlatformsToBackground(payload) {
    if (!payload || !Array.isArray(payload.platforms)) return;
    try {
      await chrome.runtime.sendMessage({ type: 'BRIDGE_PUSH_PLATFORMS', payload });
    } catch {
      try {
        const stored = await chrome.storage.local.get(['sjConfig']);
        await chrome.storage.local.set({
          sjConfig: {
            ...(stored.sjConfig || {}),
            ...(payload.appUrl ? { appUrl: String(payload.appUrl).replace(/\\/+$/, '') } : {}),
            ...(payload.syncToken ? { syncToken: String(payload.syncToken).trim() } : {})
          },
          sjPlatforms: payload.platforms
        });
      } catch {}
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === 'SEMITYNJOURNAL_WEB' && event.data.type === 'PUSH_QUEUE') {
      forwardPayloadToBackground(event.data.payload).then(() => {
        window.postMessage(
          {
            source: 'SEMITYNJOURNAL_EXT',
            type: 'PUSH_QUEUE_ACK',
            count: event.data.payload?.items?.length || 0
          },
          '*'
        );
      });
    } else if (event.data.source === 'SEMITYNJOURNAL_WEB' && event.data.type === 'PUSH_PLATFORMS') {
      forwardPlatformsToBackground(event.data.payload);
    }
  });

  try {
    const rawQueue = window.localStorage.getItem('semitynjournal_bridge_queue');
    if (rawQueue) {
      const parsed = JSON.parse(rawQueue);
      if (parsed && parsed.campaign && Array.isArray(parsed.items)) {
        forwardPayloadToBackground(parsed);
      }
    }
    const rawPlatforms = window.localStorage.getItem('semitynjournal_bridge_platforms');
    if (rawPlatforms) {
      const parsedPlatforms = JSON.parse(rawPlatforms);
      if (parsedPlatforms && Array.isArray(parsedPlatforms.platforms)) {
        forwardPlatformsToBackground(parsedPlatforms);
      }
    }
  } catch {
    // Ignore localStorage access restrictions
  }

  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !el.disabled && el.type !== 'hidden';
  }

  function isSafeFormElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest('header, nav, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"], #__sj_recorder_bar, #__sj_floating_toast')) {
      return false;
    }
    const tag = (el.tagName || '').toLowerCase();
    const txt = (el.textContent || el.value || el.getAttribute('aria-label') || '').toLowerCase().trim();
    if (/\\b(log\\s*out|sign\\s*out|logout|signout|sign\\s*in|login|exit|delete\\s+account)\\b/i.test(txt)) {
      return false;
    }
    if (tag === 'a') {
      const href = (el.getAttribute('href') || '').toLowerCase();
      if (href && (href.includes('logout') || href.includes('signout') || href.includes('sign-out') || href.includes('/login'))) {
        return false;
      }
    }
    return true;
  }

  const DUPLICATE_SITE_REGEX = /\\b(?:already\\s+(?:exists?|added|listed|registered|submitted|published|claimed|present|verified|on\\s+(?:our|your|this)\\s+(?:platform|site|catalog|catalogue|list|account)|in\\s+(?:your|our|the)\\s+(?:account|catalog|catalogue|database|system|inventory|list|portfolio|websites?|sites?|marketplace))|has\\s+already\\s+been\\s+(?:added|taken|registered|submitted|listed|claimed|created|published)|(?:domain|website|site|url|listing)\\s+(?:already\\s+exists?|is\\s+already\\s+(?:added|listed|registered|in\\s+use|submitted|claimed|present|active|pending|in\\s+(?:your|our)\\s+(?:account|system|catalog|database))|already\\s+in\\s+(?:use|your\\s+account|our\\s+(?:system|catalog|database))|has\\s+already\\s+been\\s+(?:added|taken|registered|submitted|listed))|duplicate\\s+(?:domain|website|site|url|listing|entry)|you(?:'ve|\\s+have)?\\s+already\\s+(?:have|added|own|submitted|listed|registered)\\s+(?:this|the)\\s+(?:website|domain|site|url|listing)|you\\s+already\\s+(?:have|added|own)\\s+this|existing\\s+(?:website|domain|listing|site)\\s+(?:found|detected|in\\s+your\\s+account)|ya\\s+existe|ya\\s+est[aá]\\s+(?:registrada?|agregada?|a[nñ]adida?|listada?)|bereits\\s+(?:vorhanden|eingetragen|hinzugef[uü]gt|registriert)|existe\\s+d[eé]j[aà]|d[eé]j[aà]\\s+(?:ajout[eé]|enregistr[eé]|list[eé]))(?=$|[\\s.,;:!?()\\[\\]"'/-])/i;

  const DUPLICATE_FALSE_POSITIVE_REGEX = /\\b(?:already\\s+have\\s+an\\s+account|already\\s+(?:logged|signed)\\s+in|already\\s+a\\s+member|if\\s+(?:your|a|the)\\s+(?:website|site|domain)\\s+already|websites?\\s+that\\s+are\\s+already|domains?\\s+that\\s+are\\s+already|what\\s+if\\s+.*already|creating\\s+your\\s+(?:unique|own)\\s+offer|unique\\s+offering\\s+for\\s+it|you(?:'ll|\\s+will)\\s+be\\s+creating\\s+your\\s+(?:unique|own)\\s+offer|you\\s+can\\s+(?:still\\s+)?(?:create|add)\\s+your\\s+(?:own|unique)\\s+offer)\\b/i;

  function isDuplicateSiteMessage(text) {
    const t = String(text || '').replace(/\\s+/g, ' ').trim();
    if (!t || DUPLICATE_FALSE_POSITIVE_REGEX.test(t)) return false;
    return DUPLICATE_SITE_REGEX.test(t);
  }

  function extractDuplicateSnippet(text) {
    const t = String(text || '').replace(/\\s+/g, ' ').trim();
    if (!t) return '';
    const m = t.match(DUPLICATE_SITE_REGEX);
    if (!m) return t.slice(0, 120);
    const idx = Math.max(0, (m.index || 0) - 24);
    return t.slice(idx, idx + 120).trim();
  }

  function findVisibleDuplicatePrompt(domainClean) {
    // 1. Check alerts, toasts, snackbars, modals, and inline error/warning banners first
    const bannerNodes = Array.from(document.querySelectorAll(
      '[role="alert"], [role="status"], [data-sonner-toast], .Toastify__toast, .toast, .alert, .alert-danger, .alert-warning, .error, .field-error, .invalid-feedback, .is-invalid, .text-red-500, .text-red-600, .text-red-700, .text-amber-600, .text-amber-700, .text-orange-600, .text-danger, .text-warning, [aria-invalid="true"], [role="dialog"], .modal.show, .ant-message, .ant-notification, .el-message, .el-notification, .v-snack, .swal2-popup, .MuiAlert-root, .chakra-alert'
    )).filter(el => isVisible(el) && !el.closest('#__sj_floating_toast, #__sj_recorder_bar, header, nav, footer'));

    for (const el of bannerNodes) {
      const txt = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (txt.length >= 6 && txt.length <= 420 && isDuplicateSiteMessage(txt)) {
        return extractDuplicateSnippet(txt);
      }
    }

    // 2. Scan compact inline message nodes inside main/form (catches custom Tailwind/styled errors)
    const scope = document.querySelector('main, form, [role="dialog"], .modal.show') || document.body;
    if (scope) {
      const inlineNodes = Array.from(scope.querySelectorAll('p, span, div, li, small, h2, h3, h4'))
        .filter(el => {
          if (!isVisible(el) || el.closest('#__sj_floating_toast, #__sj_recorder_bar, header, nav, footer')) return false;
          if (el.children.length > 3) return false;
          return true;
        });
      for (const el of inlineNodes) {
        const txt = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
        if (txt.length >= 10 && txt.length <= 220 && isDuplicateSiteMessage(txt)) {
          return extractDuplicateSnippet(txt);
        }
      }
    }

    // 3. Domain-paired check for non-standard banners that mention the current domain alongside "already" / "exists" / "duplicate"
    const domLow = String(domainClean || '').toLowerCase().replace(/^https?:\\/\\//, '').replace(/^www\\./, '').split('/')[0];
    if (domLow && domLow.includes('.')) {
      for (const el of bannerNodes) {
        const txt = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
        const low = txt.toLowerCase();
        if (low.includes(domLow) && /\\b(already|exists?|duplicate|taken|listed)\\b/i.test(low) && !DUPLICATE_FALSE_POSITIVE_REGEX.test(low)) {
          return txt.slice(0, 120);
        }
      }
    }
    return '';
  }

  async function waitForDuplicatePrompt(domainClean, timeoutMs = 1200) {
    const start = Date.now();
    let hit = findVisibleDuplicatePrompt(domainClean);
    while (!hit && Date.now() - start < timeoutMs) {
      await waitMs(220);
      hit = findVisibleDuplicatePrompt(domainClean);
    }
    return hit;
  }

  function isLikelySearchOrCategoryInput(el, lbl) {
    if (!el) return false;
    const type = (el.getAttribute('type') || '').toLowerCase();
    const ph = (el.getAttribute('placeholder') || '').toLowerCase();
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    const name = (el.getAttribute('name') || '').toLowerCase();
    const id = (el.getAttribute('id') || '').toLowerCase();
    const ownText = [type, ph, aria, name, id].join(' ');
    if (type === 'search') return true;
    if (/\\b(search|filter|find)\\b|categor|niche|topic|tag/i.test(ownText) && !/domain|url|website/i.test(ownText)) {
      return true;
    }
    const cleanLbl = String(lbl || '').toLowerCase();
    if (/broad categor|specific niche|search categor|filter categor|select.*categor/i.test(cleanLbl) && !/website domain|root url|domain \\*|url \\*/i.test(cleanLbl)) {
      return true;
    }
    return false;
  }

  function findSectionHeadingText(el) {
    if (!el) return '';
    let cur = el.parentElement;
    for (let depth = 0; depth < 4 && cur && cur !== document.body; depth++) {
      const directTitle = Array.from(cur.children).find(ch => {
        if (ch.contains(el)) return false;
        const t = (ch.textContent || '').trim();
        return t.length > 0 && t.length < 90;
      });
      if (directTitle) {
        const heading = directTitle.querySelector('label, h2, h3, h4, strong, p, span') || directTitle;
        const t = (heading.textContent || '').trim();
        if (t && t.length < 90) return t;
      }
      cur = cur.parentElement;
    }
    return '';
  }

  function findLabelText(el) {
    const id = el.getAttribute('id');
    let txt = '';
    if (id) {
      try {
        const lbl = document.querySelector('label[for="' + CSS.escape(id) + '"]');
        if (lbl) txt += ' ' + lbl.textContent;
      } catch {
        // Ignore invalid selector id
      }
    }
    const parentLabel = el.closest('label');
    if (parentLabel) txt += ' ' + parentLabel.textContent;

    let cursor = el.parentElement;
    for (let depth = 0; depth < 3 && cursor && txt.trim().length === 0; depth++) {
      // Stop climbing if container wraps multiple distinct input fields (avoid grabbing unrelated outer card titles)
      const fieldCount = cursor.querySelectorAll('input:not([type="hidden"]), select, textarea').length;
      if (depth > 0 && fieldCount > 2) break;
      const nearLabel = cursor.querySelector('label, .label, .form-label, legend, strong, p, span');
      if (nearLabel && !nearLabel.contains(el) && (nearLabel.textContent || '').trim().length < 100) {
        txt += ' ' + nearLabel.textContent;
      }
      cursor = cursor.parentElement;
    }

    return [
      el.getAttribute('name') || '',
      el.getAttribute('id') || '',
      el.getAttribute('placeholder') || '',
      el.getAttribute('aria-label') || '',
      txt
    ].join(' ').toLowerCase();
  }

  function formatWholePrice(raw) {
    const cleaned = String(raw ?? '').replace(/[^0-9.-]/g, '');
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num <= 0) return '';
    return Math.round(num).toFixed(2);
  }

  function setNativeValue(el, value) {
    if (!el) return false;
    el.focus();
    const tag = el.tagName.toLowerCase();
    if (tag === 'select') {
      const target = String(value || '').toLowerCase().trim();
      const options = Array.from(el.options || []).filter(o => !o.disabled);
      const exact = options.find(o => o.text.toLowerCase().trim() === target || o.value.toLowerCase().trim() === target);
      const partial = exact || options.find(o => target && (o.text.toLowerCase().includes(target) || target.includes(o.text.toLowerCase())));
      if (partial) {
        const lastSel = el.value;
        const selSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
        if (selSetter) selSetter.call(el, partial.value);
        else el.value = partial.value;
        if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
          try { el._valueTracker.setValue(lastSel); } catch {}
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      }
      return false;
    }

    const nextStr = String(value ?? '');
    const lastVal = el.value;
    const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(el, nextStr);
    } else {
      el.value = nextStr;
    }
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
      try { el._valueTracker.setValue(lastVal); } catch {}
    }
    try { el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: nextStr, inputType: 'insertText' })); }
    catch { el.dispatchEvent(new Event('input', { bubbles: true })); }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  async function mainWorldSetValue(el, value, isNumber = false, forceReactChange = false) {
    if (!el) return { ok: false, error: 'no_el' };
    const tagId = 'sj_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
    el.setAttribute('data-sj-target', tagId);
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'MAIN_WORLD_SET_FIELD',
        tagId,
        value: String(value ?? ''),
        isNumber: Boolean(isNumber),
        forceReactChange: Boolean(forceReactChange)
      });
      if (resp) return resp;
    } catch (err) {
      try { el.removeAttribute('data-sj-target'); } catch {}
      return { ok: false, error: String(err?.message || 'msg_err') };
    }
    try { el.removeAttribute('data-sj-target'); } catch {}
    return { ok: false, error: 'no_resp' };
  }

  async function setNumberInputStrong(el, targetValue, options = {}) {
    if (!el) return false;
    const targetStr = String(targetValue ?? '').trim();
    const targetNum = Number(targetStr);
    const strictString = Boolean(options.strictString);
    const forceReactChange = options.forceReactChange !== false;
    const matches = () => {
      const cur = String(el.value ?? '').trim();
      if (strictString) return cur === targetStr;
      if (cur === targetStr) return true;
      const curNum = Number(cur);
      return Number.isFinite(targetNum) && Number.isFinite(curNum) && Math.abs(curNum - targetNum) < 0.0001 && !/\\.(?!00$)\\d+/.test(cur);
    };

    try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}

    // Attempt 1 (BEST): Execute in page MAIN world where React _valueTracker & __reactProps$ actually live!
    const mw = await mainWorldSetValue(el, targetStr, true, forceReactChange);
    await waitMs(120);
    if (mw && mw.ok && matches()) return true;

    // Attempt 2: direct native setter from isolated world
    try { el.focus(); } catch {}
    try { if (typeof el.select === 'function') el.select(); } catch {}
    setNativeValue(el, targetStr);
    await waitMs(100);
    if (matches()) return true;

    // Attempt 3: select-all + execCommand insertText (mimics Ctrl+A then typing digits)
    try {
      el.focus();
      if (typeof el.select === 'function') el.select();
      if (document.execCommand) {
        document.execCommand('selectAll', false, null);
        document.execCommand('insertText', false, targetStr);
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    } catch {}
    await waitMs(100);
    if (matches()) return true;

    // Attempt 4: stepUp / stepDown for stubborn <input type="number"> spinners (e.g. 3 -> 1)
    if (String(el.type || '').toLowerCase() === 'number' && Number.isFinite(targetNum)) {
      try {
        el.focus();
        let guard = 0;
        while (guard < 25) {
          const curNum = Number(String(el.value ?? '').trim());
          if (!Number.isFinite(curNum) || curNum === targetNum) break;
          if (curNum > targetNum && typeof el.stepDown === 'function') el.stepDown();
          else if (curNum < targetNum && typeof el.stepUp === 'function') el.stepUp();
          else break;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          guard += 1;
        }
        el.dispatchEvent(new Event('blur', { bubbles: true }));
      } catch {}
      await waitMs(80);
    }

    return matches();
  }

  function waitMs(ms) {
    const safeMs = Math.max(0, Number(ms) || 0);
    if (safeMs < 120) {
      return new Promise(r => setTimeout(r, safeMs));
    }
    // Route through MV3 background service worker so occluded/background windows never throttle timers
    // and every wait keeps the service worker awake continuously.
    return new Promise(resolve => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          clearTimeout(fallbackTimer);
          resolve();
        }
      };
      const fallbackTimer = setTimeout(done, safeMs + 2500);
      try {
        chrome.runtime.sendMessage({ type: 'SJ_WAIT', ms: safeMs }, () => {
          void chrome.runtime.lastError;
          done();
        });
      } catch {
        setTimeout(done, safeMs);
      }
    });
  }

  function showPageToast(text, isWarning) {
    try {
      let box = document.getElementById('__sj_floating_toast');
      if (!box) {
        box = document.createElement('div');
        box.id = '__sj_floating_toast';
        box.style.position = 'fixed';
        box.style.top = '16px';
        box.style.right = '16px';
        box.style.zIndex = '2147483647';
        box.style.padding = '10px 14px';
        box.style.borderRadius = '8px';
        box.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        box.style.fontSize = '12px';
        box.style.fontWeight = '600';
        box.style.boxShadow = '0 8px 24px rgba(15, 23, 42, 0.22)';
        box.style.maxWidth = '340px';
        box.style.lineHeight = '1.4';
        document.body.appendChild(box);
      }
      box.style.background = isWarning ? '#fef3c7' : '#0f172a';
      box.style.color = isWarning ? '#92400e' : '#f8fafc';
      box.style.border = isWarning ? '1px solid #f59e0b' : '1px solid #334155';
      box.textContent = 'SemitynJournal: ' + text;
      box.style.display = 'block';
      clearTimeout(window.__sjToastTimer);
      window.__sjToastTimer = setTimeout(() => {
        if (box) box.style.display = 'none';
      }, isWarning ? 9000 : 4500);
    } catch {
      // Ignore DOM overlay restrictions
    }
  }

  const SYNONYM_CLUSTERS = [
    ['blog', 'editorial', 'publication', 'content site', 'articles', 'general blog', 'publisher'],
    ['saas', 'software', 'web app', 'cloud', 'b2b software', 'app', 'digital tool', 'ai tools', 'tech product'],
    ['news', 'press', 'media', 'newspaper', 'digital press', 'journal', 'magazine'],
    ['tech', 'technology', 'it', 'information technology', 'computers', 'internet', 'software', 'ai', 'cybersecurity', 'gadgets', 'saas'],
    ['business', 'entrepreneurship', 'startup', 'startups', 'b2b', 'corporate', 'management', 'enterprise'],
    ['marketing', 'seo', 'digital marketing', 'advertising', 'social media', 'growth', 'ecommerce'],
    ['finance', 'banking', 'investing', 'fintech', 'accounting', 'insurance', 'money', 'economy'],
    ['health', 'medical', 'wellness', 'fitness', 'healthcare', 'nutrition', 'medicine', 'mental health'],
    ['lifestyle', 'home', 'garden', 'fashion', 'beauty', 'family', 'parenting', 'living'],
    ['travel', 'tourism', 'hospitality', 'hotels', 'vacation'],
    ['education', 'learning', 'edtech', 'career', 'jobs', 'study', 'science'],
    ['real estate', 'property', 'housing', 'architecture', 'construction'],
    ['auto', 'automotive', 'cars', 'vehicles', 'motors'],
    ['food', 'cooking', 'recipes', 'culinary', 'restaurants', 'beverage'],
    ['sports', 'gaming', 'esports', 'fitness', 'recreation'],
    ['crypto', 'blockchain', 'web3', 'defi', 'cryptocurrency'],
    ['general', 'all', 'multi', 'various', 'other', 'miscellaneous']
  ];

  function expandDesiredTerms(desiredValues) {
    const base = [];
    for (const v of desiredValues || []) {
      const clean = String(v || '').toLowerCase().trim();
      if (!clean) continue;
      base.push(clean);
      clean.split(/[,/|&]+/).map(x => x.trim()).filter(x => x.length >= 2).forEach(tok => base.push(tok));
    }
    const expanded = new Set(base);
    for (const term of base) {
      for (const cluster of SYNONYM_CLUSTERS) {
        if (cluster.some(c => term === c || term.includes(c) || c.includes(term))) {
          cluster.forEach(c => expanded.add(c));
        }
      }
    }
    return { primary: Array.from(new Set(base)), expanded: Array.from(expanded) };
  }

  function scoreOptionAgainstTerms(optionText, primaryTerms, expandedTerms) {
    const opt = String(optionText || '').toLowerCase().trim();
    if (!opt || /^(select|choose|pick|elegir|selecc|--)/i.test(opt)) return -1;
    let best = 0;
    for (const p of primaryTerms) {
      if (opt === p) return 100;
      if (opt.includes(p) || p.includes(opt)) best = Math.max(best, 80);
    }
    for (const e of expandedTerms) {
      if (opt === e) best = Math.max(best, 70);
      else if (opt.includes(e) || e.includes(opt)) best = Math.max(best, 52);
    }
    const optWords = opt.split(/[^a-z0-9]+/).filter(w => w.length >= 3);
    for (const w of optWords) {
      if (expandedTerms.some(t => t.includes(w) || w.includes(t))) best = Math.max(best, 38);
    }
    return best;
  }

  async function resolveBestOptionTexts(fieldName, optionTexts, desiredValues, site, platformId) {
    const { primary, expanded } = expandDesiredTerms(desiredValues);
    let bestText = '';
    let bestScore = 0;

    for (const optText of optionTexts) {
      const sc = scoreOptionAgainstTerms(optText, primary, expanded);
      if (sc > bestScore) {
        bestScore = sc;
        bestText = optText;
      }
    }

    if (bestScore >= 50 && bestText) {
      return [bestText];
    }

    if (optionTexts.length >= 2) {
      try {
        const aiRes = await chrome.runtime.sendMessage({
          type: 'MATCH_DROPDOWN_OPTIONS',
          platformId: platformId || 'default',
          fieldName,
          desiredValues,
          siteContext: {
            domain: site.domain || '',
            niche: site.niche || '',
            siteType: site.siteType || '',
            language: site.language || '',
            country: site.country || ''
          },
          availableOptions: optionTexts.slice(0, 150)
        });
        if (aiRes && Array.isArray(aiRes.bestMatches) && aiRes.bestMatches.length > 0) {
          return aiRes.bestMatches;
        }
      } catch {
        // Offline or background unavailable: fall through to local best score
      }
    }

    return bestScore > 0 && bestText ? [bestText] : [];
  }

  async function selectSmartOptionAsync(selectEl, fieldName, preferredValues, site, platformId, fallbackFirstValid) {
    if (!selectEl || selectEl.tagName.toLowerCase() !== 'select') return false;
    const opts = Array.from(selectEl.options || []).filter(o => !o.disabled && String(o.value || '').trim() !== '');
    if (opts.length === 0) return false;

    const optionTexts = opts.map(o => o.text.trim());
    const matches = await resolveBestOptionTexts(fieldName, optionTexts, preferredValues, site, platformId);

    for (const m of matches) {
      const mLower = String(m || '').toLowerCase().trim();
      const hit = opts.find(o => o.text.toLowerCase().trim() === mLower || o.value.toLowerCase().trim() === mLower) ||
        opts.find(o => mLower && (o.text.toLowerCase().includes(mLower) || mLower.includes(o.text.toLowerCase())));
      if (hit) {
        selectEl.value = hit.value;
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        selectEl.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      }
    }

    if (fallbackFirstValid) {
      const nonPlaceholder = opts.find(o => !/select|choose|elegir|selecc|--/i.test(o.text));
      if (nonPlaceholder) {
        selectEl.value = nonPlaceholder.value;
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        selectEl.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  function clickElementRealistic(el) {
    if (!el) return;
    try { el.scrollIntoView({ behavior: 'auto', block: 'center' }); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse' })); } catch {}
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    try { el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse' })); } catch {}
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    el.click();
  }

  function findVisibleDropdownOptions() {
    const selectors = [
      '[role="listbox"] [role="option"]',
      '[role="option"]',
      '.select2-results__option',
      '.ant-select-item-option',
      '[class*="react-select"][class*="option"]',
      '[class*="select__option"]',
      '.MuiAutocomplete-option',
      '.MuiMenuItem-root',
      '.dropdown-menu.show .dropdown-item',
      '[data-listbox] li',
      'ul[role="menu"] li',
      '.choices__list--dropdown .choices__item--selectable',
      '.vs__dropdown-option',
      '.ng-option'
    ];
    const found = [];
    const seen = new Set();
    for (const sel of selectors) {
      const els = Array.from(document.querySelectorAll(sel)).filter(isVisible);
      for (const el of els) {
        const txt = (el.textContent || '').trim();
        if (txt && txt.length < 120 && !seen.has(el)) {
          seen.add(el);
          found.push(el);
        }
      }
      if (found.length > 0) break;
    }
    return found;
  }

  function findDropdownSearchInput(triggerEl) {
    const localInput = triggerEl && triggerEl.tagName.toLowerCase() === 'input' ? triggerEl : null;
    if (localInput) return localInput;
    const inside = triggerEl?.querySelector?.('input[type="text"], input[type="search"], input:not([type])');
    if (inside && isVisible(inside)) return inside;
    const globalSearch = Array.from(
      document.querySelectorAll('.select2-search__field, [role="listbox"] input, .dropdown-menu.show input, [class*="select__input"] input, input[aria-autocomplete="list"]')
    ).find(isVisible);
    return globalSearch || null;
  }

  async function selectCustomOrSearchableDropdown(triggerEl, fieldName, desiredValues, site, platformId, fallbackFirst) {
    if (!triggerEl) return false;
    const tag = triggerEl.tagName.toLowerCase();
    if (tag === 'select') {
      return await selectSmartOptionAsync(triggerEl, fieldName, desiredValues, site, platformId, fallbackFirst);
    }

    clickElementRealistic(triggerEl);
    await waitMs(300);

    let optEls = findVisibleDropdownOptions();
    const searchInput = findDropdownSearchInput(triggerEl);

    if (searchInput && optEls.length === 0) {
      const firstToken = String(desiredValues?.[0] || '').split(/[,/|]+/)[0].trim();
      if (firstToken) {
        setNativeValue(searchInput, firstToken);
        await waitMs(400);
        optEls = findVisibleDropdownOptions();
      }
    }

    if (optEls.length > 0) {
      const optTexts = optEls.map(el => (el.textContent || '').trim());
      let matches = await resolveBestOptionTexts(fieldName, optTexts, desiredValues, site, platformId);

      if (matches.length === 0 && searchInput && searchInput.value) {
        setNativeValue(searchInput, '');
        await waitMs(350);
        optEls = findVisibleDropdownOptions();
        if (optEls.length > 0) {
          matches = await resolveBestOptionTexts(
            fieldName,
            optEls.map(el => (el.textContent || '').trim()),
            desiredValues,
            site,
            platformId
          );
        }
      }

      for (const m of matches) {
        const mLower = String(m || '').toLowerCase().trim();
        const hitEl = optEls.find(el => (el.textContent || '').toLowerCase().trim() === mLower) ||
          optEls.find(el => mLower && (el.textContent || '').toLowerCase().includes(mLower));
        if (hitEl) {
          clickElementRealistic(hitEl);
          await waitMs(220);
          return true;
        }
      }

      if (fallbackFirst && optEls[0]) {
        clickElementRealistic(optEls[0]);
        await waitMs(200);
        return true;
      }
    }

    if (tag === 'input' || tag === 'textarea') {
      setNativeValue(triggerEl, String(desiredValues?.[0] || ''));
      await waitMs(200);
      return true;
    }
    return false;
  }

  function inferSiteTypeValue(site, hint) {
    if (hint && hint.trim()) return hint.trim();
    if (site.siteType && site.siteType.trim()) return site.siteType.trim();
    const combined = ((site.niche || '') + ' ' + (site.domain || '') + ' ' + (site.editorialNotes || '')).toLowerCase();
    if (/\\bsaas\\b|software|b2b app|cloud tool|api platform/i.test(combined)) return 'SaaS';
    if (/\\bnews\\b|press|daily|times|tribune|gazette|journal/i.test(combined)) return 'News';
    if (/\\bmagazin/i.test(combined)) return 'Magazine';
    return 'Blog';
  }

  function isPillElementActive(el) {
    if (!el) return false;
    if (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true') {
      return true;
    }
    const cls = String(el.className || '').toLowerCase();
    if (/\\b(active|selected|is-active|is-selected)\\b/.test(cls)) return true;
    try {
      const bg = window.getComputedStyle(el).backgroundColor || '';
      // Non-white/non-transparent tinted fill (e.g. bg-blue-100 / bg-blue-500 / rgb(219, 234, 254))
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && bg !== 'rgb(255, 255, 255)' && bg !== 'rgb(248, 250, 252)' && bg !== 'rgb(249, 250, 251)') {
        const m = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
        if (m) {
          const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
          if (b - r >= 20 || r - b >= 20 || (r < 220 && g < 220 && b < 245)) return true;
        }
      }
    } catch {}
    return false;
  }

  function findPillGroupContainer(headingKeywords) {
    const headings = Array.from(document.querySelectorAll('label, h2, h3, h4, strong, p, div')).filter(el => {
      if (!isVisible(el) || !isSafeFormElement(el)) return false;
      const t = (el.textContent || '').toLowerCase().trim();
      return t.length > 0 && t.length < 90 && headingKeywords.some(kw => t.includes(kw));
    });
    for (const h of headings) {
      let cur = h.parentElement;
      for (let d = 0; d < 3 && cur && cur !== document.body; d++) {
        const btns = Array.from(cur.querySelectorAll('button, [role="button"], [role="radio"], [role="checkbox"]'))
          .filter(b => isVisible(b) && isSafeFormElement(b) && (b.textContent || '').trim().length > 0 && (b.textContent || '').trim().length < 50);
        if (btns.length >= 2) {
          return { container: cur, pills: btns };
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  async function selectSiteTypeOnPage(site, targetHint, platformId) {
    const desiredType = inferSiteTypeValue(site, targetHint);
    const desiredList = [desiredType, desiredType === 'SaaS' ? 'Software' : 'Blog', 'Editorial', 'Website'];

    const typeField = findField(
      targetHint,
      ['site type', 'website type', 'media type', 'typology', 'platform type', 'kind of site'],
      'select, [role="combobox"], [aria-haspopup="listbox"], .select2-selection, [class*="select__control"]'
    );
    if (typeField) {
      const ok = await selectCustomOrSearchableDropdown(typeField, 'siteType', desiredList, site, platformId, true);
      if (ok) return true;
    }

    // Scope clickable pill search strictly to Website Type container if available
    const group = findPillGroupContainer(['website type', 'site type', 'kind of website', 'typology', 'media type']);
    const clickables = group
      ? group.pills
      : Array.from(document.querySelectorAll('main button, form button, [role="radio"]'))
          .filter(el => isVisible(el) && isSafeFormElement(el) && (el.textContent || '').trim().length < 30);

    if (group && group.pills.some(isPillElementActive)) {
      return true;
    }

    const targetLower = desiredType.toLowerCase().trim();
    const exactBtn = clickables.find(el => (el.textContent || '').toLowerCase().trim() === targetLower);
    const fallbackBtn = exactBtn || clickables.find(el => {
      const txt = (el.textContent || '').toLowerCase().trim();
      return txt.length > 0 && txt.length < 30 && txt.includes(targetLower);
    });
    if (fallbackBtn) {
      if (!isPillElementActive(fallbackBtn)) {
        clickElementRealistic(fallbackBtn);
        await waitMs(220);
      }
      return true;
    }
    return false;
  }

  async function selectCategoryPillsOnPage(site, targetHint, platformId) {
    const hintStr = String(targetHint || '').trim();
    const isSpecificHeading = /broad|specific|categor|niche|topic/i.test(hintStr);
    const kws = isSpecificHeading
      ? [hintStr.toLowerCase(), 'broad categor', 'categor', 'niche', 'topic']
      : ['broad categor', 'general topics', 'categor', 'specific niche', 'niche'];
    const group = findPillGroupContainer(kws);
    if (!group || group.pills.length === 0) return false;

    if (group.pills.some(isPillElementActive)) {
      return true;
    }

    const pillTexts = group.pills.map(p => (p.textContent || '').trim());
    const desired = [site.niche || '', !isSpecificHeading ? hintStr : '', 'technology', 'business', 'general', 'news'].filter(Boolean);
    const matches = await resolveBestOptionTexts('category', pillTexts, desired, site, platformId);

    for (const m of matches) {
      const mLower = String(m || '').toLowerCase().trim();
      const hit = group.pills.find(p => (p.textContent || '').toLowerCase().trim() === mLower) ||
        group.pills.find(p => mLower && (p.textContent || '').toLowerCase().includes(mLower));
      if (hit) {
        clickElementRealistic(hit);
        await waitMs(220);
        return true;
      }
    }

    const generalPill = group.pills.find(p => /general|business|tech|news|blog/i.test(p.textContent || '')) || group.pills[0];
    if (generalPill) {
      clickElementRealistic(generalPill);
      await waitMs(220);
      return true;
    }
    return false;
  }

  function isStableCssSelector(selectorStr) {
    if (!selectorStr || typeof selectorStr !== 'string') return false;
    const s = selectorStr.trim();
    if (!s) return false;
    // Reject fragile positional paths like div > div:nth-of-type(2) > button
    if (/:nth-of-type|:nth-child/i.test(s)) return false;
    return /^(#|input\\[|select\\[|textarea\\[|button\\[|\\[data-testid|a\\[)/i.test(s);
  }

  function tryQuerySelector(selectorStr) {
    if (!selectorStr || typeof selectorStr !== 'string') return null;
    const trimmed = selectorStr.trim();
    if (!trimmed) return null;
    try {
      const el = document.querySelector(trimmed);
      if (el && isVisible(el) && isSafeFormElement(el)) return el;
    } catch {
      // Not a CSS selector (likely natural label text from AI step)
    }
    return null;
  }

  function findField(customSelector, keywords, allowedTags, opts) {
    const excludeSearch = Boolean(opts && opts.excludeSearch);
    const explicit = tryQuerySelector(customSelector);
    if (explicit) {
      if (!excludeSearch || !isLikelySearchOrCategoryInput(explicit, findLabelText(explicit))) {
        return explicit;
      }
    }
    const tagList = allowedTags || 'input, textarea, select, [role="combobox"], [aria-haspopup="listbox"]';
    const candidates = Array.from(document.querySelectorAll(tagList)).filter(el => {
      if (!isVisible(el) || !isSafeFormElement(el)) return false;
      if (excludeSearch && isLikelySearchOrCategoryInput(el, findLabelText(el))) return false;
      return true;
    });
    const kws = [...(customSelector && !isStableCssSelector(customSelector) ? [String(customSelector).toLowerCase()] : []), ...(keywords || [])];
    for (const kw of kws) {
      if (!kw) continue;
      const match = candidates.find(el => findLabelText(el).includes(kw));
      if (match) return match;
    }
    return null;
  }

  function findButtonByHint(selectorOrLabel, valueHint, allowSubmitFallback = true) {
    const hintText = String(valueHint || '').toLowerCase().trim();
    const rawTarget = String(selectorOrLabel || '').trim();

    if (rawTarget.startsWith('near_field:')) {
      const fieldKw = rawTarget.slice('near_field:'.length).toLowerCase();
      const nearInp = findField('', [fieldKw], 'input', { excludeSearch: true });
      if (nearInp && nearInp.parentElement) {
        const siblingBtn = Array.from(nearInp.parentElement.querySelectorAll('button, [role="button"]'))
          .find(b => isVisible(b) && isSafeFormElement(b));
        if (siblingBtn) return siblingBtn;
      }
      return null;
    }

    const explicit = tryQuerySelector(rawTarget);
    if (explicit) {
      const expTxt = (explicit.textContent || explicit.value || explicit.getAttribute('aria-label') || '').toLowerCase().trim();
      // Only trust fragile positional selectors if the button's text still matches expected hint
      if (isStableCssSelector(rawTarget) || !hintText || expTxt.includes(hintText) || hintText.includes(expTxt)) {
        return explicit;
      }
    }

    const buttons = Array.from(document.querySelectorAll('button, input[type="submit"], a.btn, [role="button"]'))
      .filter(b => isVisible(b) && isSafeFormElement(b));

    const searchHint = hintText || (!isStableCssSelector(rawTarget) && !rawTarget.includes('>') ? rawTarget.toLowerCase() : '');
    if (searchHint) {
      const exactMatch = buttons.find(b => (b.textContent || b.value || b.getAttribute('aria-label') || '').toLowerCase().trim() === searchHint);
      if (exactMatch) return exactMatch;
      const partialMatch = buttons.find(b => (b.textContent || b.value || b.getAttribute('aria-label') || '').toLowerCase().includes(searchHint));
      if (partialMatch) return partialMatch;
      if (!allowSubmitFallback) return null;
    }

    if (!allowSubmitFallback) return null;

    const submitKeywords = ['next', 'continue', 'save', 'submit', 'add site', 'add website', 'create', 'publish', 'continuar', 'guardar', 'finish'];
    for (const kw of submitKeywords) {
      const btn = buttons.find(b => {
        const t = (b.textContent || b.value || '').toLowerCase().trim();
        return t === kw || (t.length < 32 && t.includes(kw));
      });
      if (btn) return btn;
    }
    return buttons.find(b => b.type === 'submit') || null;
  }

  function clickToggleOrRadio(labelOrSelector, valueHint) {
    const explicit = tryQuerySelector(labelOrSelector);
    if (explicit) {
      clickElementRealistic(explicit);
      return true;
    }
    const targetTxt = String(valueHint || labelOrSelector || '').toLowerCase().trim();
    const clickables = Array.from(
      document.querySelectorAll('input[type="radio"], input[type="checkbox"], button[role="switch"], [role="radio"], label, button')
    ).filter(el => isVisible(el) && isSafeFormElement(el));

    for (const el of clickables) {
      const nearText = (el.textContent || findLabelText(el) || '').toLowerCase().trim();
      const box = el.closest('fieldset, .form-group, .mb-3, div');
      const boxTxt = (box ? box.textContent : '').toLowerCase();
      if (/casino|gambl|bet|cbd|adult|porn|crypto|forex/i.test(boxTxt)) continue;
      if (targetTxt && nearText.includes(targetTxt)) {
        clickElementRealistic(el);
        return true;
      }
    }
    return false;
  }

  async function triggerConditionalTogglesAndDropdowns(site, platformId) {
    const selects = Array.from(document.querySelectorAll('select')).filter(isVisible);
    for (const sEl of selects) {
      const lbl = findLabelText(sEl);
      if (/typolog|site type|media type|website type/i.test(lbl)) {
        const st = inferSiteTypeValue(site, '');
        await selectSmartOptionAsync(sEl, 'siteType', [st, 'blog', 'newspaper', 'magazine', 'digital', 'web'], site, platformId, true);
      } else if (/language|idioma|lang/i.test(lbl)) {
        await selectSmartOptionAsync(sEl, 'language', [site.language || 'English', 'english', 'en'], site, platformId, true);
      } else if (/country|país|pais|region/i.test(lbl)) {
        await selectSmartOptionAsync(sEl, 'country', [site.country || 'United States', 'global', 'international', 'united states', 'us'], site, platformId, true);
      } else if (/categor|niche|topic|thematic|temática/i.test(lbl)) {
        await selectSmartOptionAsync(sEl, 'category', [site.niche || 'General', 'general', 'news', 'business', 'technology'], site, platformId, true);
      } else if (/dofollow|follow|sponsored|accept|guest|link/i.test(lbl) && !/casino|cbd|adult|gambl|crypto|bet/i.test(lbl)) {
        const prefer = (site.linkType || 'Dofollow').toLowerCase();
        await selectSmartOptionAsync(sEl, 'linkType', [prefer, 'dofollow', 'do follow', 'yes', 'sí', 'true', '1'], site, platformId, false);
      }
    }

    const wantDofollow = String(site.linkType || 'Dofollow').toLowerCase() !== 'nofollow';
    const inputs = Array.from(document.querySelectorAll('input[type="radio"], input[type="checkbox"]')).filter(isVisible);
    for (const inp of inputs) {
      const groupEl = inp.closest('fieldset, .form-group, .mb-3, .mb-4, div');
      const groupTxt = (groupEl ? groupEl.textContent : findLabelText(inp)).toLowerCase();
      const selfTxt = findLabelText(inp);
      if (/casino|gambl|bet|cbd|cannabis|adult|porn|crypto|forex|dating|pharma|erotic/i.test(groupTxt)) continue;

      const isLinkOrSponsored = /dofollow|do follow|do-follow|follow link|sponsored|accept|guest post|link insertion|sell|publication/i.test(groupTxt);
      if (!isLinkOrSponsored) continue;

      if (inp.type === 'radio') {
        const wantsYes = wantDofollow ? /\\byes\\b|\\bsí\\b|\\bsi\\b|dofollow|do follow|accept/i.test(selfTxt) : /nofollow|\\bno\\b/i.test(selfTxt);
        if (wantsYes && !inp.checked) inp.click();
      } else if (inp.type === 'checkbox') {
        const isTermsOrConfirm = /dofollow|sponsored|accept|publish/i.test(selfTxt);
        if (isTermsOrConfirm && wantDofollow && !inp.checked) inp.click();
      }
    }

    const toggleBtns = Array.from(document.querySelectorAll('button[role="switch"], button[role="radio"], [role="radio"], label.btn')).filter(isVisible);
    for (const btn of toggleBtns) {
      const box = btn.closest('fieldset, .form-group, .mb-3, div');
      const boxTxt = (box ? box.textContent : '').toLowerCase();
      if (/casino|gambl|bet|cbd|adult|crypto/i.test(boxTxt)) continue;
      if (/dofollow|do follow|sponsored|follow link/i.test(boxTxt)) {
        const btnTxt = (btn.textContent || '').toLowerCase().trim();
        const isOffSwitch = btn.getAttribute('role') === 'switch' && btn.getAttribute('aria-checked') === 'false';
        const isYesOption = /^yes$|^sí$|^dofollow$/i.test(btnTxt) && btn.getAttribute('aria-checked') !== 'true';
        if (isOffSwitch || isYesOption) btn.click();
      }
    }
  }

  async function waitForField(customSelector, keywords, allowedTags, timeoutMs = 4500, opts = undefined) {
    const deadline = Date.now() + timeoutMs;
    let found = findField(customSelector, keywords, allowedTags, opts);
    while (!found && Date.now() < deadline) {
      await waitMs(220);
      found = findField(customSelector, keywords, allowedTags, opts);
    }
    return found;
  }

  function findVisibleFormValidationError() {
    const errNodes = Array.from(
      document.querySelectorAll('[aria-invalid="true"], .is-invalid, .invalid-feedback, .field-error, .text-red-500, .text-red-600, .text-danger, [role="alert"]')
    ).filter(el => isVisible(el) && isSafeFormElement(el));
    for (const el of errNodes) {
      const t = (el.textContent || '').trim();
      if (/please select|required|invalid|missing|at least one|error/i.test(t) || el.getAttribute('aria-invalid') === 'true') {
        return t || 'Required field missing';
      }
    }
    return '';
  }

  function detectWizardStage(sel) {
    const urlEl = findField(sel.urlInput, ['website domain', 'root url', 'example.com', 'domain', 'website', 'url'], 'input', { excludeSearch: true });
    const gpEl = findField(sel.gpPriceInput, ['guest post', 'article price', 'post price', 'price', 'precio', 'cost', 'tarifa'], 'input', { excludeSearch: true });
    const liEl = findField(sel.liPriceInput, ['link insertion', 'niche edit', 'insertion', 'link price'], 'input', { excludeSearch: true });
    const hasPrice = Boolean(gpEl || liEl);
    const hasNotes = Boolean(findField(sel.notesInput, ['note', 'guideline', 'requirement', 'description'], 'textarea', { excludeSearch: true }));
    const pageText = (document.querySelector('main, form, .container, body')?.innerText || '').slice(0, 1400).toLowerCase();
    const mentionsStep2 = /step\\s*2|offering\\s*details|add\\s*your\\s*offer|pricing\\s*details|tarifas|editorial\\s*guidelines|publication\\s*details/i.test(pageText);
    const alreadyExistsPrompt = Boolean(findVisibleDuplicatePrompt(''));
    const hasCatPills = Boolean(findPillGroupContainer(['website type', 'broad categor', 'general topics']));
    return {
      hasUrl: Boolean(urlEl),
      hasPrice,
      hasNotes,
      alreadyExistsPrompt,
      isStep2OrLater: !urlEl && (hasPrice || mentionsStep2 || (hasNotes && !hasCatPills))
    };
  }

  async function tryAdvanceIfExistingSite(allowExisting) {
    if (!allowExisting) return false;
    const buttons = Array.from(document.querySelectorAll('button, a.btn, [role="button"]'))
      .filter(b => isVisible(b) && isSafeFormElement(b));
    const proceedBtn = buttons.find(b => {
      const t = (b.textContent || b.value || '').toLowerCase().trim();
      return /^(continue|proceed|add\\s*offer|add\\s*offering|claim|update\\s*listing|go\\s*to\\s*step\\s*2|next\\s*step)$/i.test(t) ||
        /add\\s*your\\s*offering|continue\\s*anyway|re-?add|proceed\\s*to\\s*offering/i.test(t);
    });
    if (proceedBtn) {
      clickElementRealistic(proceedBtn);
      await waitMs(850);
      return true;
    }
    return false;
  }

  async function executeConfiguredSteps(steps, site, sel, autoSave, platformId, startStepIndex = 0, allowExisting = false, isAgainAdd = false) {
    let clickedSubmitInSteps = false;
    let blockedValidationError = '';
    let stepsExecuted = 0;
    const missedSteps = [];
    const STEP_1_ACTIONS = new Set(['select_site_type', 'select_niche', 'select_language', 'select_country']);

    for (let i = Math.max(0, startStepIndex); i < steps.length; i++) {
      const step = steps[i] || {};
      const action = step.action;
      const target = step.labelOrSelector || '';
      const hint = step.valueHint || '';

      if (action === 'wait') {
        await waitMs(Math.min(8000, Number(step.waitMs) || 600));
        stepsExecuted += 1;
        continue;
      }

      // Smart Wizard Skip: only skip Step 1 when Again-Add is active or platform unmistakably jumped to Step 2+
      const stageBefore = detectWizardStage(sel);
      if (stageBefore.isStep2OrLater && (isAgainAdd || startStepIndex > 0 || (action === 'fill_url' && !findField(target || sel.urlInput, ['website domain', 'root url', 'example.com', 'domain', 'website', 'url'], 'input', { excludeSearch: true })))) {
        if (action === 'fill_url' || STEP_1_ACTIONS.has(action)) {
          showPageToast('Step 2+ active — skipping "' + action + '"', false);
          stepsExecuted += 1;
          continue;
        }
        const isLastStepCheck = i === steps.length - 1;
        const looksLikeStep1NavBtn = action === 'click_button' && !isLastStepCheck && /next|continue|lookup|search|verify|check|continuar/i.test(target + ' ' + hint);
        if (looksLikeStep1NavBtn) {
          showPageToast('Step 2+ active — skipping "' + (hint || target) + '"', false);
          stepsExecuted += 1;
          continue;
        }
      }

      let stepSucceeded = false;
      for (let attempt = 1; attempt <= 2 && !stepSucceeded; attempt++) {
        if (attempt === 2) {
          await waitMs(700);
          showPageToast('Retrying Step ' + (i + 1) + '/' + steps.length + ' (' + action + ')...', false);
        }

        if (action === 'fill_url') {
          const el = await waitForField(target || sel.urlInput, ['website domain', 'root url', 'example.com', 'domain', 'website', 'url', 'site'], 'input', attempt === 1 ? 5000 : 6000, { excludeSearch: true });
          if (el) {
            try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}
            setNativeValue(el, site.url || ('https://' + site.domain));
            await waitMs(650);
            const dupAfterUrl = findVisibleDuplicatePrompt(site.domain || '');
            const stageAfterUrl = detectWizardStage(sel);
            if ((dupAfterUrl || stageAfterUrl.alreadyExistsPrompt) && !stageAfterUrl.isStep2OrLater) {
              if (!allowExisting) {
                return {
                  clickedSubmit: false,
                  alreadyExists: true,
                  alreadyExistsMessage: dupAfterUrl || 'Already added on platform',
                  blockedValidationError: '',
                  stepsExecuted: stepsExecuted + 1,
                  stepsTotal: Math.max(0, steps.length - Math.max(0, startStepIndex)),
                  missedSteps
                };
              }
              await tryAdvanceIfExistingSite(allowExisting);
            }
            stepSucceeded = true;
          }
        } else if (action === 'fill_gp_price') {
          const el = await waitForField(target || sel.gpPriceInput, ['guest post', 'article price', 'post price', 'price', 'precio'], 'input', attempt === 1 ? 5000 : 6000, { excludeSearch: true });
          if (el) {
            try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}
            if (Number(site.guestPostPrice) > 0) setNativeValue(el, formatWholePrice(site.guestPostPrice));
            stepSucceeded = true;
          }
        } else if (action === 'fill_li_price') {
          const el = await waitForField(target || sel.liPriceInput, ['link insertion', 'niche edit', 'insertion', 'link price'], 'input', attempt === 1 ? 5000 : 6000, { excludeSearch: true });
          if (el) {
            try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}
            if (Number(site.linkInsertionPrice) > 0) setNativeValue(el, formatWholePrice(site.linkInsertionPrice));
            stepSucceeded = true;
          }
        } else if (action === 'select_site_type') {
          await selectSiteTypeOnPage(site, hint || target, platformId);
          stepSucceeded = true;
        } else if (action === 'select_niche') {
          const pickedPill = await selectCategoryPillsOnPage(site, target || hint, platformId);
          if (pickedPill) {
            stepSucceeded = true;
          } else {
            const el = await waitForField(
              target || sel.nicheInput,
              ['niche', 'category', 'topic', 'categor', 'typology'],
              'select, [role="combobox"], [aria-haspopup="listbox"], .select2-selection, [class*="select__control"], .ant-select, input',
              5000
            );
            if (el) {
              await selectCustomOrSearchableDropdown(el, 'category', [site.niche || '', hint, 'general'], site, platformId, true);
              stepSucceeded = true;
            }
          }
        } else if (action === 'select_language') {
          const el = await waitForField(target || sel.languageInput, ['language', 'lang', 'idioma'], 'select, [role="combobox"], [aria-haspopup="listbox"], input', 5000);
          if (el) {
            await selectCustomOrSearchableDropdown(el, 'language', [site.language || 'English', hint, 'english'], site, platformId, true);
            stepSucceeded = true;
          }
        } else if (action === 'select_country') {
          const el = await waitForField(target, ['country', 'pais', 'geo', 'region'], 'select, [role="combobox"], [aria-haspopup="listbox"], input', 5000);
          if (el) {
            await selectCustomOrSearchableDropdown(el, 'country', [site.country || 'United States', hint, 'global'], site, platformId, true);
            stepSucceeded = true;
          }
        } else if (action === 'select_link_type') {
          const el = await waitForField(target, ['dofollow', 'link type', 'follow'], 'select, [role="combobox"], input', 4000);
          if (el && (el.tagName.toLowerCase() === 'select' || el.getAttribute('role') === 'combobox')) {
            await selectCustomOrSearchableDropdown(el, 'linkType', [site.linkType || 'Dofollow', hint, 'dofollow', 'yes'], site, platformId, false);
            stepSucceeded = true;
          } else {
            clickToggleOrRadio(target, hint || site.linkType || 'yes');
            stepSucceeded = true;
          }
        } else if (action === 'fill_notes') {
          const el = await waitForField(target || sel.notesInput, ['note', 'guideline', 'requirement', 'description'], 'textarea, input', 4500, { excludeSearch: true });
          if (el) {
            if (site.editorialNotes || hint) setNativeValue(el, site.editorialNotes || hint);
            stepSucceeded = true;
          }
        } else if (action === 'click_toggle_or_radio') {
          clickToggleOrRadio(target, hint);
          stepSucceeded = true;
        } else if (action === 'click_button') {
          const isLastStep = i === steps.length - 1;
          const looksLikeFinalSave = /save|submit|finish|publish|create|guardar|add site|add website|confirm|done/i.test(target + ' ' + hint);
          if (isLastStep && looksLikeFinalSave && !autoSave) {
            stepSucceeded = true;
            break;
          }
          if (!isLastStep && /next|continue|continuar/i.test(target + ' ' + hint)) {
            await selectSiteTypeOnPage(site, '', platformId);
            await selectCategoryPillsOnPage(site, '', platformId);
          }
          const btn = findButtonByHint(target || hint || sel.submitButton, hint, isLastStep);
          if (btn) {
            try { btn.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}
            if (!isLastStep) {
              try {
                await chrome.runtime.sendMessage({
                  type: 'SJ_STEP_CHECKPOINT',
                  itemId: site.id || '',
                  nextStepIndex: i + 1,
                });
              } catch {}
            }
            clickElementRealistic(btn);
            stepSucceeded = true;
            if (looksLikeFinalSave && isLastStep) {
              clickedSubmitInSteps = true;
              await waitMs(1200);
              const dupAfterSave = findVisibleDuplicatePrompt(site.domain || '');
              if (dupAfterSave && !allowExisting) {
                return {
                  clickedSubmit: false,
                  alreadyExists: true,
                  alreadyExistsMessage: dupAfterSave,
                  blockedValidationError: '',
                  stepsExecuted: stepsExecuted + 1,
                  stepsTotal: Math.max(0, steps.length - Math.max(0, startStepIndex)),
                  missedSteps
                };
              }
            } else {
              await waitMs(1100);
              try {
                await chrome.runtime.sendMessage({ type: 'SJ_CLEAR_CHECKPOINT' });
              } catch {}
              const dupAfterClick = findVisibleDuplicatePrompt(site.domain || '');
              const stageAfterClick = detectWizardStage(sel);
              if ((dupAfterClick || stageAfterClick.alreadyExistsPrompt) && !stageAfterClick.isStep2OrLater) {
                if (!allowExisting) {
                  return {
                    clickedSubmit: false,
                    alreadyExists: true,
                    alreadyExistsMessage: dupAfterClick || 'Already added on platform',
                    blockedValidationError: '',
                    stepsExecuted: stepsExecuted + 1,
                    stepsTotal: Math.max(0, steps.length - Math.max(0, startStepIndex)),
                    missedSteps
                  };
                }
                await tryAdvanceIfExistingSite(allowExisting);
              }
              const vErr = findVisibleFormValidationError();
              if (vErr && isDuplicateSiteMessage(vErr) && !allowExisting) {
                return {
                  clickedSubmit: false,
                  alreadyExists: true,
                  alreadyExistsMessage: extractDuplicateSnippet(vErr),
                  blockedValidationError: '',
                  stepsExecuted: stepsExecuted + 1,
                  stepsTotal: Math.max(0, steps.length - Math.max(0, startStepIndex)),
                  missedSteps
                };
              }
              if (vErr && !stageAfterClick.isStep2OrLater) {
                blockedValidationError = vErr;
                break;
              }
            }
          }
        }
      }

      if (stepSucceeded) {
        stepsExecuted += 1;
      } else {
        missedSteps.push('Step ' + (i + 1) + ' (' + action + ')');
      }

      if (blockedValidationError) break;

      if (step.waitMs && Number(step.waitMs) > 0) {
        await waitMs(Math.min(8000, Number(step.waitMs)));
      } else {
        await waitMs(300);
      }
    }

    if (!blockedValidationError && missedSteps.length > 0) {
      const hasCriticalMiss = missedSteps.some(m => /fill_url|fill_gp_price|fill_li_price/.test(m));
      if (hasCriticalMiss && !clickedSubmitInSteps) {
        blockedValidationError = 'Missed ' + missedSteps.join(', ');
      }
    }

    return {
      clickedSubmit: clickedSubmitInSteps,
      blockedValidationError,
      stepsExecuted,
      stepsTotal: Math.max(0, steps.length - Math.max(0, startStepIndex)),
      missedSteps
    };
  }

  function extractDomains(rowSelector) {
    const domains = new Set();
    const domainRegex = /\\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:com|net|org|io|co|uk|de|es|fr|it|ca|au|in|pk|info|biz|tech|ai|news|blog|online|site|me|us|eu)\\b/gi;
    const scope = rowSelector && rowSelector.trim()
      ? Array.from(document.querySelectorAll(rowSelector.trim()))
      : Array.from(document.querySelectorAll('table tbody tr, [data-domain], .site-row, .portal-item, main a'));

    const targets = scope.length > 0 ? scope : [document.body];
    targets.forEach(node => {
      const text = (node.textContent || '') + ' ' + (node.getAttribute?.('href') || '');
      const matches = text.match(domainRegex) || [];
      matches.forEach(m => {
        const clean = m.toLowerCase().replace(/^www\\./, '');
        if (!clean.includes('adsy.com') && !clean.includes('growwer.com') && !clean.includes('linkio.com') && !clean.includes('whitepress.')) {
          domains.add(clean);
        }
      });
    });
    return Array.from(domains);
  }

  // === 1-Click Step Recorder Engine ===
  let isRecordingSteps = false;
  let lastDropdownContext = '';
  let lastRecStepCount = 0;
  let lastRecActionLabel = '';
  const recentRecordedMap = new Map();

  function buildUniqueSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    const id = el.getAttribute('id');
    if (id && !/^(:|[0-9]|react-|mui-|radix-|headlessui-|rc_select)/i.test(id) && id.length < 50) {
      return '#' + CSS.escape(id);
    }
    const name = el.getAttribute('name');
    const tag = el.tagName.toLowerCase();
    if (name && name.length < 60) {
      return tag + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
    }
    const testId = el.getAttribute('data-testid');
    if (testId) {
      return tag + '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
    }
    const placeholder = el.getAttribute('placeholder');
    if (placeholder && placeholder.length < 50) {
      return tag + '[placeholder="' + placeholder.replace(/"/g, '\\\\"') + '"]';
    }
    const aria = el.getAttribute('aria-label');
    if (aria && aria.length < 50) {
      return tag + '[aria-label="' + aria.replace(/"/g, '\\\\"') + '"]';
    }

    const parts = [];
    let cur = el;
    for (let depth = 0; cur && cur.nodeType === 1 && depth < 4 && cur !== document.body; depth++) {
      let part = cur.tagName.toLowerCase();
      if (cur.id && !/^(:|[0-9])/i.test(cur.id)) {
        parts.unshift('#' + CSS.escape(cur.id));
        break;
      }
      const parent = cur.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(c => c.tagName === cur.tagName);
        if (siblings.length > 1) {
          part += ':nth-of-type(' + (siblings.indexOf(cur) + 1) + ')';
        }
      }
      parts.unshift(part);
      cur = parent;
    }
    return parts.join(' > ').slice(0, 280);
  }

  function renderRecorderBar(active, stepCount, lastAction) {
    lastRecStepCount = typeof stepCount === 'number' ? stepCount : lastRecStepCount;
    if (lastAction) lastRecActionLabel = String(lastAction);
    let bar = document.getElementById('__sj_recorder_bar');
    if (!active) {
      if (bar) bar.remove();
      return;
    }
    if (!bar && document.body) {
      bar = document.createElement('div');
      bar.id = '__sj_recorder_bar';
      bar.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;background:#0f172a;color:#fff;padding:10px 14px;border-radius:10px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:12px;font-weight:600;display:flex;align-items:center;gap:10px;box-shadow:0 10px 28px rgba(15,23,42,.35);border:1px solid #ef4444;';
      const dot = document.createElement('span');
      dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#ef4444;display:inline-block;';
      const txt = document.createElement('span');
      txt.id = '__sj_rec_text';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.textContent = 'Stop & Save Steps';
      saveBtn.style.cssText = 'background:#16a34a;color:#fff;border:none;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;';
      saveBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        isRecordingSteps = false;
        renderRecorderBar(false, 0);
        chrome.runtime.sendMessage({ type: 'STOP_AND_SAVE_RECORDING' }).then((res) => {
          showPageToast('Saved ' + (res?.stepCount || 0) + ' step(s) permanently! Ready for Start Auto.', false);
        }).catch(() => {});
      });
      bar.appendChild(dot);
      bar.appendChild(txt);
      bar.appendChild(saveBtn);
      document.body.appendChild(bar);
    }
    const txtEl = document.getElementById('__sj_rec_text');
    if (txtEl) {
      txtEl.textContent = 'REC (' + (lastRecStepCount || 0) + '/20)' + (lastRecActionLabel ? ' · Last: ' + lastRecActionLabel : ' — Add 1 website & Save');
    }
  }

  // Hydrate recorder bar immediately if user navigated between wizard pages
  try {
    chrome.storage.local.get(['sjRecorder'], (res) => {
      const rec = res && res.sjRecorder;
      if (rec && rec.active) {
        isRecordingSteps = true;
        renderRecorderBar(true, Array.isArray(rec.steps) ? rec.steps.length : 0);
      }
    });
  } catch {}

  setInterval(() => {
    if (isRecordingSteps && document.body && !document.getElementById('__sj_recorder_bar')) {
      renderRecorderBar(true, lastRecStepCount);
    }
  }, 1000);

  function pushRecordedStep(action, labelOrSelector, valueHint, selectorKey, selectorVal) {
    if (!isRecordingSteps || !labelOrSelector) return;
    const dedupKey = action + '::' + String(labelOrSelector).slice(0, 120);
    const prevRec = recentRecordedMap.get(dedupKey);
    const now = Date.now();
    if (prevRec && prevRec.val === (valueHint || '') && now - prevRec.ts < 1000) return;
    recentRecordedMap.set(dedupKey, { val: valueHint || '', ts: now });
    renderRecorderBar(true, lastRecStepCount, action);
    chrome.runtime.sendMessage({
      type: 'RECORDER_STEP_CAPTURED',
      step: { action, labelOrSelector, valueHint: valueHint || '', waitMs: 450 },
      selectorKey: selectorKey || '',
      selectorVal: selectorVal || ''
    }).catch(() => {});
  }

  function isDropdownSearchInput(el) {
    if (!el || el.tagName?.toLowerCase() !== 'input') return false;
    return Boolean(
      el.closest('[role="listbox"], .select2-search, .ant-select-selection-search, [class*="select__input"]') ||
      el.matches('.select2-search__field, input[aria-autocomplete="list"], input[type="search"]')
    );
  }

  function recordFieldElementChange(el) {
    if (!el || !isSafeFormElement(el)) return;
    if (isDropdownSearchInput(el)) return;
    const tag = (el.tagName || '').toLowerCase();
    const lbl = findLabelText(el);
    if (tag === 'input' && isLikelySearchOrCategoryInput(el, lbl)) return;

    const sel = buildUniqueSelector(el);
    const stableSel = isStableCssSelector(sel) ? sel : '';
    const val = String(el.value || '').trim();

    if (tag === 'select') {
      const chosenText = el.options?.[el.selectedIndex]?.text || val;
      if (/typolog|site type|media type|website type/i.test(lbl)) {
        pushRecordedStep('select_site_type', stableSel || lbl, chosenText);
      } else if (/language|idioma|lang/i.test(lbl)) {
        pushRecordedStep('select_language', stableSel || lbl, chosenText, 'languageInput', stableSel);
      } else if (/country|pais|país|region|geo/i.test(lbl)) {
        pushRecordedStep('select_country', stableSel || lbl, chosenText);
      } else if (/dofollow|link type|sponsored|follow/i.test(lbl)) {
        pushRecordedStep('select_link_type', stableSel || lbl, chosenText);
      } else {
        pushRecordedStep('select_niche', stableSel || lbl, chosenText, 'nicheInput', stableSel);
      }
      return;
    }

    if ((tag === 'input' || tag === 'textarea') && el.type !== 'radio' && el.type !== 'checkbox' && el.type !== 'submit' && el.type !== 'button') {
      if (!val) return;
      if (/insertion|niche edit|link addition|li price/i.test(lbl)) {
        pushRecordedStep('fill_li_price', stableSel || lbl, val, 'liPriceInput', stableSel);
      } else if (/price|precio|cost|tarifa|fee|guest post|article|post/i.test(lbl) || (el.type === 'number' && Number(val) > 0 && !/url|domain/i.test(lbl))) {
        pushRecordedStep('fill_gp_price', stableSel || lbl, val, 'gpPriceInput', stableSel);
      } else if (/domain|root url|website url|site url|url|portal/i.test(lbl) || /^https?:\\/\\/|\\.[a-z]{2,}$/i.test(val)) {
        pushRecordedStep('fill_url', stableSel || 'Website Domain', '', 'urlInput', stableSel);
      } else if (/note|guideline|requirement|description|observ|rule/i.test(lbl) || tag === 'textarea') {
        pushRecordedStep('fill_notes', stableSel || lbl, '', 'notesInput', stableSel);
      } else if (/categor|niche|topic/i.test(lbl)) {
        pushRecordedStep('select_niche', stableSel || lbl, val, 'nicheInput', stableSel);
      } else if (/language|lang/i.test(lbl)) {
        pushRecordedStep('select_language', stableSel || lbl, val, 'languageInput', stableSel);
      } else if (/country|pais/i.test(lbl)) {
        pushRecordedStep('select_country', stableSel || lbl, val);
      }
    }
  }

  document.addEventListener('change', (e) => {
    if (!isRecordingSteps) return;
    recordFieldElementChange(e.target);
  }, true);

  document.addEventListener('blur', (e) => {
    if (!isRecordingSteps) return;
    recordFieldElementChange(e.target);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (!isRecordingSteps || e.key !== 'Enter') return;
    recordFieldElementChange(e.target);
  }, true);

  document.addEventListener('click', (e) => {
    if (!isRecordingSteps) return;
    const rawTarget = e.target;
    if (!rawTarget || !isSafeFormElement(rawTarget)) return;

    const optEl = rawTarget.closest('[role="option"], .select2-results__option, .ant-select-item-option, [class*="select__option"], .MuiAutocomplete-option, .MuiMenuItem-root, .dropdown-menu.show .dropdown-item, [data-listbox] li, ul[role="menu"] li, .choices__item--selectable, .vs__dropdown-option, .ng-option');
    if (optEl) {
      const optTxt = (optEl.textContent || '').trim().slice(0, 80);
      if (optTxt) {
        const ctx = lastDropdownContext || '';
        if (/typolog|site type|media type/i.test(ctx)) {
          pushRecordedStep('select_site_type', ctx, optTxt);
        } else if (/language|idioma|lang/i.test(ctx)) {
          pushRecordedStep('select_language', ctx, optTxt);
        } else if (/country|pais|geo/i.test(ctx)) {
          pushRecordedStep('select_country', ctx, optTxt);
        } else {
          pushRecordedStep('select_niche', ctx || 'Category', optTxt);
        }
      }
      return;
    }

    const comboTrigger = rawTarget.closest('[role="combobox"], [aria-haspopup="listbox"], .select2-selection, [class*="select__control"], .ant-select, .vs__dropdown-toggle, .ng-select-container');
    if (comboTrigger) {
      lastDropdownContext = buildUniqueSelector(comboTrigger) || findLabelText(comboTrigger) || 'Category';
      return;
    }

    const radioOrSwitch = rawTarget.closest('input[type="radio"], input[type="checkbox"], button[role="switch"], [role="radio"]');
    if (radioOrSwitch && isSafeFormElement(radioOrSwitch)) {
      const lbl = findLabelText(radioOrSwitch);
      const sel = buildUniqueSelector(radioOrSwitch);
      const hint = (radioOrSwitch.textContent || lbl || 'Yes').trim().slice(0, 60);
      pushRecordedStep('click_toggle_or_radio', (isStableCssSelector(sel) ? sel : hint), hint);
      return;
    }

    const btn = rawTarget.closest('button, input[type="submit"], a.btn, [role="button"]');
    if (btn && isSafeFormElement(btn)) {
      const activeEl = document.activeElement;
      if (activeEl && activeEl !== btn && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        recordFieldElementChange(activeEl);
      }
      const txt = (btn.textContent || btn.value || btn.getAttribute('aria-label') || '').trim().slice(0, 60);
      const sectionHeading = findSectionHeadingText(btn);
      const sel = buildUniqueSelector(btn);
      const stableSel = isStableCssSelector(sel) ? sel : '';

      // Handle icon-only button next to a known input (e.g. Domain Lookup magnifying glass icon)
      if (!txt) {
        const nearInp = btn.parentElement?.querySelector('input:not([type="hidden"])');
        if (nearInp) {
          const inpLbl = findLabelText(nearInp);
          if (/domain|url|website/i.test(inpLbl)) {
            pushRecordedStep('click_button', stableSel || 'near_field:Website Domain', 'Lookup');
          }
        }
        return;
      }

      if (/website type|site type|kind of website|typology|media type/i.test(sectionHeading) || /^(blog|saas|news|magazine|editorial|software|agency|community|corporate|directory|e-commerce|educational|non-profit|reviews|service)$/i.test(txt)) {
        pushRecordedStep('select_site_type', 'Website Type', txt);
      } else if (/broad categor|specific niche|categor|niche|topic/i.test(sectionHeading)) {
        pushRecordedStep('select_niche', sectionHeading || 'Broad Categories', txt);
      } else if (/language|idioma/i.test(sectionHeading)) {
        pushRecordedStep('select_language', sectionHeading || 'Language', txt);
      } else if (/country|pais/i.test(sectionHeading)) {
        pushRecordedStep('select_country', sectionHeading || 'Country', txt);
      } else if (/next|continue|save|submit|create|publish|finish|add site|add website|guardar|continuar|confirm|done|offering/i.test(txt)) {
        const isFinal = /save|submit|create|publish|finish|guardar|add site|add website|confirm|done/i.test(txt);
        pushRecordedStep('click_button', stableSel || txt, txt, isFinal ? 'submitButton' : '', stableSel || txt);
      }
    }
  }, true);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'SET_RECORDER_STATE') {
      isRecordingSteps = Boolean(msg.active);
      renderRecorderBar(isRecordingSteps, Number(msg.stepCount) || 0, msg.lastAction || '');
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'READ_WEB_QUEUE') {
      let payload = null;
      let platformsPayload = null;
      try {
        const raw = window.localStorage.getItem('semitynjournal_bridge_queue');
        if (raw) payload = JSON.parse(raw);
      } catch {}
      try {
        const rawP = window.localStorage.getItem('semitynjournal_bridge_platforms');
        if (rawP) platformsPayload = JSON.parse(rawP);
      } catch {}
      const ok = Boolean((payload && payload.campaign) || (platformsPayload && Array.isArray(platformsPayload.platforms)));
      sendResponse({ ok, payload, platformsPayload });
      return true;
    }

    if (msg.type === 'HAS_FORM_INPUTS') {
      const inputs = Array.from(document.querySelectorAll('form input, main input, form select, main select, form textarea'))
        .filter(el => isVisible(el) && isSafeFormElement(el));
      sendResponse({ ok: true, hasForm: inputs.length > 0 });
      return true;
    }

    if (msg.type === 'SCAN_DOMAINS') {
      sendResponse({ ok: true, domains: extractDomains(msg.rowSelector) });
      return true;
    }

    if (msg.type === 'HIGHLIGHT_FIELDS') {
      const sel = msg.selectors || {};
      const fields = [
        findField(sel.urlInput, ['website domain', 'root url', 'example.com', 'domain', 'website', 'url', 'site'], 'input', { excludeSearch: true }),
        findField(sel.gpPriceInput, ['guest post', 'article price', 'post price', 'price', 'precio'], 'input', { excludeSearch: true }),
        findField(sel.liPriceInput, ['link insertion', 'niche edit', 'insertion'], 'input', { excludeSearch: true }),
        findField(sel.nicheInput, ['niche', 'category', 'topic', 'categor', 'typology'], 'input, select, [role="combobox"]'),
        findField(sel.languageInput, ['language', 'lang', 'idioma'], 'input, select, [role="combobox"]'),
        findField(sel.notesInput, ['note', 'guideline', 'requirement', 'description'], 'textarea, input', { excludeSearch: true }),
        findButtonByHint(sel.submitButton)
      ].filter(Boolean);

      fields.forEach(el => {
        el.style.outline = '2px solid #1d4ed8';
        el.style.outlineOffset = '2px';
      });
      sendResponse({ ok: true, matchedCount: fields.length });
      return true;
    }

    if (msg.type === 'AI_INSPECT_PAGE') {
      (async () => {
        try {
          const snap = capturePageSnapshot();
          const resp = await chrome.runtime.sendMessage({
            type: 'AI_DECIDE_PAGE',
            platformName: msg.platformName || '',
            ...snap,
            site: msg.site || null,
            autoSave: msg.autoSave !== false,
            mode: 'inspect',
            includeScreenshot: true
          });
          sendResponse(resp || { ok: false, error: 'No response from AI background worker' });
        } catch (err) {
          sendResponse({ ok: false, error: err?.message || 'AI inspect failed' });
        }
      })();
      return true;
    }

    if (msg.type === 'FILL_SITE') {
      (async () => {
        const site = msg.site || {};
        const sel = msg.selectors || {};
        const platformId = msg.platformId || msg.platformSlug || 'default';
        const platformName = msg.platformName || '';
        const steps = Array.isArray(msg.automationSteps) ? msg.automationSteps : [];
        const aiHumanMode = msg.aiHumanMode !== false;
        const isAgainAdd = Boolean(msg.isAgainAdd);

        showPageToast('Filling ' + (site.domain || 'website') + '...', false);

        // Exact Linkio 3-Page Publisher Portal Automator (Step 1 -> Guest Post -> optional Link Insertion -> Create -> Add Another Website)
        const isLinkioPage = /linkio\\.com$/i.test(location.hostname) || location.hostname.toLowerCase().includes('linkio.') || String(msg.platformSlug || '').toLowerCase() === 'linkio';
        if (isLinkioPage) {
          const lkRes = await runLinkioExactFlow({
            site,
            platformId,
            autoSave: Boolean(msg.autoSave),
            isAgainAdd,
            allowExisting: Boolean(msg.allowExisting),
            startStepIndex: Number(msg.startStepIndex) || 0
          });
          if (lkRes && lkRes.handled) {
            if (lkRes.alreadyExists) {
              const dupNote = lkRes.message || 'Already added on Linkio';
              showPageToast('Skipped (already added): ' + (site.domain || 'Site'), false);
              sendResponse({
                ok: true,
                alreadyExists: true,
                message: dupNote,
                stepsExecuted: lkRes.stepsExecuted || 1,
                stepsTotal: lkRes.stepsTotal || 3
              });
              return;
            }
            if (lkRes.ok) {
              showPageToast((site.domain || 'Site') + ' added on Linkio!', false);
              sendResponse({
                ok: true,
                clickedSubmit: Boolean(lkRes.clickedSubmit),
                stepsExecuted: lkRes.stepsExecuted || 3,
                stepsTotal: lkRes.stepsTotal || 3
              });
              return;
            }
            showPageToast('Linkio: ' + (lkRes.error || 'Step needs check'), true);
            sendResponse({
              ok: false,
              needsManualReview: Boolean(lkRes.needsManualReview),
              error: lkRes.error || 'Linkio flow stopped'
            });
            return;
          }
        }

        // Exact Prensalink Multi-Page Publisher Automator (New Media -> Step 2 LI EUR -> Go to My Media -> + New Media)
        const isPrensalinkPage = /prensalink\\.com$/i.test(location.hostname) ||
          location.hostname.toLowerCase().includes('prensalink.') ||
          String(msg.platformSlug || '').toLowerCase().includes('prensalink') ||
          String(msg.platformName || '').toLowerCase().includes('prensalink');
        if (isPrensalinkPage) {
          const plRes = await runPrensalinkExactFlow({
            site,
            platformId,
            autoSave: Boolean(msg.autoSave),
            allowExisting: Boolean(msg.allowExisting),
            platformStage: String(msg.platformStage || '')
          });
          if (plRes && plRes.handled) {
            if (plRes.alreadyExists) {
              const dupNote = plRes.message || 'Already added on Prensalink';
              showPageToast('Skipped (already added): ' + (site.domain || 'Site'), false);
              sendResponse({
                ok: true,
                alreadyExists: true,
                message: dupNote,
                stepsExecuted: plRes.stepsExecuted || 1,
                stepsTotal: plRes.stepsTotal || 3
              });
              return;
            }
            if (plRes.ok) {
              showPageToast((site.domain || 'Site') + ' added on Prensalink!', false);
              sendResponse({
                ok: true,
                clickedSubmit: Boolean(plRes.clickedSubmit),
                stepsExecuted: plRes.stepsExecuted || 3,
                stepsTotal: plRes.stepsTotal || 3
              });
              return;
            }
            showPageToast('Prensalink: ' + (plRes.error || 'Step needs check'), true);
            sendResponse({
              ok: false,
              needsManualReview: Boolean(plRes.needsManualReview),
              error: plRes.error || 'Prensalink flow stopped'
            });
            return;
          }
        }

        let clickedSubmit = false;
        let blockedErr = '';
        let stepsExecuted = 0;
        let stepsTotal = 0;
        let aiUsed = false;
        let aiTurns = 0;

        if (steps.length > 0) {
          const stepRes = await executeConfiguredSteps(
            steps,
            site,
            sel,
            Boolean(msg.autoSave),
            platformId,
            Number(msg.startStepIndex) || 0,
            Boolean(msg.allowExisting),
            isAgainAdd
          );
          clickedSubmit = Boolean(stepRes?.clickedSubmit);
          blockedErr = stepRes?.blockedValidationError || '';
          stepsExecuted = Number(stepRes?.stepsExecuted) || 0;
          stepsTotal = Number(stepRes?.stepsTotal) || 0;
          if (!msg.allowExisting && (stepRes?.alreadyExists || isDuplicateSiteMessage(blockedErr))) {
            const dupNote = stepRes?.alreadyExistsMessage || extractDuplicateSnippet(blockedErr) || 'Already added on platform';
            showPageToast('Skipped (already added): ' + (site.domain || 'Site'), false);
            sendResponse({
              ok: true,
              alreadyExists: true,
              message: dupNote,
              stepsExecuted,
              stepsTotal
            });
            return;
          }
        }

        // Human-Like AI Mode: runs full flow when no recorded steps exist, OR self-heals when a recorded step got blocked/incomplete!
        const shouldRunAi = aiHumanMode && (
          steps.length === 0 ||
          Boolean(blockedErr) ||
          (!clickedSubmit && msg.autoSave)
        );
        if (shouldRunAi) {
          const reasonContext = blockedErr
            ? ('Recorded steps got stuck or missed something: ' + blockedErr)
            : (steps.length === 0 ? 'No recorded steps configured for this platform.' : 'Recorded steps finished without final submission.');
          const aiRes = await runAiHumanAgent({
            site,
            platformId,
            platformName,
            isAgainAdd,
            allowExisting: Boolean(msg.allowExisting),
            autoSave: Boolean(msg.autoSave),
            reasonContext
          });
          if (aiRes && aiRes.aiRan) {
            aiUsed = true;
            aiTurns = Number(aiRes.turns) || 1;
            if (!msg.allowExisting && (aiRes.alreadyExists || isDuplicateSiteMessage(aiRes.error || ''))) {
              const dupNote = aiRes.message || extractDuplicateSnippet(aiRes.error || '') || 'Already added on platform';
              showPageToast('Skipped (already added): ' + (site.domain || 'Site'), false);
              sendResponse({
                ok: true,
                alreadyExists: true,
                message: dupNote,
                stepsExecuted,
                stepsTotal,
                aiUsed,
                aiTurns
              });
              return;
            }
            if (aiRes.ok) {
              clickedSubmit = Boolean(aiRes.clickedSubmit) || clickedSubmit;
              blockedErr = '';
              showPageToast((site.domain || 'Site') + ' handled by AI Human Mode!', false);
              sendResponse({
                ok: true,
                clickedSubmit,
                stepsExecuted,
                stepsTotal,
                aiUsed,
                aiTurns
              });
              return;
            }
            if (aiRes.needsManualReview) {
              showPageToast('AI paused: ' + (aiRes.error || 'Review needed'), true);
              sendResponse({
                ok: false,
                needsManualReview: true,
                stepsExecuted,
                stepsTotal,
                aiUsed,
                aiTurns,
                error: aiRes.error || 'AI paused for human review'
              });
              return;
            }
          }
        }

        if (blockedErr) {
          showPageToast('Form needs selection: ' + blockedErr, true);
          sendResponse({
            ok: false,
            needsManualReview: true,
            stepsExecuted,
            stepsTotal,
            aiUsed,
            aiTurns,
            error: blockedErr
          });
          return;
        }

        // Smart 2-pass fallback: URL -> Site Type (Blog/SaaS) -> Category Pills -> Conditional Toggles -> Searchable Category/Language -> Prices
        const urlField = findField(sel.urlInput, ['website domain', 'root url', 'example.com', 'domain', 'website', 'url', 'site', 'portal'], 'input', { excludeSearch: true });
        if (urlField && !String(urlField.value || '').trim()) {
          setNativeValue(urlField, site.url || ('https://' + site.domain));
          if (!msg.allowExisting) {
            await waitMs(650);
            const dupAfterSmartUrl = findVisibleDuplicatePrompt(site.domain || '');
            if (dupAfterSmartUrl) {
              showPageToast('Skipped (already added): ' + (site.domain || 'Site'), false);
              sendResponse({
                ok: true,
                alreadyExists: true,
                message: dupAfterSmartUrl
              });
              return;
            }
          }
        }

        await selectSiteTypeOnPage(site, '', platformId);
        const pickedCategoryPill = await selectCategoryPillsOnPage(site, '', platformId);
        await triggerConditionalTogglesAndDropdowns(site, platformId);
        await waitMs(400);
        await triggerConditionalTogglesAndDropdowns(site, platformId);

        const gpField = findField(sel.gpPriceInput, ['guest post', 'article price', 'post price', 'sponsored post', 'price', 'precio', 'cost', 'tarifa'], 'input', { excludeSearch: true });
        const liField = findField(sel.liPriceInput, ['link insertion', 'niche edit', 'insertion', 'link price'], 'input', { excludeSearch: true });
        const nicheField = !pickedCategoryPill
          ? findField(
              sel.nicheInput,
              ['niche', 'category', 'topic', 'categor', 'typology'],
              'select, [role="combobox"], [aria-haspopup="listbox"], .select2-selection, [class*="select__control"], .ant-select'
            )
          : null;
        const langField = findField(
          sel.languageInput,
          ['language', 'lang', 'idioma'],
          'select, [role="combobox"], [aria-haspopup="listbox"]'
        );
        const notesField = findField(sel.notesInput, ['note', 'guideline', 'requirement', 'description', 'rule', 'observ'], 'textarea, input', { excludeSearch: true });

        if (!urlField && !gpField && !nicheField && !pickedCategoryPill && !clickedSubmit) {
          showPageToast('Open the Add Site form first (no visible URL/Price fields).', true);
          sendResponse({ ok: false, error: 'Open the platform Add Site form first (no URL/Price fields visible).' });
          return;
        }

        if (gpField && !String(gpField.value || '').trim() && Number(site.guestPostPrice) > 0) {
          setNativeValue(gpField, formatWholePrice(site.guestPostPrice));
        }
        if (liField && !String(liField.value || '').trim() && Number(site.linkInsertionPrice) > 0) {
          setNativeValue(liField, formatWholePrice(site.linkInsertionPrice));
        }
        if (nicheField && site.niche && !String(nicheField.value || '').trim()) {
          await selectCustomOrSearchableDropdown(nicheField, 'category', [site.niche, 'general'], site, platformId, true);
        }
        if (langField && site.language && !String(langField.value || '').trim()) {
          await selectCustomOrSearchableDropdown(langField, 'language', [site.language, 'english'], site, platformId, true);
        }
        if (notesField && site.editorialNotes && !String(notesField.value || '').trim()) {
          setNativeValue(notesField, site.editorialNotes);
        }

        if (!clickedSubmit) {
          const missing = [];
          if (urlField && !String(urlField.value || '').trim()) missing.push('URL');
          if (!gpField && !liField) missing.push('Price (Step 2 / Offering Details not open yet)');
          else if (gpField && !String(gpField.value || '').trim()) missing.push('Price');

          const emptyRequiredSelects = Array.from(document.querySelectorAll('select[required]')).filter(el => isVisible(el) && isSafeFormElement(el) && !String(el.value || '').trim());
          if (emptyRequiredSelects.length > 0) {
            emptyRequiredSelects.forEach(el => {
              el.style.outline = '2px solid #d97706';
              el.style.outlineOffset = '2px';
            });
            missing.push(emptyRequiredSelects.length + ' required dropdown(s)');
          }

          if (missing.length > 0) {
            const targetScroll = gpField || emptyRequiredSelects[0] || nicheField || urlField;
            if (targetScroll) targetScroll.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const reviewErr = 'Needs manual step/selection: ' + missing.join(', ') + '. Complete & click Save, or re-record 1 site cleanly.';
            showPageToast(reviewErr, true);
            sendResponse({
              ok: false,
              needsManualReview: true,
              error: reviewErr
            });
            return;
          }

          if (msg.autoSave) {
            const submitBtn = findButtonByHint(sel.submitButton);
            if (submitBtn) {
              clickElementRealistic(submitBtn);
              clickedSubmit = true;
              await waitMs(1100);

              const dupAfterSubmit = !msg.allowExisting ? findVisibleDuplicatePrompt(site.domain || '') : '';
              if (dupAfterSubmit) {
                showPageToast('Skipped (already added): ' + (site.domain || 'Site'), false);
                sendResponse({
                  ok: true,
                  alreadyExists: true,
                  message: dupAfterSubmit
                });
                return;
              }

              const vErr = findVisibleFormValidationError();
              if (vErr) {
                if (!msg.allowExisting && isDuplicateSiteMessage(vErr)) {
                  showPageToast('Skipped (already added): ' + (site.domain || 'Site'), false);
                  sendResponse({
                    ok: true,
                    alreadyExists: true,
                    message: extractDuplicateSnippet(vErr)
                  });
                  return;
                }
                showPageToast('Form validation: ' + vErr, true);
                sendResponse({
                  ok: false,
                  needsManualReview: true,
                  error: vErr
                });
                return;
              }
            }
          }
        }

        showPageToast((site.domain || 'Site') + ' filled cleanly!', false);
        sendResponse({ ok: true, clickedSubmit, stepsExecuted, stepsTotal, aiUsed, aiTurns });
      })();
      return true;
    }
  });

  // === Human-Like Multimodal AI Page Understanding & Autonomous Agent ===
  function capturePageSnapshot() {
    document.querySelectorAll('[data-sj-ai-id]').forEach(el => el.removeAttribute('data-sj-ai-id'));

    const candidates = Array.from(document.querySelectorAll(
      'input:not([type="hidden"]), textarea, select, button, a.btn, [role="button"], [role="combobox"], [role="switch"], [role="radio"], [role="checkbox"], [role="tab"], [aria-haspopup="listbox"], .select2-selection, [class*="select__control"], .ant-select'
    )).filter(el => {
      if (!isVisible(el) || !isSafeFormElement(el)) return false;
      if (el.closest('#__sj_recorder_bar')) return false;
      const t = (el.getAttribute('type') || '').toLowerCase();
      if (t === 'password') return false;
      return true;
    }).slice(0, 120);

    const elements = candidates.map((el, idx) => {
      const id = 'e' + (idx + 1);
      el.setAttribute('data-sj-ai-id', id);
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase();
      const role = el.getAttribute('role') || '';
      const label = (findLabelText(el) || '').slice(0, 120);
      const placeholder = (el.getAttribute('placeholder') || '').slice(0, 100);
      const text = (el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 100);
      const val = (tag === 'input' || tag === 'textarea' || tag === 'select') ? String(el.value || '').slice(0, 120) : '';
      const checked = (type === 'checkbox' || type === 'radio') ? Boolean(el.checked) : (role === 'switch' || role === 'radio' ? el.getAttribute('aria-checked') === 'true' : undefined);
      const section = (findSectionHeadingText(el) || '').slice(0, 80);
      let options;
      if (tag === 'select') {
        options = Array.from(el.options || []).slice(0, 30).map(o => (o.text || o.value || '').trim()).filter(Boolean);
      }
      return {
        id,
        tag,
        type,
        role,
        label,
        placeholder,
        text,
        value: val,
        checked,
        required: Boolean(el.required || el.getAttribute('aria-required') === 'true'),
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        section,
        options
      };
    });

    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, legend'))
      .filter(h => isVisible(h) && !h.closest('#__sj_recorder_bar'))
      .map(h => (h.innerText || h.textContent || '').replace(/\\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 12);

    const alerts = Array.from(document.querySelectorAll('[role="alert"], .alert, .toast, .invalid-feedback, .is-invalid, .field-error, .text-red-500, .text-red-600, .text-danger, .text-green-600, .text-emerald-600'))
      .filter(a => isVisible(a) && !a.closest('#__sj_recorder_bar'))
      .map(a => (a.innerText || a.textContent || '').replace(/\\s+/g, ' ').trim())
      .filter(t => t.length >= 2 && t.length <= 200)
      .slice(0, 10);

    const mainNode = document.querySelector('main, form, [role="dialog"], .modal.show') || document.body;
    const pageText = ((mainNode?.innerText || '').replace(/\\s+/g, ' ').trim()).slice(0, 1800);

    return {
      url: location.href,
      title: document.title || '',
      headings,
      alerts,
      pageText,
      elements
    };
  }

  function isDangerousElementOrAction(el, action) {
    if (!el) return true;
    const t = (el.getAttribute('type') || '').toLowerCase();
    const nameId = ((el.getAttribute('name') || '') + ' ' + (el.id || '') + ' ' + (el.getAttribute('autocomplete') || '')).toLowerCase();
    if (t === 'password' || /card|cvv|cc-|ssn|iban|routing/.test(nameId)) return true;
    const txt = ((el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || '') + ' ' + (action?.reason || '')).toLowerCase();
    if (action?.type === 'click' && /\\b(log\\s?out|sign\\s?out|delete\\s*(account|site|website|listing)|remove\\s*(account|site|website)|unsubscribe|cancel\\s*(plan|subscription)|pay\\s*now|checkout|upgrade\\s*plan)\\b/.test(txt)) {
      return true;
    }
    return false;
  }

  async function executeSingleAiAction(action, site, platformId) {
    if (!action || !action.type) return false;
    if (action.type === 'wait') {
      await waitMs(1200);
      return true;
    }
    const el = document.querySelector('[data-sj-ai-id="' + action.targetId + '"]');
    if (!el || !isVisible(el) || isDangerousElementOrAction(el, action)) return false;

    try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}

    if (action.type === 'fill') {
      const val = String(action.value ?? '');
      if (!val) return false;
      setNativeValue(el, val);
      await waitMs(180);
      return true;
    }

    if (action.type === 'select') {
      const tag = el.tagName.toLowerCase();
      const desired = String(action.value || '').trim();
      if (!desired) return false;
      if (tag === 'select') {
        const opts = Array.from(el.options || []);
        const exact = opts.find(o => o.text.trim().toLowerCase() === desired.toLowerCase() || String(o.value).trim().toLowerCase() === desired.toLowerCase());
        const partial = opts.find(o => o.text.trim().toLowerCase().includes(desired.toLowerCase()) || desired.toLowerCase().includes(o.text.trim().toLowerCase()));
        const pick = exact || partial;
        if (pick) {
          el.value = pick.value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('blur', { bubbles: true }));
          await waitMs(180);
          return true;
        }
        await selectSmartOptionAsync(el, 'category', [desired, site.niche || ''], site, platformId, true);
        return true;
      }
      await selectCustomOrSearchableDropdown(el, 'category', [desired, site.niche || ''], site, platformId, true);
      await waitMs(220);
      return true;
    }

    if (action.type === 'toggle') {
      const wantOn = !/^(false|no|0|off|uncheck)$/i.test(String(action.value || 'true').trim());
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase();
      const role = el.getAttribute('role') || '';
      if (tag === 'input' && (type === 'checkbox' || type === 'radio')) {
        if (Boolean(el.checked) !== wantOn) clickElementRealistic(el);
        await waitMs(150);
        return true;
      }
      if (role === 'switch' || role === 'radio' || role === 'checkbox') {
        const isOn = el.getAttribute('aria-checked') === 'true';
        if (isOn !== wantOn) clickElementRealistic(el);
        await waitMs(150);
        return true;
      }
      clickElementRealistic(el);
      await waitMs(150);
      return true;
    }

    if (action.type === 'click') {
      clickElementRealistic(el);
      await waitMs(action.isFinalSubmit ? 1100 : 750);
      return true;
    }

    return false;
  }

  async function runAiHumanAgent({ site, platformId, platformName, isAgainAdd, allowExisting = false, autoSave, reasonContext }) {
    const MAX_TURNS = 6;
    const history = [];
    let clickedFinalSubmit = false;
    let turns = 0;

    for (let turn = 1; turn <= MAX_TURNS; turn++) {
      turns = turn;
      showPageToast('AI reading screen ' + turn + '/' + MAX_TURNS + '...', false);
      const snap = capturePageSnapshot();
      let resp = null;
      try {
        resp = await chrome.runtime.sendMessage({
          type: 'AI_DECIDE_PAGE',
          platformName: platformName || '',
          ...snap,
          site,
          isAgainAdd,
          autoSave,
          history,
          mode: 'act',
          reasonContext: turn === 1 ? (reasonContext || '') : 'Continue after previous actions.',
          includeScreenshot: true
        });
      } catch (err) {
        return { aiRan: turn > 1, ok: false, turns, error: err?.message || 'AI request failed' };
      }

      if (!resp || !resp.ok || !resp.decision) {
        return { aiRan: false, ok: false, turns, error: resp?.error || 'AI unavailable' };
      }

      const d = resp.decision;
      showPageToast('AI: ' + (d.pageSummary || d.stage || 'Analyzing...'), false);

      if (d.isDone || d.stage === 'success_done') {
        return { aiRan: true, ok: true, clickedSubmit: clickedFinalSubmit || true, turns };
      }

      if (!allowExisting && (d.stage === 'already_exists' || isDuplicateSiteMessage(d.humanReason || d.pageSummary || ''))) {
        return {
          aiRan: true,
          ok: true,
          alreadyExists: true,
          turns,
          message: extractDuplicateSnippet(d.humanReason || d.pageSummary || 'Already added on platform')
        };
      }

      if (d.needsHuman) {
        return {
          aiRan: true,
          ok: false,
          needsManualReview: true,
          turns,
          error: d.humanReason || d.pageSummary || 'Human review needed'
        };
      }

      const actions = Array.isArray(d.actions) ? d.actions : [];
      if (actions.length === 0) {
        if (clickedFinalSubmit) {
          return { aiRan: true, ok: true, clickedSubmit: true, turns };
        }
        return {
          aiRan: true,
          ok: false,
          needsManualReview: true,
          turns,
          error: d.pageSummary || 'AI could not determine next action'
        };
      }

      let didAny = false;
      for (const act of actions) {
        if (act.type === 'click' && act.isFinalSubmit && !autoSave) {
          return {
            aiRan: true,
            ok: false,
            needsManualReview: true,
            turns,
            error: 'Filled via AI — Auto-Save is paused. Click Save manually.'
          };
        }
        const okAct = await executeSingleAiAction(act, site, platformId);
        if (okAct) {
          didAny = true;
          history.push('T' + turn + ':' + act.type + ' ' + act.targetId + ' (' + (act.reason || '') + ')');
          if (act.type === 'click' && act.isFinalSubmit) {
            clickedFinalSubmit = true;
          }
        } else {
          history.push('T' + turn + ':SKIPPED ' + act.type + ' ' + act.targetId);
        }
      }

      if (clickedFinalSubmit) {
        await waitMs(900);
        const vErr = findVisibleFormValidationError();
        if (!vErr) {
          return { aiRan: true, ok: true, clickedSubmit: true, turns };
        }
        history.push('T' + turn + ':VALIDATION_ERROR ' + vErr.slice(0, 100));
        clickedFinalSubmit = false;
      }

      if (!didAny) {
        return {
          aiRan: true,
          ok: false,
          needsManualReview: true,
          turns,
          error: 'AI actions did not match visible controls on ' + (d.pageSummary || 'page')
        };
      }

      await waitMs(700);
    }

    return {
      aiRan: true,
      ok: clickedFinalSubmit,
      needsManualReview: !clickedFinalSubmit,
      clickedSubmit: clickedFinalSubmit,
      turns,
      error: clickedFinalSubmit ? '' : 'Reached AI step limit — review screen and finish.'
    };
  }

  // === Dedicated Exact 3-Page Linkio Publisher Portal Automator ===
  function inferLinkioLanguage(site) {
    const raw = String(site?.language || '').trim();
    if (raw && !/^(any|all|multi|unknown)$/i.test(raw)) {
      const m = raw.toLowerCase();
      const map = [
        ['english', 'English'], ['en', 'English'],
        ['spanish', 'Spanish'], ['espanol', 'Spanish'], ['español', 'Spanish'], ['es', 'Spanish'],
        ['french', 'French'], ['francais', 'French'], ['français', 'French'], ['fr', 'French'],
        ['german', 'German'], ['deutsch', 'German'], ['de', 'German'],
        ['italian', 'Italian'], ['italiano', 'Italian'], ['it', 'Italian'],
        ['portuguese', 'Portuguese'], ['portugues', 'Portuguese'], ['português', 'Portuguese'], ['pt', 'Portuguese'],
        ['dutch', 'Dutch'], ['nederlands', 'Dutch'], ['nl', 'Dutch'],
        ['polish', 'Polish'], ['polski', 'Polish'], ['pl', 'Polish'],
        ['russian', 'Russian'], ['ru', 'Russian'],
        ['turkish', 'Turkish'], ['tr', 'Turkish'],
        ['swedish', 'Swedish'], ['sv', 'Swedish'],
        ['norwegian', 'Norwegian'], ['no', 'Norwegian'],
        ['danish', 'Danish'], ['da', 'Danish'],
        ['finnish', 'Finnish'], ['fi', 'Finnish'],
        ['czech', 'Czech'], ['cs', 'Czech'],
        ['romanian', 'Romanian'], ['ro', 'Romanian'],
        ['greek', 'Greek'], ['el', 'Greek'],
        ['hungarian', 'Hungarian'], ['hu', 'Hungarian'],
        ['chinese', 'Chinese'], ['zh', 'Chinese'],
        ['japanese', 'Japanese'], ['ja', 'Japanese'],
        ['korean', 'Korean'], ['ko', 'Korean'],
        ['thai', 'Thai'], ['th', 'Thai'],
        ['vietnamese', 'Vietnamese'], ['vi', 'Vietnamese'],
        ['indonesian', 'Indonesian'], ['id', 'Indonesian'],
        ['hindi', 'Hindi'], ['hi', 'Hindi'],
        ['arabic', 'Arabic'], ['ar', 'Arabic'],
        ['hebrew', 'Hebrew'], ['he', 'Hebrew']
      ];
      for (const [k, label] of map) {
        if (m === k || m.includes(k)) return label;
      }
    }
    const dom = String(site?.domain || '').toLowerCase();
    const tldMap = {
      '.de': 'German', '.at': 'German', '.ch': 'German',
      '.es': 'Spanish', '.mx': 'Spanish', '.ar': 'Spanish', '.co': 'Spanish',
      '.fr': 'French', '.it': 'Italian', '.nl': 'Dutch', '.pl': 'Polish',
      '.pt': 'Portuguese', '.br': 'Portuguese', '.ru': 'Russian', '.tr': 'Turkish',
      '.se': 'Swedish', '.no': 'Norwegian', '.dk': 'Danish', '.fi': 'Finnish',
      '.cz': 'Czech', '.ro': 'Romanian', '.gr': 'Greek', '.hu': 'Hungarian',
      '.jp': 'Japanese', '.kr': 'Korean', '.cn': 'Chinese', '.th': 'Thai',
      '.vn': 'Vietnamese', '.id': 'Indonesian', '.il': 'Hebrew', '.sa': 'Arabic', '.ae': 'Arabic'
    };
    for (const [tld, lang] of Object.entries(tldMap)) {
      if (dom.endsWith(tld)) return lang;
    }
    return 'English';
  }

  function inferLinkioSiteTypes(site) {
    const raw = [site?.siteType || '', site?.niche || '', site?.domain || '', site?.editorialNotes || ''].join(' ').toLowerCase();
    if (/\\bdirectory\\b|\\blisting\\s*site\\b|\\bcatalog\\b/.test(raw)) return ['Directory'];
    if (/\\bsaas\\b|\\bsoftware\\b/.test(raw)) return ['Blog', 'SaaS'];
    return ['Blog'];
  }

  function findLinkioButton(regex, opts = {}) {
    const deadline = Date.now() + (opts.timeoutMs || 0);
    const scan = () => {
      const btns = Array.from(document.querySelectorAll('button, a.btn, [role="button"]'))
        .filter(b => isVisible(b) && isSafeFormElement(b) && !b.closest('#__sj_recorder_bar'));
      for (const b of btns) {
        if (opts.requireEnabled && (b.disabled || b.getAttribute('aria-disabled') === 'true')) continue;
        const txt = (b.innerText || b.textContent || b.value || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
        if (regex.test(txt)) return b;
      }
      return null;
    };
    let hit = scan();
    if (hit || !deadline) return Promise.resolve(hit);
    return new Promise(resolve => {
      const tick = async () => {
        while (Date.now() < deadline) {
          await waitMs(220);
          const found = scan();
          if (found) { resolve(found); return; }
        }
        resolve(null);
      };
      tick();
    });
  }

  function findLinkioFieldByLabel(labelRegex, selector = 'input, select, textarea', excludeSet = null) {
    const wantsCheck = /checkbox|radio/i.test(selector);
    const isMatchEl = (el) => {
      if (!isVisible(el) || !isSafeFormElement(el) || el.closest('#__sj_recorder_bar')) return false;
      if (excludeSet && excludeSet.has(el)) return false;
      if (!wantsCheck && el.tagName.toLowerCase() === 'input') {
        const it = String(el.type || '').toLowerCase();
        if (it === 'checkbox' || it === 'radio' || it === 'hidden' || it === 'button' || it === 'submit') return false;
      }
      return true;
    };
    const nodes = Array.from(document.querySelectorAll(selector)).filter(isMatchEl);

    // Pass 1: exact <label for="..."> association
    for (const el of nodes) {
      const selfId = el.id || '';
      if (selfId) {
        const lab = document.querySelector('label[for="' + CSS.escape(selfId) + '"]');
        if (lab && labelRegex.test((lab.textContent || '').replace(/\\s+/g, ' ').trim())) return el;
      }
      const aria = el.getAttribute('aria-label') || '';
      if (aria && labelRegex.test(aria)) return el;
    }

    // Pass 2: closest ancestor that wraps ONLY THIS single text/number/select/textarea field
    // (Prevents 2-column grid collisions like Minimum vs Maximum Word Count or Content vs Link Requirements!)
    for (const el of nodes) {
      let cur = el.parentElement;
      for (let d = 0; d < 4 && cur && cur !== document.body; d++) {
        const siblingFields = Array.from(cur.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select, textarea'))
          .filter(f => isVisible(f) && !f.closest('#__sj_recorder_bar'));
        if (siblingFields.length > 1) break; // Stop immediately before crossing into a shared grid/section container!
        const lblNodes = Array.from(cur.querySelectorAll('label, span, p, div')).filter(n => {
          if (n.contains(el)) return false;
          const t = (n.textContent || '').replace(/\\s+/g, ' ').trim();
          return t.length > 0 && t.length <= 70;
        });
        for (const ln of lblNodes) {
          const lt = (ln.textContent || '').replace(/\\s+/g, ' ').trim();
          if (labelRegex.test(lt)) return el;
        }
        cur = cur.parentElement;
      }
    }

    // Pass 3: wrapping <label> directly containing the element
    for (const el of nodes) {
      const wrap = el.closest('label');
      if (wrap && labelRegex.test((wrap.textContent || '').replace(/\\s+/g, ' ').trim())) return el;
    }

    // Pass 4: placeholder / name / id fallback
    for (const el of nodes) {
      const meta = [
        el.getAttribute('placeholder') || '',
        el.getAttribute('name') || '',
        el.id || ''
      ].join(' ');
      if (meta && labelRegex.test(meta)) return el;
    }

    return null;
  }

  function findLinkioCheckboxByText(labelRegex) {
    const boxes = Array.from(document.querySelectorAll('input[type="checkbox"]'))
      .filter(el => isVisible(el) && isSafeFormElement(el));
    for (const box of boxes) {
      const wrapLabel = box.closest('label');
      const wrapTxt = wrapLabel ? (wrapLabel.textContent || '').replace(/\\s+/g, ' ').trim() : '';
      const selfTxt = findLabelText(box);
      const nextTxt = (box.nextSibling?.textContent || box.nextElementSibling?.textContent || '').replace(/\\s+/g, ' ').trim();
      const combined = [wrapTxt, nextTxt, selfTxt].join(' ').trim();
      if (combined && labelRegex.test(combined)) return box;
    }
    return null;
  }

  function setCheckboxState(box, shouldCheck) {
    if (!box) return false;
    if (Boolean(box.checked) !== Boolean(shouldCheck)) {
      clickElementRealistic(box);
      if (Boolean(box.checked) !== Boolean(shouldCheck)) {
        box.checked = Boolean(shouldCheck);
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return true;
  }

  function clickLinkioPillInSection(sectionTitleRe, targetTextList, exactOnly = false) {
    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, label, div, span, p'))
      .filter(el => {
        if (!isVisible(el)) return false;
        const t = (el.textContent || '').replace(/\\s+/g, ' ').trim();
        return t.length > 0 && t.length <= 60 && sectionTitleRe.test(t);
      });
    let container = null;
    for (const h of headings) {
      let cur = h.parentElement;
      for (let d = 0; d < 4 && cur && cur !== document.body; d++) {
        const pills = cur.querySelectorAll('button');
        if (pills.length >= 2) { container = cur; break; }
        cur = cur.parentElement;
      }
      if (container) break;
    }
    const scope = container || document;
    const pills = Array.from(scope.querySelectorAll('button'))
      .filter(b => isVisible(b) && !b.closest('#__sj_recorder_bar'))
      .filter(b => {
        const t = (b.innerText || b.textContent || '').replace(/\\s+/g, ' ').trim();
        return t.length > 0 && t.length <= 50 && !/^(next|cancel|back|add|show\\s+\\d+)/i.test(t);
      });

    for (const want of targetTextList) {
      const wLow = String(want || '').trim().toLowerCase();
      if (!wLow) continue;
      // Prefer exact capitalized match (e.g. "Blog" over duplicate "blog")
      const exactCase = pills.find(b => (b.innerText || b.textContent || '').trim() === want);
      const exactCi = exactCase || pills.find(b => (b.innerText || b.textContent || '').trim().toLowerCase() === wLow);
      const pick = exactCi || (exactOnly ? null : pills.find(b => {
        const bt = (b.innerText || b.textContent || '').trim().toLowerCase();
        return bt.includes(wLow) || wLow.includes(bt);
      }));
      if (pick) {
        const alreadySelected = pick.getAttribute('aria-pressed') === 'true' ||
          /bg-(blue|indigo|emerald|green)-(500|600|700)|border-(blue|indigo|emerald|green)-(500|600)|text-white/.test(pick.className || '');
        if (!alreadySelected) clickElementRealistic(pick);
        return (pick.innerText || pick.textContent || '').trim();
      }
    }
    return '';
  }

  function isLinkioStep1Visible() {
    const hasDomainInp = Boolean(findLinkioFieldByLabel(/website domain/i, 'input'));
    return hasDomainInp && !isLinkioStep2Visible();
  }

  function isLinkioGlobalCatalogNotice() {
    const body = (document.body?.innerText || '').replace(/\\s+/g, ' ');
    return /already\\s+exists?\\s+in\\s+our\\s+system|you(?:'ll|\\s+will)\\s+be\\s+creating\\s+your\\s+(?:unique|own)\\s+offer|unique\\s+offering\\s+for\\s+it/i.test(body);
  }

  function findLinkioAccountDuplicateNotice() {
    const nodes = Array.from(document.querySelectorAll('[role="alert"], .alert, .toast, [data-sonner-toast], .text-red-500, .text-red-600, .text-red-700, .text-amber-700, .bg-red-50, .bg-amber-50, p, div'))
      .filter(el => isVisible(el) && el.children.length <= 2 && !el.closest('#__sj_floating_toast, #__sj_recorder_bar, header, nav, footer'));
    for (const el of nodes) {
      const t = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (t.length < 10 || t.length > 260) continue;
      if (/creating\\s+your\\s+(?:unique|own)\\s+offer|unique\\s+offering\\s+for\\s+it/i.test(t)) continue;
      if (/\\b(?:already\\s+(?:in\\s+your\\s+(?:account|portfolio|websites?|offerings?)|added\\s+(?:this|to\\s+your)|have\\s+an?\\s+offer(?:ing)?\\s+for\\s+this|submitted\\s+by\\s+you)|you\\s+already\\s+(?:have|added|own|submitted)\\s+this|offering\\s+already\\s+exists|duplicate\\s+offering)\\b/i.test(t)) {
        return t.slice(0, 140);
      }
    }
    return '';
  }

  function isLinkioStep2Visible() {
    const hasOfferType = Boolean(findLinkioFieldByLabel(/offering type/i, 'select'));
    const hasBasePrice = Boolean(findLinkioFieldByLabel(/base price/i, 'input'));
    return hasOfferType || (hasBasePrice && /offering details/i.test(document.body?.innerText || ''));
  }

  async function selectLinkioCurrency(selectEl, currency) {
    if (!selectEl) return;
    const c = String(currency || 'USD').toUpperCase();
    if (c.includes('EUR')) setNativeValue(selectEl, 'EUR');
    else if (c.includes('GBP')) setNativeValue(selectEl, 'GBP');
    else setNativeValue(selectEl, 'USD');
  }

  async function getLinkioSamplePostUrl(site) {
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'FIND_SAMPLE_POST',
        domain: site.domain || '',
        url: site.url || ''
      });
      if (resp && resp.sampleUrl) return resp.sampleUrl;
    } catch {}
    const cleanDom = String(site.domain || '').replace(/^https?:\\/\\//i, '').replace(/\\/+$/, '');
    return cleanDom ? ('https://' + cleanDom) : (site.url || '');
  }

  async function fillLinkioOfferingForm({ offeringTypeLabel, currency, price, turnaroundDays, minWords, maxWords, language, contentReq, linkReq, sampleUrl, linkType, requireImages }) {
    // 1. Offering Type dropdown (must trigger React change first so fields adapt!)
    const typeSelect = findLinkioFieldByLabel(/offering type/i, 'select');
    if (typeSelect) {
      setNativeValue(typeSelect, offeringTypeLabel);
      await waitMs(450);
    }

    // 2. Currency dropdown
    const currencySelect = findLinkioFieldByLabel(/currency/i, 'select');
    if (currencySelect && currency) {
      await selectLinkioCurrency(currencySelect, currency);
      await waitMs(150);
    }

    // 3. Base Price — ALWAYS whole number with .00 (e.g. 275.83 -> "276.00", 51.26 -> "51.00")
    let priceInput = findLinkioFieldByLabel(/base price/i, 'input');
    if (!priceInput) priceInput = Array.from(document.querySelectorAll('input[placeholder="100.00"], input[name*="price" i], input[id*="price" i]')).find(el => isVisible(el) && isSafeFormElement(el)) || null;
    let lastPriceMw = null;
    if (priceInput && Number(price) > 0) {
      const wholePriceStr = formatWholePrice(price);
      lastPriceMw = await mainWorldSetValue(priceInput, wholePriceStr, true, true);
      await waitMs(160);
      if (!lastPriceMw || !lastPriceMw.ok || String(priceInput.value || '').trim() === '') {
        await setNumberInputStrong(priceInput, wholePriceStr, { strictString: false, forceReactChange: true });
      }
      await waitMs(120);
    }

    // 4. Turnaround Days (7)
    const tatInput = findLinkioFieldByLabel(/turnaround/i, 'input', priceInput ? new Set([priceInput]) : null);
    if (tatInput) {
      await setNumberInputStrong(tatInput, String(turnaroundDays || 7), { forceReactChange: true });
      await waitMs(120);
    }

    // 5. Active checkbox (keep checked)
    const activeBox = findLinkioCheckboxByText(/active\\s*\\(visible/i);
    if (activeBox) setCheckboxState(activeBox, true);

    // 6. Min / Max Word Count (Guest Post only — strict separate elements, never swapped!)
    const usedWordEls = new Set();
    let minInp = null;
    let maxInp = null;
    if (minWords || maxWords) {
      minInp = findLinkioFieldByLabel(/minimum\\s*word\\s*count/i, 'input', priceInput ? new Set([priceInput, tatInput].filter(Boolean)) : null);
      if (minInp && (String(minInp.getAttribute('placeholder') || '').trim() === '2000')) minInp = null;
      if (!minInp) minInp = Array.from(document.querySelectorAll('input[placeholder="500"]')).find(isVisible) || null;
      if (minInp) usedWordEls.add(minInp);

      const excludeForMax = new Set([priceInput, tatInput, minInp].filter(Boolean));
      maxInp = findLinkioFieldByLabel(/maximum\\s*word\\s*count/i, 'input', excludeForMax);
      if (maxInp && (String(maxInp.getAttribute('placeholder') || '').trim() === '500')) maxInp = null;
      if (!maxInp) maxInp = Array.from(document.querySelectorAll('input[placeholder="2000"]')).find(el => isVisible(el) && !excludeForMax.has(el)) || null;
      if (maxInp) usedWordEls.add(maxInp);

      if (minInp && minWords) {
        await setNumberInputStrong(minInp, String(minWords));
        await waitMs(100);
      }
      if (maxInp && maxWords && maxInp !== minInp) {
        await setNumberInputStrong(maxInp, String(maxWords));
        await waitMs(100);
      }
    }

    // 7. Accepted Languages checkboxes (Guest Post only)
    if (language && /accepted languages/i.test(document.body?.innerText || '')) {
      const isEnglish = /^english$/i.test(language);
      const targetBox = findLinkioCheckboxByText(new RegExp('^' + language + '$', 'i'));
      if (targetBox) setCheckboxState(targetBox, true);
      if (!isEnglish) {
        const engBox = findLinkioCheckboxByText(/^english$/i);
        if (engBox) setCheckboxState(engBox, false);
      }
      await waitMs(150);
    }

    // 8 & 9. Content Requirements & Link Requirements textareas (guaranteed distinct & never swapped!)
    const visibleAreas = Array.from(document.querySelectorAll('textarea'))
      .filter(el => isVisible(el) && isSafeFormElement(el) && !el.closest('#__sj_recorder_bar'));
    const usedAreas = new Set();

    let contentArea = findLinkioFieldByLabel(/content\\s*requirements/i, 'textarea');
    if (contentArea && /link placement|anchor text/i.test(contentArea.getAttribute('placeholder') || '')) contentArea = null;
    if (!contentArea) contentArea = visibleAreas.find(t => /content guideline|quality standard|tone requirement/i.test(t.getAttribute('placeholder') || '')) || visibleAreas[0] || null;
    if (contentArea && contentReq) {
      const mwContent = await mainWorldSetValue(contentArea, contentReq, false);
      if (!mwContent || !mwContent.ok) setNativeValue(contentArea, contentReq);
      usedAreas.add(contentArea);
      await waitMs(120);
    }

    let linkArea = findLinkioFieldByLabel(/link\\s*requirements/i, 'textarea', usedAreas);
    if (linkArea && /content guideline|quality standard|tone requirement/i.test(linkArea.getAttribute('placeholder') || '')) linkArea = null;
    if (!linkArea) linkArea = visibleAreas.find(t => !usedAreas.has(t) && /link placement|anchor text/i.test(t.getAttribute('placeholder') || '')) || visibleAreas.find(t => !usedAreas.has(t)) || null;
    if (linkArea && linkReq && linkArea !== contentArea) {
      const mwLink = await mainWorldSetValue(linkArea, linkReq, false);
      if (!mwLink || !mwLink.ok) setNativeValue(linkArea, linkReq);
      usedAreas.add(linkArea);
      await waitMs(120);
    }

    // 10. Sample Post URL
    let sampleInp = findLinkioFieldByLabel(/sample\\s*post\\s*url|sample.*url/i, 'input');
    if (!sampleInp) sampleInp = Array.from(document.querySelectorAll('input[placeholder*="sample-article" i], input[placeholder*="sample" i]')).find(isVisible) || null;
    if (sampleInp && sampleUrl) {
      const mwSample = await mainWorldSetValue(sampleInp, sampleUrl, false);
      if (!mwSample || !mwSample.ok) setNativeValue(sampleInp, sampleUrl);
      await waitMs(120);
    }

    // 11. Only NoFollow Links checkbox (unchecked for DoFollow!)
    const nofollowBox = findLinkioCheckboxByText(/only nofollow/i);
    if (nofollowBox) {
      const wantNoFollow = String(linkType || 'Dofollow').toLowerCase().includes('nofollow');
      setCheckboxState(nofollowBox, wantNoFollow);
    }

    // 12. Max Links Per Post -> strictly non-checkbox input/select; replace default "3" with "1"
    const findMaxLinksEl = (excludeSet) => {
      const nonCheckSel = 'input[type="number"], input[type="text"], input:not([type]), select';
      // Pass A: direct <label> "Max Links Per Post" -> nearest non-checkbox input/select in its own column container
      const labels = Array.from(document.querySelectorAll('label, span, p, div')).filter(n => {
        if (!isVisible(n) || n.closest('#__sj_recorder_bar')) return false;
        const t = (n.textContent || '').replace(/\\s+/g, ' ').trim();
        return t.length >= 6 && t.length <= 40 && /^max(?:imum)?\\s*links?\\s*(?:per\\s*post)?\\s*\\*?$/i.test(t);
      });
      for (const lbl of labels) {
        let cur = lbl.parentElement;
        for (let d = 0; d < 3 && cur && cur !== document.body; d++) {
          const candidates = Array.from(cur.querySelectorAll(nonCheckSel)).filter(node =>
            isVisible(node) && isSafeFormElement(node) && !excludeSet.has(node) &&
            !/^(checkbox|radio|hidden|button|submit)$/i.test(String(node.type || ''))
          );
          if (candidates.length === 1) return candidates[0];
          if (candidates.length > 1) break;
          cur = cur.parentElement;
        }
      }
      // Pass B: generic label-aware search (now guaranteed to skip checkboxes/radios!)
      let el = findLinkioFieldByLabel(/max(?:imum)?\\s*links?\\s*(?:per\\s*post)?/i, nonCheckSel, excludeSet);
      if (el) return el;
      // Pass C: fallback numeric/text input whose current value is default "3"
      const allNums = Array.from(document.querySelectorAll(nonCheckSel))
        .filter(node =>
          isVisible(node) && isSafeFormElement(node) && !excludeSet.has(node) &&
          !/^(checkbox|radio|hidden|button|submit)$/i.test(String(node.type || '')) &&
          !/image/i.test(findLabelText(node))
        );
      return allNums.find(node => String(node.value || '').trim() === '3') ||
        allNums.find(node => /link/i.test((node.name || '') + ' ' + (node.id || ''))) || null;
    };

    const applyMaxLinksOne = async () => {
      const curPrice = findLinkioFieldByLabel(/base price/i, 'input');
      const curTat = findLinkioFieldByLabel(/turnaround/i, 'input', curPrice ? new Set([curPrice]) : null);
      const curSample = findLinkioFieldByLabel(/sample\\s*post\\s*url|sample.*url/i, 'input');
      const imgCountExclude = findLinkioFieldByLabel(/number of images|min(?:imum)? images|image count|how many images/i, 'input, select');
      const excludeSet = new Set([curPrice, curTat, curSample, imgCountExclude].filter(Boolean));
      usedWordEls.forEach(e => excludeSet.add(e));
      const el = findMaxLinksEl(excludeSet);
      if (!el) return null;
      if (el.tagName.toLowerCase() === 'select') {
        const mwSel = await mainWorldSetValue(el, '1', false);
        if (!mwSel || !mwSel.ok) setNativeValue(el, '1');
      } else {
        await setNumberInputStrong(el, '1', { strictString: true, forceReactChange: true });
      }
      await waitMs(120);
      return el;
    };
    let maxLinksInp = await applyMaxLinksOne();

    // 13. Images Required checkbox
    const imgBox = findLinkioCheckboxByText(/images? required/i);
    if (imgBox) {
      setCheckboxState(imgBox, Boolean(requireImages));
      if (requireImages) {
        await waitMs(350);
        const imgExclude = new Set([priceInput, tatInput, sampleInp, maxLinksInp].filter(Boolean));
        usedWordEls.forEach(e => imgExclude.add(e));
        const imgCountEl = findLinkioFieldByLabel(/number of images|min(?:imum)? images|image count|how many images/i, 'input, select', imgExclude);
        if (imgCountEl) {
          if (imgCountEl.tagName.toLowerCase() === 'select') {
            const mwImg = await mainWorldSetValue(imgCountEl, '1', false);
            if (!mwImg || !mwImg.ok) setNativeValue(imgCountEl, '1');
          } else {
            await setNumberInputStrong(imgCountEl, '1');
          }
        }
      }
    }

    // 14. Post-render safety pass: toggling checkboxes/selects can trigger React re-renders that revert Base Price validation or Max Links back to 3!
    await waitMs(220);
    let livePriceEl = findLinkioFieldByLabel(/base price/i, 'input');
    if (!livePriceEl) livePriceEl = Array.from(document.querySelectorAll('input[placeholder="100.00"], input[name*="price" i], input[id*="price" i]')).find(el => isVisible(el) && isSafeFormElement(el)) || null;
    const wholePriceCheck = formatWholePrice(price);
    const getErrBoxText = () => {
      const nodes = Array.from(document.querySelectorAll('div, section, aside, p')).filter(n => {
        if (!isVisible(n)) return false;
        const t = (n.innerText || n.textContent || '').replace(/\\s+/g, ' ').trim();
        return t.length > 0 && t.length < 240 && /please complete the following/i.test(t);
      });
      return nodes.length > 0 ? (nodes[nodes.length - 1].innerText || '').replace(/\\s+/g, ' ').trim() : '';
    };
    if (livePriceEl && wholePriceCheck) {
      const stillShowsPriceErr = /base price is required|enter a valid.*price/i.test(document.body?.innerText || '');
      const curPriceVal = String(livePriceEl.value || '').trim();
      if (stillShowsPriceErr || curPriceVal === '' || /\\.(?!00$)\\d+/.test(curPriceVal)) {
        lastPriceMw = await mainWorldSetValue(livePriceEl, wholePriceCheck, true, true);
        await waitMs(220);
        if (/base price is required|enter a valid.*price/i.test(document.body?.innerText || '')) {
          // If Linkio's number validator rejects trailing ".00", re-send clean whole integer string
          const intPriceStr = String(Math.round(Number(wholePriceCheck)));
          lastPriceMw = await mainWorldSetValue(livePriceEl, intPriceStr, true, true);
          await waitMs(220);
        }
      }
    }
    const liveTatEl = findLinkioFieldByLabel(/turnaround/i, 'input', livePriceEl ? new Set([livePriceEl]) : null);
    if (liveTatEl && (/turnaround days is required/i.test(document.body?.innerText || '') || String(liveTatEl.value || '').trim() === '')) {
      await mainWorldSetValue(liveTatEl, String(turnaroundDays || 7), true, true);
      await waitMs(160);
    }
    if (!maxLinksInp || !document.contains(maxLinksInp) || String(maxLinksInp.value || '').trim() !== '1') {
      maxLinksInp = await applyMaxLinksOne();
    }

    await waitMs(300);
    return {
      priceVal: livePriceEl ? String(livePriceEl.value || '').trim() : 'MISSING',
      priceType: livePriceEl ? String(livePriceEl.type || 'text') : 'none',
      priceMw: lastPriceMw,
      tatVal: liveTatEl ? String(liveTatEl.value || '').trim() : 'MISSING',
      maxLinksVal: maxLinksInp && document.contains(maxLinksInp) ? String(maxLinksInp.value || '').trim() : 'MISSING',
      errBox: getErrBoxText()
    };
  }

  async function runLinkioExactFlow({ site, autoSave, isAgainAdd, startStepIndex }) {
    // Check if we're even on Linkio's Add Website & Create Offering wizard
    const bodyText = document.body?.innerText || '';
    const onWizard = /add website\\s*&\\s*create offering|website information|offering details/i.test(bodyText);
    if (!onWizard) {
      // If we're on Linkio's My Websites / dashboard list, try clicking "Add Website"
      const addStartBtn = await findLinkioButton(/^(?:\\+\\s*)?add (?:new |another )?website$/i, { timeoutMs: 1200 });
      if (addStartBtn) {
        clickElementRealistic(addStartBtn);
        await waitMs(1200);
      } else {
        return { handled: false };
      }
    }

    const rawTopics = String(site.niche || 'General').split(/[,/|]+/).map(t => t.trim()).filter(Boolean);
    const niche = rawTopics[0] || 'General';
    const topicsText = rawTopics.length > 0 ? rawTopics.slice(0, 3).join(', ') : 'General';
    const wantTypes = inferLinkioSiteTypes(site);
    const language = inferLinkioLanguage(site);
    const allowLinkInsertion = Number(site.linkInsertionPrice) > 0;
    const gpPrice = Number(site.guestPostPrice) || 0;
    const liPrice = Number(site.linkInsertionPrice) || 0;
    const domainClean = String(site.domain || '').replace(/^https?:\\/\\//i, '').replace(/\\/+$/, '');

    // === PAGE 1: STEP 1 WEBSITE INFO ===
    if (isLinkioStep1Visible() && !isAgainAdd && startStepIndex === 0) {
      showPageToast('Linkio Step 1: Filling ' + domainClean + '...', false);
      const domainInput = findLinkioFieldByLabel(/website domain/i, 'input');
      let isCatalogMatch = false;
      if (domainInput) {
        setNativeValue(domainInput, domainClean);
        await waitMs(250);
        // Click magnifying glass lookup button right next to Website Domain input
        const lookupBtn = domainInput.parentElement?.querySelector('button') ||
          domainInput.closest('div')?.parentElement?.querySelector('button');
        if (lookupBtn && isVisible(lookupBtn) && !lookupBtn.disabled) {
          clickElementRealistic(lookupBtn);
          await waitMs(1100);
        }
        // Poll briefly for either Linkio's global catalog notice OR an actual user-account duplicate error
        const lkStart = Date.now();
        while (Date.now() - lkStart < 1500) {
          if (isLinkioGlobalCatalogNotice()) {
            isCatalogMatch = true;
            break;
          }
          if (!allowExisting) {
            const ownDup = findLinkioAccountDuplicateNotice();
            if (ownDup) {
              return {
                handled: true,
                ok: true,
                alreadyExists: true,
                message: ownDup,
                stepsExecuted: 1,
                stepsTotal: 3
              };
            }
          }
          await waitMs(220);
        }
      }

      // If Linkio says "This website already exists in our system. You'll be creating your unique offering for it.",
      // do NOT skip — jump straight to clicking "Next >" to add our offering on Step 2!
      if (isCatalogMatch || isLinkioGlobalCatalogNotice()) {
        showPageToast('Linkio catalog match — clicking Next to add offering...', false);
      } else {
        // Brand-new website: fill Website Type pills + Broad Categories + Specific Niches
        for (const wt of wantTypes) {
          clickLinkioPillInSection(/website type/i, [wt], true);
          await waitMs(180);
        }

        const catSearch = Array.from(document.querySelectorAll('input[placeholder*="Search categories" i]')).find(isVisible);
        let pickedBroad = '';
        if (catSearch) {
          setNativeValue(catSearch, niche);
          await waitMs(550);
          pickedBroad = clickLinkioPillInSection(/broad categories/i, [niche], false);
          if (!pickedBroad) {
            const firstWord = niche.split(/\\s+/)[0];
            const fallbacks = [firstWord, 'Business', 'Technology', 'News', 'Lifestyle', 'Marketing', 'Health', 'General'];
            for (const fb of fallbacks) {
              if (!fb || fb.length < 3) continue;
              setNativeValue(catSearch, fb);
              await waitMs(450);
              pickedBroad = clickLinkioPillInSection(/broad categories/i, [fb], false);
              if (pickedBroad) break;
            }
          }
        } else {
          pickedBroad = clickLinkioPillInSection(/broad categories/i, [niche, 'Business', 'News'], false);
        }

        const nicheSearch = Array.from(document.querySelectorAll('input[placeholder*="Search niches" i]')).find(isVisible);
        if (nicheSearch && niche && niche.toLowerCase() !== pickedBroad.toLowerCase()) {
          setNativeValue(nicheSearch, niche);
          await waitMs(450);
          clickLinkioPillInSection(/specific niches/i, [niche], false);
        }
      }

      // Click Next >
      const nextBtn = await findLinkioButton(/^next\\s*>?$/i, { requireEnabled: true, timeoutMs: 4500 });
      if (!nextBtn) {
        if (!allowExisting) {
          const ownDupAtNext = findLinkioAccountDuplicateNotice();
          if (ownDupAtNext) {
            return {
              handled: true,
              ok: true,
              alreadyExists: true,
              message: ownDupAtNext,
              stepsExecuted: 1,
              stepsTotal: 3
            };
          }
        }
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Linkio Step 1: "Next" button stayed disabled (check Domain/Category).'
        };
      }
      clickElementRealistic(nextBtn);
      // Wait for Step 2 (Offering Details) to mount
      const s2Deadline = Date.now() + 8000;
      while (!isLinkioStep2Visible() && Date.now() < s2Deadline) {
        if (!allowExisting) {
          const dupWhileAdvancing = findLinkioAccountDuplicateNotice();
          if (dupWhileAdvancing) {
            return {
              handled: true,
              ok: true,
              alreadyExists: true,
              message: dupWhileAdvancing,
              stepsExecuted: 1,
              stepsTotal: 3
            };
          }
        }
        await waitMs(250);
      }
      if (!isLinkioStep2Visible()) {
        if (!allowExisting) {
          const dupAfterNext = findLinkioAccountDuplicateNotice();
          if (dupAfterNext) {
            return {
              handled: true,
              ok: true,
              alreadyExists: true,
              message: dupAfterNext,
              stepsExecuted: 1,
              stepsTotal: 3
            };
          }
        }
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Linkio did not advance to Step 2 after clicking Next.'
        };
      }
    }

    // Fetch real live blog post URL from the publisher domain once (reused for GP + LI offers)
    showPageToast('Finding live sample post on ' + domainClean + '...', false);
    const sampleUrl = await getLinkioSamplePostUrl(site);

    // === PAGE 2: OFFERING 1 (GUEST POST) ===
    if (isLinkioStep2Visible()) {
      showPageToast('Linkio Step 2: Filling Guest Post offer...', false);
      const diag1 = await fillLinkioOfferingForm({
        offeringTypeLabel: 'Guest Post',
        currency: site.currency || 'USD',
        price: gpPrice > 0 ? gpPrice : liPrice,
        turnaroundDays: 7,
        minWords: 700,
        maxWords: 2000,
        language,
        contentReq: 'This website is relevant to ' + topicsText + ' topics.',
        linkReq: 'Maximum 20% allow for plagiarism and AI, Grammar score should be minimum 85%.',
        sampleUrl,
        linkType: site.linkType || 'Dofollow',
        requireImages: true
      });

      let valBtn1 = await findLinkioButton(/validate offering/i, { requireEnabled: true, timeoutMs: 3000 });
      if (!valBtn1) {
        // One automatic recovery pass using clean whole integer price + re-synced Turnaround + Max Links = 1
        const retryPriceEl = findLinkioFieldByLabel(/base price/i, 'input') ||
          Array.from(document.querySelectorAll('input[placeholder="100.00"], input[name*="price" i], input[id*="price" i]')).find(isVisible) || null;
        const rawWhole = Math.round(Number(gpPrice > 0 ? gpPrice : liPrice) || 0);
        if (retryPriceEl && rawWhole > 0) {
          await mainWorldSetValue(retryPriceEl, String(rawWhole), true, true);
          await waitMs(220);
        }
        const retryTatEl = findLinkioFieldByLabel(/turnaround/i, 'input', retryPriceEl ? new Set([retryPriceEl]) : null);
        if (retryTatEl) {
          await mainWorldSetValue(retryTatEl, '7', true, true);
          await waitMs(180);
        }
        valBtn1 = await findLinkioButton(/validate offering/i, { requireEnabled: true, timeoutMs: 2500 });
      }
      if (!valBtn1) {
        if (!allowExisting) {
          const dupAtVal1 = findVisibleDuplicatePrompt(domainClean);
          if (dupAtVal1) {
            return {
              handled: true,
              ok: true,
              alreadyExists: true,
              message: dupAtVal1,
              stepsExecuted: 2,
              stepsTotal: 3
            };
          }
        }
        const mwInfo = diag1?.priceMw
          ? ('mw=' + (diag1.priceMw.ok ? 'ok' : (diag1.priceMw.error || 'fail')) + ',rp=' + (diag1.priceMw.hadReactProps ? 'y' : 'n') + ',oc=' + (diag1.priceMw.hasOnChange ? 'y' : 'n') + ',inv=' + (diag1.priceMw.invokedReactOnChange ? 'y' : 'n'))
          : 'mw=none';
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: '[v3.2.7] Offer 1 Validate disabled | Price="' + (diag1?.priceVal || '?') + '" (' + (diag1?.priceType || '?') + ', ' + mwInfo + ') | TAT="' + (diag1?.tatVal || '?') + '" | MaxLinks="' + (diag1?.maxLinksVal || '?') + '"' + (diag1?.errBox ? (' | ' + diag1.errBox) : '')
        };
      }
      clickElementRealistic(valBtn1);
      await waitMs(1100);
      if (!allowExisting) {
        const dupAfterVal1 = findVisibleDuplicatePrompt(domainClean);
        if (dupAfterVal1) {
          return {
            handled: true,
            ok: true,
            alreadyExists: true,
            message: dupAfterVal1,
            stepsExecuted: 2,
            stepsTotal: 3
          };
        }
      }

      // Branch: Link Insertion allowed vs Guest Post only
      if (allowLinkInsertion) {
        const addAnotherOfferBtn = await findLinkioButton(/add another offer/i, { requireEnabled: true, timeoutMs: 4500 });
        if (addAnotherOfferBtn) {
          clickElementRealistic(addAnotherOfferBtn);
          await waitMs(1000);

          // === PAGE 3: OFFERING 2 (LINK INSERTION) ===
          showPageToast('Linkio Page 3: Filling Link Insertion offer...', false);
          await fillLinkioOfferingForm({
            offeringTypeLabel: 'Link Insertion',
            currency: site.currency || 'USD',
            price: liPrice,
            turnaroundDays: 7,
            minWords: 0,
            maxWords: 0,
            language: '',
            contentReq: 'This website is relevant to ' + topicsText + ' topics.',
            linkReq: 'Targeted URL should be relevant to the website category.',
            sampleUrl,
            linkType: site.linkType || 'Dofollow',
            requireImages: false
          });

          const valBtn2 = await findLinkioButton(/validate offering/i, { requireEnabled: true, timeoutMs: 4000 });
          if (!valBtn2) {
            return {
              handled: true,
              ok: false,
              needsManualReview: true,
              error: 'Linkio Offer 2 (LI): "Validate Offering" stayed disabled.'
            };
          }
          clickElementRealistic(valBtn2);
          await waitMs(1100);
        } else {
          return {
            handled: true,
            ok: false,
            needsManualReview: true,
            error: 'Could not find "Add Another Offer" button after validating Offer 1.'
          };
        }
      }

      if (!autoSave) {
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Linkio offers filled & validated — Auto-Save is paused. Click Create Website manually.'
        };
      }

      // Click final Create / Add Website button (handles both 1-offer and 2-offer labels!)
      const finalBtn = await findLinkioButton(
        /(create|add)\\s*website\\s*(&|with)\\s*(1|2|\\d+)?\\s*offer/i,
        { requireEnabled: true, timeoutMs: 5000 }
      );
      if (!finalBtn) {
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Could not find final "Create Website & Offer(s)" button.'
        };
      }
      clickElementRealistic(finalBtn);
      await waitMs(1800);

      // Click "Add Another Website" on the success screen so next queued site starts fresh!
      const anotherSiteBtn = await findLinkioButton(/add another website/i, { timeoutMs: 6500 });
      if (anotherSiteBtn) {
        clickElementRealistic(anotherSiteBtn);
        await waitMs(1000);
      } else if (!allowExisting) {
        const dupAfterCreate = findVisibleDuplicatePrompt(domainClean);
        if (dupAfterCreate) {
          return {
            handled: true,
            ok: true,
            alreadyExists: true,
            message: dupAfterCreate,
            stepsExecuted: allowLinkInsertion ? 3 : 2,
            stepsTotal: allowLinkInsertion ? 3 : 2
          };
        }
      }

      return {
        handled: true,
        ok: true,
        clickedSubmit: true,
        stepsExecuted: allowLinkInsertion ? 3 : 2,
        stepsTotal: allowLinkInsertion ? 3 : 2
      };
    }

    return { handled: false };
  }

  // === Dedicated Exact Multi-Page Prensalink Publisher Automator ===
  const PRENSALINK_CONTACT_EMAIL = 'mudasser.amant@gmail.com';
  const PRENSALINK_COMMENT = 'Maximum 20% allow for plagiarism and AI, Grammar score should be minimum 85%';

  function convertToWholeEur(amount, currency) {
    const n = Number(amount) || 0;
    if (!Number.isFinite(n) || n <= 0) return 0;
    const cur = String(currency || 'USD').trim().toUpperCase();
    if (cur === 'EUR') return Math.max(1, Math.round(n));
    const rates = { USD: 1, EUR: 0.92, GBP: 0.79, CAD: 1.38, AUD: 1.52 };
    const fromRate = rates[cur] || 1;
    const inUsd = n / fromRate;
    return Math.max(1, Math.round(inUsd * 0.92));
  }

  function normalizePrensalinkLanguageCandidates(rawLang) {
    const low = String(rawLang || '').trim().toLowerCase();
    const map = [
      [['english', 'en'], ['English', 'ENGLISH']],
      [['spanish', 'espanol', 'español', 'es'], ['Spanish', 'SPANISH', 'Español']],
      [['german', 'deutsch', 'de'], ['German', 'GERMAN', 'Deutsch']],
      [['french', 'francais', 'français', 'fr'], ['French', 'FRENCH', 'Français']],
      [['italian', 'italiano', 'it'], ['Italian', 'ITALIAN', 'Italiano']],
      [['portuguese', 'portugues', 'português', 'pt'], ['Portuguese', 'PORTUGUESE', 'Português']],
      [['dutch', 'nl'], ['Dutch', 'DUTCH']],
      [['polish', 'pl'], ['Polish', 'POLISH']],
      [['turkish', 'tr'], ['Turkish', 'TURKISH']],
      [['romanian', 'ro'], ['Romanian', 'ROMANIAN']],
      [['catalan', 'ca'], ['Catalan', 'CATALAN']],
      [['arabic', 'ar'], ['Arabic', 'ARABIC']],
    ];
    for (const [keys, out] of map) {
      if (keys.includes(low)) return out;
    }
    if (rawLang && !/^(any|all|multi|unknown)$/i.test(low)) {
      return [rawLang.trim(), rawLang.trim().toUpperCase()];
    }
    return ['English', 'ENGLISH'];
  }

  function normalizePrensalinkCountryCandidates(rawCountry) {
    const raw = String(rawCountry || '').trim();
    const low = raw.toLowerCase();
    const map = [
      [['us', 'usa', 'united states', 'united states of america', 'america'], ['United States', 'USA', 'EE.UU.']],
      [['uk', 'gb', 'united kingdom', 'great britain', 'england'], ['United Kingdom', 'UK', 'Reino Unido']],
      [['es', 'spain', 'españa', 'espana'], ['Spain', 'España']],
      [['de', 'germany', 'deutschland'], ['Germany', 'Alemania']],
      [['fr', 'france', 'francia'], ['France', 'Francia']],
      [['it', 'italy', 'italia'], ['Italy', 'Italia']],
      [['pt', 'portugal'], ['Portugal']],
      [['nl', 'netherlands', 'holland'], ['Netherlands', 'Países Bajos']],
      [['pl', 'poland', 'polonia'], ['Poland', 'Polonia']],
      [['ca', 'canada', 'canadá'], ['Canada', 'Canadá']],
      [['au', 'australia'], ['Australia']],
      [['mx', 'mexico', 'méxico'], ['Mexico', 'México']],
      [['ar', 'argentina'], ['Argentina']],
      [['co', 'colombia'], ['Colombia']],
      [['cl', 'chile'], ['Chile']],
      [['pe', 'peru', 'perú'], ['Peru', 'Perú']],
      [['br', 'brazil', 'brasil'], ['Brazil', 'Brasil']],
      [['in', 'india'], ['India']],
      [['pk', 'pakistan'], ['Pakistan']],
      [['ie', 'ireland'], ['Ireland']],
      [['se', 'sweden'], ['Sweden']],
      [['no', 'norway'], ['Norway']],
      [['dk', 'denmark'], ['Denmark']],
      [['ch', 'switzerland'], ['Switzerland']],
      [['be', 'belgium'], ['Belgium']],
      [['at', 'austria'], ['Austria']],
    ];
    for (const [keys, out] of map) {
      if (keys.includes(low)) return out;
    }
    if (raw && !/^(global|worldwide|international|all|any)$/i.test(low)) {
      return [raw];
    }
    return ['United States', 'USA'];
  }

  function findPrensalinkControlByLabel(labelRegex, controlSelector, excludeSet) {
    const labels = Array.from(document.querySelectorAll('label, .form-label, legend, p, span, div'))
      .filter(el => {
        if (!isVisible(el) || el.closest('header, nav, footer, aside, #__sj_floating_toast, #__sj_recorder_bar')) return false;
        if (el.children.length > 2) return false;
        const txt = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
        return txt.length >= 3 && txt.length <= 70 && labelRegex.test(txt);
      })
      .sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);

    for (const lbl of labels) {
      // Explicit htmlFor link
      if (lbl.tagName.toLowerCase() === 'label' && lbl.htmlFor) {
        const linked = document.getElementById(lbl.htmlFor);
        if (linked && isVisible(linked) && (!excludeSet || !excludeSet.has(linked)) && linked.matches(controlSelector)) {
          return linked;
        }
      }
      // Walk up tight form-group / column container
      let node = lbl.parentElement;
      for (let depth = 0; depth < 3 && node && node !== document.body; depth++) {
        const matches = Array.from(node.querySelectorAll(controlSelector)).filter(el =>
          isVisible(el) &&
          !el.closest('header, nav, footer, aside, #__sj_floating_toast, #__sj_recorder_bar') &&
          (!excludeSet || !excludeSet.has(el))
        );
        if (matches.length === 1) return matches[0];
        if (matches.length > 1) {
          // Pick closest control right after the label in DOM order
          const after = matches.find(m => (lbl.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
          return after || matches[0];
        }
        node = node.parentElement;
      }
    }
    return null;
  }

  function findPrensalinkButton(textRegex, timeoutMs = 3500) {
    return new Promise(async resolve => {
      const start = Date.now();
      while (Date.now() - start <= timeoutMs) {
        const btns = Array.from(document.querySelectorAll('button, a, input[type="submit"], [role="button"]'))
          .filter(el => {
            if (!isVisible(el) || el.closest('#__sj_floating_toast, #__sj_recorder_bar')) return false;
            const txt = (el.innerText || el.textContent || el.value || '').replace(/\\s+/g, ' ').trim();
            return textRegex.test(txt);
          });
        if (btns.length > 0) {
          // Prefer exact button/input over broad links
          const btnTag = btns.find(b => b.tagName.toLowerCase() === 'button' || b.tagName.toLowerCase() === 'input');
          resolve(btnTag || btns[0]);
          return;
        }
        await waitMs(220);
      }
      resolve(null);
    });
  }

  function matchPrensalinkOption(options, candidates) {
    const cleanOpts = options.filter(o => {
      const low = o.label.toLowerCase();
      return o.label && !/^(select\\.{0,3}|choose|seleccione|selecciona|--|none|-)$/i.test(low);
    });
    for (const cand of candidates) {
      const cLow = String(cand || '').trim().toLowerCase();
      if (!cLow) continue;
      const exact = cleanOpts.find(o => o.label.toLowerCase() === cLow);
      if (exact) return exact;
    }
    for (const cand of candidates) {
      const cLow = String(cand || '').trim().toLowerCase();
      if (!cLow || cLow.length < 3) continue;
      const partial = cleanOpts.find(o => o.label.toLowerCase().includes(cLow) || cLow.includes(o.label.toLowerCase()));
      if (partial) return partial;
    }
    return null;
  }

  async function selectPrensalinkDropdown(controlEl, candidates, opts = {}) {
    if (!controlEl) return false;
    const tag = controlEl.tagName.toLowerCase();

    // Case 1: Native <select>
    if (tag === 'select') {
      const optionObjs = Array.from(controlEl.options || []).map((o, idx) => ({
        idx,
        value: o.value,
        label: (o.text || o.label || o.value || '').replace(/\\s+/g, ' ').trim()
      })).filter(o => !controlEl.options[o.idx]?.disabled);

      let picked = matchPrensalinkOption(optionObjs, candidates);
      if (!picked && opts.fallbackFirstValid) {
        picked = optionObjs.find(o => o.value && !/^(select\\.{0,3}|choose|seleccione|selecciona|--|0)$/i.test(o.label.toLowerCase()));
      }
      if (picked) {
        controlEl.value = picked.value;
        controlEl.dispatchEvent(new Event('input', { bubbles: true }));
        controlEl.dispatchEvent(new Event('change', { bubbles: true }));
        controlEl.dispatchEvent(new Event('blur', { bubbles: true }));
        await waitMs(220);
        return true;
      }
      return false;
    }

    // Case 2: Custom dropdown trigger (button, Select2, Bootstrap-select, Vue-Select, Multiselect, Choices)
    const curText = (controlEl.innerText || controlEl.textContent || controlEl.value || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    if (!opts.multiSelect && candidates.some(c => c && curText === String(c).toLowerCase())) {
      return true;
    }

    try { controlEl.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}
    clickElementRealistic(controlEl);
    await waitMs(380);

    const gatherVisibleOptionEls = () => {
      const openContainers = Array.from(document.querySelectorAll(
        '.dropdown-menu.show, .dropdown-menu, [role="listbox"], .select2-container--open, .select2-results__options, .multiselect__content-wrapper, .choices__list--dropdown, .vs__dropdown-menu, [data-headlessui-state="open"], [data-state="open"], .popover.show, .open > ul, .show > ul'
      )).filter(el => isVisible(el) && !el.closest('header, nav, footer, #__sj_floating_toast, #__sj_recorder_bar'));

      let rawEls = [];
      for (const cont of openContainers) {
        rawEls.push(...Array.from(cont.querySelectorAll('li, [role="option"], [role="menuitem"], .dropdown-item, .select2-results__option, .multiselect__option, .choices__item, label, a, button')));
      }
      if (rawEls.length === 0) {
        // Fallback: search sibling menu right next to trigger
        const parent = controlEl.closest('.dropdown, .btn-group, .select-wrapper, .form-group') || controlEl.parentElement;
        if (parent) {
          rawEls = Array.from(parent.querySelectorAll('li, [role="option"], .dropdown-item, label, a, button')).filter(el => el !== controlEl);
        }
      }

      const seen = new Set();
      return rawEls.filter(el => {
        if (!isVisible(el) || seen.has(el) || el === controlEl) return false;
        if (el.closest('header, nav, footer, #__sj_floating_toast, #__sj_recorder_bar')) return false;
        if (el.children.length > 2) return false;
        const txt = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
        if (!txt || txt.length > 90) return false;
        if (/^(select\\.{0,3}|search\\.{0,3}|no results|clear|close|done)$/i.test(txt)) return false;
        seen.add(el);
        return true;
      });
    };

    const pickCount = opts.multiSelect ? (opts.maxItems || 2) : 1;
    let pickedAny = false;
    const pickedTexts = new Set();

    const searchAndPickOne = async (candList, allowFirstFallback) => {
      // If a search input is visible inside open dropdown, type the primary candidate
      const searchBox = Array.from(document.querySelectorAll(
        '.select2-search__field, .bs-searchbox input, .dropdown-menu.show input[type="search"], .dropdown-menu.show input[type="text"], [role="listbox"] input, .choices__input--cloned, .multiselect__input, input[placeholder*="search" i], input[placeholder*="buscar" i]'
      )).find(el => isVisible(el) && el !== controlEl);

      if (searchBox && candList[0]) {
        setNativeValue(searchBox, String(candList[0]));
        await waitMs(300);
      }

      let optEls = gatherVisibleOptionEls();
      let mapped = optEls.map((el, idx) => ({
        idx,
        el,
        label: (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim()
      })).filter(o => !pickedTexts.has(o.label.toLowerCase()));

      let pick = matchPrensalinkOption(mapped, candList);
      if (!pick && searchBox) {
        // Clear search and retry matching against all visible options
        setNativeValue(searchBox, '');
        await waitMs(280);
        optEls = gatherVisibleOptionEls();
        mapped = optEls.map((el, idx) => ({
          idx,
          el,
          label: (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim()
        })).filter(o => !pickedTexts.has(o.label.toLowerCase()));
        pick = matchPrensalinkOption(mapped, candList);
      }
      if (!pick && allowFirstFallback && mapped.length > 0) {
        pick = mapped[0];
      }
      if (pick) {
        const innerCheck = pick.el.querySelector('input[type="checkbox"], input[type="radio"]');
        if (innerCheck) {
          if (!innerCheck.checked) clickElementRealistic(innerCheck);
        } else {
          clickElementRealistic(pick.el);
        }
        pickedTexts.add(pick.label.toLowerCase());
        pickedAny = true;
        await waitMs(250);
        return true;
      }
      return false;
    };

    if (opts.multiSelect) {
      const cList = candidates.filter(Boolean);
      for (let i = 0; i < cList.length && pickedTexts.size < pickCount; i++) {
        await searchAndPickOne([cList[i]], false);
      }
      if (!pickedAny) {
        await searchAndPickOne(['General', 'Technology', 'Business', 'Lifestyle', 'News', 'Marketing'], true);
      }
      // Close open multi-select dropdown cleanly
      try {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        await waitMs(150);
        const h1 = document.querySelector('h1, h2');
        if (h1 && isVisible(h1)) clickElementRealistic(h1);
      } catch {}
    } else {
      await searchAndPickOne(candidates, Boolean(opts.fallbackFirstValid));
    }

    await waitMs(200);
    return pickedAny;
  }

  function isPrensalinkPage1Visible() {
    const body = document.body?.innerText || '';
    return /media outlet name/i.test(body) && /submission email|publication example|media data/i.test(body);
  }

  function isPrensalinkStep2Visible() {
    const body = document.body?.innerText || '';
    return /sell link and\\/or mention insertions|new article with mention/i.test(body) ||
      (/step\\s*2/i.test(body) && /link insertion/i.test(body));
  }

  function isPrensalinkConfirmVisible() {
    const body = document.body?.innerText || '';
    return /received your new media|validate or reject the media|go to my media/i.test(body);
  }

  function isPrensalinkMyMediaVisible() {
    const body = document.body?.innerText || '';
    return /my media/i.test(body) && /\\+\\s*new media|add\\/edit media in bulk/i.test(body) && !isPrensalinkPage1Visible();
  }

  function findPrensalinkErrorBanner() {
    const errNodes = Array.from(document.querySelectorAll('.alert-danger, .alert, [role="alert"], .error, .text-danger, .text-red-500, .text-red-600'))
      .filter(el => isVisible(el) && !el.closest('#__sj_floating_toast, #__sj_recorder_bar, header, nav, footer'));
    for (const el of errNodes) {
      const t = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (/error:|complete the required|already|invalid|must use the same domain/i.test(t)) {
        return t.slice(0, 180);
      }
    }
    return '';
  }

  async function resolvePrensalinkSampleUrl(site, domainClean) {
    const hasValidPath = (uStr) => {
      try {
        const u = new URL(uStr);
        const h = u.hostname.toLowerCase().replace(/^www\\./, '');
        return (h === domainClean || h.endsWith('.' + domainClean)) && u.pathname && u.pathname.length > 1 && u.pathname !== '/';
      } catch {
        return false;
      }
    };

    if (site?.samplePostUrl && hasValidPath(site.samplePostUrl)) {
      return site.samplePostUrl.trim();
    }

    const fetched = await getLinkioSamplePostUrl(site);
    if (fetched && hasValidPath(fetched)) {
      return fetched.trim();
    }
    return '';
  }

  async function setPrensalinkCheckpoint(itemId, stage) {
    try {
      await chrome.runtime.sendMessage({
        type: 'SJ_STEP_CHECKPOINT',
        itemId: itemId || '',
        nextStepIndex: 0,
        platformStage: stage || ''
      });
    } catch {}
  }

  async function clearPrensalinkCheckpoint() {
    try {
      await chrome.runtime.sendMessage({ type: 'SJ_CLEAR_CHECKPOINT' });
    } catch {}
  }

  async function finishFromConfirmOrMyMedia(itemId) {
    // Screen 3: Confirmation ("We received your new media data..." -> GO TO MY MEDIA)
    if (isPrensalinkConfirmVisible()) {
      showPageToast('Prensalink: Going to My Media...', false);
      const goBtn = await findPrensalinkButton(/go to my media/i, 5000);
      if (goBtn) {
        await setPrensalinkCheckpoint(itemId, 'mymedia');
        clickElementRealistic(goBtn);
        const deadline = Date.now() + 8000;
        while (!isPrensalinkMyMediaVisible() && Date.now() < deadline) {
          await waitMs(250);
        }
        await clearPrensalinkCheckpoint();
      }
    }

    // Screen 4: My Media -> click "+ NEW MEDIA" so next queued site starts fresh on Page 1
    if (isPrensalinkMyMediaVisible()) {
      showPageToast('Prensalink: Opening + New Media for next site...', false);
      const newMediaBtn = await findPrensalinkButton(/^\\+?\\s*new media$/i, 4500);
      if (newMediaBtn) {
        clickElementRealistic(newMediaBtn);
        await waitMs(1200);
      }
    }

    return {
      handled: true,
      ok: true,
      clickedSubmit: true,
      stepsExecuted: 3,
      stepsTotal: 3
    };
  }

  async function runPrensalinkExactFlow({ site, platformId, autoSave, allowExisting, platformStage }) {
    const domainClean = String(site.domain || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\\/\\//i, '')
      .replace(/^www\\./i, '')
      .split('/')[0]
      .split('?')[0];
    const fullUrl = /^https?:\\/\\//i.test(String(site.url || '').trim())
      ? String(site.url).trim()
      : ('https://' + domainClean);

    // If background resumed after full-page reload on Confirmation / My Media
    if (platformStage === 'done' || platformStage === 'mymedia' || isPrensalinkConfirmVisible()) {
      return await finishFromConfirmOrMyMedia(site.id);
    }

    // If starting a fresh site while sitting on My Media list, click "+ NEW MEDIA" first
    if (!platformStage && isPrensalinkMyMediaVisible()) {
      const addBtn = await findPrensalinkButton(/^\\+?\\s*new media$/i, 3500);
      if (addBtn) {
        await setPrensalinkCheckpoint(site.id, 'start');
        clickElementRealistic(addBtn);
        const deadline = Date.now() + 8000;
        while (!isPrensalinkPage1Visible() && Date.now() < deadline) {
          await waitMs(250);
        }
        await clearPrensalinkCheckpoint();
      }
    }

    // === PAGE 1: NEW MEDIA ===
    if (isPrensalinkPage1Visible() && platformStage !== 'step2') {
      showPageToast('Prensalink Step 1: Filling ' + domainClean + '...', false);
      const usedInputs = new Set();

      // 1. Complete URL *
      const urlInput = findPrensalinkControlByLabel(/^url\\b/i, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])', usedInputs) ||
        Array.from(document.querySelectorAll('input[type="url"], input[name*="url" i]')).find(isVisible);
      if (urlInput) {
        usedInputs.add(urlInput);
        setNativeValue(urlInput, fullUrl);
        await waitMs(250);
      }

      // 2. Media outlet name (not a URL) *
      const nameInput = findPrensalinkControlByLabel(/media outlet name/i, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])', usedInputs) ||
        Array.from(document.querySelectorAll('input[name*="name" i], input[name*="outlet" i]')).find(el => isVisible(el) && !usedInputs.has(el));
      if (nameInput) {
        usedInputs.add(nameInput);
        setNativeValue(nameInput, domainClean);
        await waitMs(350);
      }

      // Check right away if Prensalink flags this domain as already added
      if (!allowExisting) {
        const dupEarly = await waitForDuplicatePrompt(domainClean, 900);
        if (dupEarly) {
          return { handled: true, ok: true, alreadyExists: true, message: dupEarly, stepsExecuted: 1, stepsTotal: 3 };
        }
      }

      // 3. Price (€, excl. tax) * — Guest Post price converted to EUR
      const gpEur = convertToWholeEur(Number(site.guestPostPrice) || 0, site.currency || 'USD');
      const priceInput = findPrensalinkControlByLabel(/^price\\b/i, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])', usedInputs) ||
        Array.from(document.querySelectorAll('input[name*="price" i], input[id*="price" i]')).find(el => isVisible(el) && !usedInputs.has(el));
      if (priceInput && gpEur > 0) {
        usedInputs.add(priceInput);
        setNativeValue(priceInput, String(gpEur));
        await waitMs(200);
      }

      // 4. Categories * (NEWSPAPER -> Blog)
      const catControl = findPrensalinkControlByLabel(/^categories\\b/i, 'select, button, [role="combobox"], .dropdown-toggle, .select2-selection, .multiselect, .choices, .vs__dropdown-toggle', usedInputs);
      if (catControl) {
        usedInputs.add(catControl);
        await selectPrensalinkDropdown(catControl, ['Blog', 'BLOG'], { fallbackFirstValid: false });
      }

      // 5. Language * (SPANISH -> website's language)
      const langCandidates = normalizePrensalinkLanguageCandidates(site.language);
      const langControl = findPrensalinkControlByLabel(/^language\\b/i, 'select, button, [role="combobox"], .dropdown-toggle, .select2-selection, .multiselect, .choices, .vs__dropdown-toggle', usedInputs);
      if (langControl) {
        usedInputs.add(langControl);
        await selectPrensalinkDropdown(langControl, langCandidates, { fallbackFirstValid: false });
      }

      // 6. Number of links * -> 1
      const numLinksInput = findPrensalinkControlByLabel(/number of links/i, 'input:not([type="hidden"]), select', usedInputs);
      if (numLinksInput) {
        usedInputs.add(numLinksInput);
        setNativeValue(numLinksInput, '1');
        await waitMs(150);
      }

      // 7. Media outlet country * -> website's country
      const countryCandidates = normalizePrensalinkCountryCandidates(site.country);
      const countryControl = findPrensalinkControlByLabel(/media outlet country/i, 'select, button, [role="combobox"], .dropdown-toggle, .select2-selection, .multiselect, .choices, .vs__dropdown-toggle', usedInputs);
      if (countryControl) {
        usedInputs.add(countryControl);
        await selectPrensalinkDropdown(countryControl, countryCandidates, { fallbackFirstValid: false });
        await waitMs(550);
      }

      // 8. Region * (required dropdown beside country — auto-select National/All/first valid if still SELECT...)
      const regionControl = findPrensalinkControlByLabel(/^region\\b/i, 'select, button, [role="combobox"], .dropdown-toggle, .select2-selection, .multiselect, .choices, .vs__dropdown-toggle', usedInputs);
      if (regionControl && !regionControl.disabled) {
        const regText = (regionControl.tagName.toLowerCase() === 'select'
          ? (regionControl.options[regionControl.selectedIndex]?.text || '')
          : (regionControl.innerText || regionControl.textContent || '')
        ).replace(/\\s+/g, ' ').trim();
        if (!regText || /select\\.{0,3}|choose|seleccione|none/i.test(regText)) {
          usedInputs.add(regionControl);
          await selectPrensalinkDropdown(regionControl, ['National', 'All', 'All regions', 'General', 'Global', ...countryCandidates], { fallbackFirstValid: true });
        }
      }

      // 9. Topics * (click SELECT... dropdown -> pick 1–2 relevant categories)
      const topicList = String(site.niche || 'General')
        .split(/[,/|;]+/)
        .map(t => t.trim())
        .filter(Boolean);
      const topicsControl = findPrensalinkControlByLabel(/^topics\\b/i, 'select, button, [role="combobox"], .dropdown-toggle, .select2-selection, .multiselect, .choices, .vs__dropdown-toggle, [tabindex="0"]', usedInputs);
      if (topicsControl) {
        usedInputs.add(topicsControl);
        await selectPrensalinkDropdown(topicsControl, [...topicList, 'General', 'Technology', 'Business'], { multiSelect: true, maxItems: 2, fallbackFirstValid: true });
      }

      // 10. Contact email -> mudasser.amant@gmail.com
      const contactEmailInput = findPrensalinkControlByLabel(/contact email/i, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])', usedInputs);
      if (contactEmailInput) {
        usedInputs.add(contactEmailInput);
        setNativeValue(contactEmailInput, PRENSALINK_CONTACT_EMAIL);
      }

      // 11. Submission email * -> mudasser.amant@gmail.com
      const subEmailInput = findPrensalinkControlByLabel(/submission email/i, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])', usedInputs);
      if (subEmailInput) {
        usedInputs.add(subEmailInput);
        setNativeValue(subEmailInput, PRENSALINK_CONTACT_EMAIL);
      }

      // 12. Conflictive topics -> No
      const conflictRadios = Array.from(document.querySelectorAll('input[type="radio"]')).filter(r => isVisible(r) && /conflict/i.test((r.closest('section, .card, div')?.parentElement?.innerText || '').slice(0, 200)));
      const noRadio = conflictRadios.find(r => {
        const lblTxt = (r.parentElement?.innerText || r.nextSibling?.textContent || r.value || '').toLowerCase();
        return /\\bno\\b|^0$|^false$/i.test(lblTxt.trim());
      });
      if (noRadio && !noRadio.checked) {
        clickElementRealistic(noRadio);
      }

      // 13. Link type (default Dofollow)
      const ltControl = findPrensalinkControlByLabel(/^link type\\b/i, 'select, button, [role="combobox"], .dropdown-toggle', usedInputs);
      if (ltControl) {
        usedInputs.add(ltControl);
        const wantLt = String(site.linkType || 'Dofollow').toLowerCase().includes('nofollow')
          ? ['Nofollow', 'NoFollow']
          : String(site.linkType || '').toLowerCase().includes('sponsor')
            ? ['Sponsored']
            : ['Dofollow', 'DoFollow'];
        await selectPrensalinkDropdown(ltControl, wantLt, { fallbackFirstValid: false });
      }

      // 14. Publication example * (real blog post URL with a path on the SAME domain)
      showPageToast('Finding live blog post on ' + domainClean + '...', false);
      const sampleUrl = await resolvePrensalinkSampleUrl(site, domainClean);
      const pubExInput = findPrensalinkControlByLabel(/publication example/i, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])', usedInputs);
      if (!sampleUrl) {
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Prensalink requires a blog post URL (with path) for Publication example on ' + domainClean + '. Add a Sample Post URL in Master Inventory.'
        };
      }
      if (pubExInput) {
        usedInputs.add(pubExInput);
        setNativeValue(pubExInput, sampleUrl);
        await waitMs(220);
      }

      // 15. Additional comments
      const commentEl = findPrensalinkControlByLabel(/additional comments?/i, 'textarea, input[type="text"]', usedInputs) ||
        Array.from(document.querySelectorAll('textarea')).find(el => isVisible(el) && !usedInputs.has(el));
      if (commentEl) {
        usedInputs.add(commentEl);
        setNativeValue(commentEl, PRENSALINK_COMMENT);
        await waitMs(200);
      }

      // Click NEXT
      const nextBtn = await findPrensalinkButton(/^next$/i, 4000);
      if (!nextBtn) {
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Prensalink Step 1: Could not find NEXT button.'
        };
      }

      await setPrensalinkCheckpoint(site.id, 'step2');
      clickElementRealistic(nextBtn);

      const s2Deadline = Date.now() + 9000;
      while (!isPrensalinkStep2Visible() && !isPrensalinkConfirmVisible() && Date.now() < s2Deadline) {
        if (!allowExisting) {
          const dupAfterNext = findVisibleDuplicatePrompt(domainClean);
          if (dupAfterNext) {
            await clearPrensalinkCheckpoint();
            return { handled: true, ok: true, alreadyExists: true, message: dupAfterNext, stepsExecuted: 1, stepsTotal: 3 };
          }
        }
        const errText = findPrensalinkErrorBanner();
        if (errText && Date.now() > s2Deadline - 7800) {
          await clearPrensalinkCheckpoint();
          if (!allowExisting && isDuplicateSiteMessage(errText)) {
            return { handled: true, ok: true, alreadyExists: true, message: extractDuplicateSnippet(errText), stepsExecuted: 1, stepsTotal: 3 };
          }
          return {
            handled: true,
            ok: false,
            needsManualReview: true,
            error: 'Prensalink Step 1 error: ' + errText
          };
        }
        await waitMs(250);
      }
      await clearPrensalinkCheckpoint();

      if (!isPrensalinkStep2Visible() && !isPrensalinkConfirmVisible()) {
        const errFinal = findPrensalinkErrorBanner();
        if (!allowExisting && errFinal && isDuplicateSiteMessage(errFinal)) {
          return { handled: true, ok: true, alreadyExists: true, message: extractDuplicateSnippet(errFinal), stepsExecuted: 1, stepsTotal: 3 };
        }
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Prensalink did not move to Step 2 after clicking NEXT.' + (errFinal ? (' ' + errFinal) : '')
        };
      }
    }

    // === PAGE 2: STEP 2 (LINK INSERTION PRICE IN EUR -> SAVE) ===
    if (isPrensalinkStep2Visible()) {
      showPageToast('Prensalink Step 2: Link Insertion price...', false);
      const liEur = convertToWholeEur(Number(site.linkInsertionPrice) || 0, site.currency || 'USD');
      if (liEur > 0) {
        // Locate specifically the "Link insertion" table row input (NOT Mention insertion!)
        const liRow = Array.from(document.querySelectorAll('tr, .row, div')).find(el => {
          if (!isVisible(el)) return false;
          const t = (el.innerText || '').replace(/\\s+/g, ' ').trim();
          const hasInput = Boolean(el.querySelector('input[type="text"], input[type="number"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])'));
          return hasInput && /^link insertion\\b/i.test(t) && !/mention/i.test(t) && t.length < 120;
        });
        const liInput = liRow
          ? liRow.querySelector('input[type="text"], input[type="number"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')
          : findPrensalinkControlByLabel(/^link insertion\\b/i, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])');
        if (liInput) {
          setNativeValue(liInput, String(liEur));
          await waitMs(250);
        }
      }

      if (!autoSave) {
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Prensalink Step 2 ready — Auto-Save is paused. Click SAVE manually.'
        };
      }

      const saveBtn = await findPrensalinkButton(/^save$/i, 4000);
      if (!saveBtn) {
        return {
          handled: true,
          ok: false,
          needsManualReview: true,
          error: 'Prensalink Step 2: Could not find SAVE button.'
        };
      }

      await setPrensalinkCheckpoint(site.id, 'done');
      clickElementRealistic(saveBtn);

      const doneDeadline = Date.now() + 9000;
      while (!isPrensalinkConfirmVisible() && !isPrensalinkMyMediaVisible() && Date.now() < doneDeadline) {
        if (!allowExisting) {
          const dupAfterSave = findVisibleDuplicatePrompt(domainClean);
          if (dupAfterSave) {
            await clearPrensalinkCheckpoint();
            return { handled: true, ok: true, alreadyExists: true, message: dupAfterSave, stepsExecuted: 2, stepsTotal: 3 };
          }
        }
        await waitMs(250);
      }
      await clearPrensalinkCheckpoint();

      return await finishFromConfirmOrMyMedia(site.id);
    }

    if (isPrensalinkConfirmVisible() || isPrensalinkMyMediaVisible()) {
      return await finishFromConfirmOrMyMedia(site.id);
    }

    return { handled: false };
  }
})();
`;

  const readmeTxt = `SemitynJournal Multi-Platform Chrome Extension (v3.3.0)
=========================================================
Works in: Google Chrome (all profiles), Microsoft Edge, Brave, Opera, Vivaldi, AdsPower, Dolphin Anty.

Install Steps (Free, 30 seconds):
1. Extract this ZIP into a permanent folder on your computer.
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" in the top-right corner.
4. Click "Load unpacked" and select the extracted folder.
5. Push campaigns for any platform from SemitynJournal, pick the platform in the Extension dropdown, and click "Start Auto".
`;

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('popup.html', popupHtml);
  zip.file('popup.css', popupCss);
  zip.file('popup.js', popupJs);
  zip.file('content.js', contentJs);
  zip.file('background.js', backgroundJs);
  zip.file('README.txt', readmeTxt);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
