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
    version: '2.2.0',
    description:
      'Auto-fills and submits publisher websites & prices 1-by-1 across link-building marketplaces using your logged-in browser session.',
    permissions: ['activeTab', 'scripting', 'storage', 'tabs'],
    host_permissions: ['https://*/*', 'http://*/*'],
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
        <div class="brand">SemitynJournal</div>
        <div class="sub" id="profileTag">Extension Bridge</div>
      </div>
      <span class="conn-badge" id="connStatus">Ready</span>
    </header>

    <div class="tabs">
      <button class="tab active" data-tab="runner">Campaign Runner</button>
      <button class="tab" data-tab="setup">Sync &amp; Browser</button>
      <button class="tab" data-tab="offline">JSON Bundle</button>
    </div>

    <section id="tab-runner" class="panel active">
      <div class="row-between">
        <button id="syncBtn" class="btn btn-primary">Sync Active Queue</button>
        <button id="scanBtn" class="btn btn-secondary">Scan Existing Sites</button>
      </div>

      <div id="campaignMeta" class="meta-box">
        <div class="meta-line"><strong>Campaign:</strong> <span id="campName">Not synced yet</span></div>
        <div class="meta-line"><strong>Platform:</strong> <span id="campPlatform">—</span></div>
        <div class="meta-line"><strong>Duplicate Rule:</strong> <span id="campPolicy">—</span></div>
        <div class="meta-line"><strong>Queue:</strong> <span id="campCounts">0 pending / 0 total</span></div>
      </div>

      <div class="controls-grid">
        <label class="toggle-row">
          <input type="checkbox" id="autoSaveCheck" checked />
          <span>Auto-click Save / Submit button</span>
        </label>
        <label class="delay-row">
          <span>Delay (sec):</span>
          <input type="number" id="delayInput" min="1" max="60" value="4" />
        </label>
      </div>

      <div class="action-bar">
        <button id="fillOneBtn" class="btn btn-secondary">Fill Next 1</button>
        <button id="startLoopBtn" class="btn btn-accent">Start Auto</button>
        <button id="markDoneBtn" class="btn btn-secondary" title="Mark top pending site as Added after manual review">Mark Added</button>
        <button id="stopLoopBtn" class="btn btn-danger" disabled>Stop</button>
      </div>

      <div class="queue-header">Next Up in Queue</div>
      <div id="queueList" class="queue-list">
        <div class="empty-msg">Click "Sync Active Queue" to load sites from SemitynJournal.</div>
      </div>

      <div id="logBox" class="log-box">Ready. Log into your platform tab and open the Add Site form.</div>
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
        <button id="saveConfigBtn" class="btn btn-primary">Save Settings</button>
        <button id="highlightBtn" class="btn btn-secondary">Test Form Fields</button>
      </div>
      <p class="hint">
        Install this exact ZIP in any Chromium browser (Chrome, Edge, Brave, Opera, AdsPower, Dolphin Anty). Each browser can keep its own logged-in platform accounts.
      </p>
    </section>

    <section id="tab-offline" class="panel">
      <label class="field-label">Paste Campaign JSON Bundle (Offline Mode)
        <textarea id="bundleInput" rows="7" placeholder='{"platform":{...},"items":[...]}'></textarea>
      </label>
      <button id="loadBundleBtn" class="btn btn-primary">Load Offline Bundle</button>
      <p class="hint">
        If your workspace container sleeps or you prefer offline mode, export a Campaign Bundle from SemitynJournal and paste it here.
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
  width: 390px;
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
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 12px;
}
.toggle-row { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.delay-row { display: flex; align-items: center; gap: 6px; }
.delay-row input {
  width: 54px;
  padding: 4px 6px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 12px;
}
.action-bar { display: flex; gap: 6px; margin-bottom: 10px; }
.queue-header { font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 4px; }
.queue-list {
  max-height: 148px;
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

  const popupJs = `const DEFAULT_CONFIG = ${JSON.stringify(defaultConfig, null, 2)};

let state = {
  config: { ...DEFAULT_CONFIG },
  campaign: null,
  platform: null,
  knownDomains: [],
  items: [],
  running: false,
  stopRequested: false
};

function log(msg) {
  const box = document.getElementById('logBox');
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  box.textContent = '[' + time + '] ' + msg;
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

async function applyBridgePayload(data) {
  if (!data || !data.campaign) return false;
  if (data.appUrl && data.syncToken) {
    state.config.appUrl = String(data.appUrl).replace(/\\/+$/, '');
    state.config.syncToken = String(data.syncToken).trim();
    document.getElementById('appUrlInput').value = state.config.appUrl;
    document.getElementById('syncTokenInput').value = state.config.syncToken;
    await chrome.storage.local.set({ sjConfig: state.config });
  }
  state.campaign = data.campaign;
  state.platform = data.platform;
  state.items = Array.isArray(data.items) ? data.items : [];
  state.knownDomains = (data.knownDomains || []).map(normalizeDomain);
  if (state.platform) {
    document.getElementById('autoSaveCheck').checked = state.platform.autoSaveEnabled !== false;
    document.getElementById('delayInput').value = state.platform.delaySeconds || 4;
  }
  await persistQueue();
  renderQueue();
  return true;
}

async function pullFromOpenAppTab() {
  try {
    const allTabs = await chrome.tabs.query({});
    for (const t of allTabs) {
      if (!t.id || !t.url || !t.url.startsWith('http')) continue;
      try {
        const res = await chrome.tabs.sendMessage(t.id, { type: 'READ_WEB_QUEUE' });
        if (res && res.ok && res.payload && res.payload.campaign) {
          const existingPushedAt = Number(state.campaign?._pushedAt || 0);
          const incomingPushedAt = Number(res.payload.pushedAt || Date.now());
          if (!state.campaign || incomingPushedAt >= existingPushedAt || res.payload.campaign.id !== state.campaign.id) {
            res.payload.campaign._pushedAt = incomingPushedAt;
            await applyBridgePayload(res.payload);
            return true;
          }
        }
      } catch {
        // Tab does not have SemitynJournal bridge data
      }
    }
  } catch {
    // Ignore tab query failure
  }
  return false;
}

async function loadLocalState() {
  const stored = await chrome.storage.local.get(['sjConfig', 'sjCampaign', 'sjPlatform', 'sjItems', 'sjKnown']);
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
  if (stored.sjCampaign) state.campaign = stored.sjCampaign;
  if (stored.sjPlatform) state.platform = stored.sjPlatform;
  if (Array.isArray(stored.sjItems)) state.items = stored.sjItems;
  if (Array.isArray(stored.sjKnown)) state.knownDomains = stored.sjKnown;

  document.getElementById('appUrlInput').value = state.config.appUrl || '';
  document.getElementById('syncTokenInput').value = state.config.syncToken || '';
  document.getElementById('browserProfileInput').value = state.config.browserProfile || 'Chrome Profile 1';
  document.getElementById('profileTag').textContent = state.config.browserProfile || 'Extension Bridge';
  if (state.platform) {
    document.getElementById('autoSaveCheck').checked = state.platform.autoSaveEnabled !== false;
    document.getElementById('delayInput').value = state.platform.delaySeconds || 4;
  }
  renderQueue();

  // Auto-sync immediately when popup opens: check open SemitynJournal tab first, then server bridge
  const pulledFromTab = await pullFromOpenAppTab();
  if (pulledFromTab) {
    document.getElementById('connStatus').textContent = 'Synced';
    log('Loaded ' + state.items.length + ' site(s) for ' + state.campaign.platformName + '.');
  }
  await syncQueue({ silentIfLocalExists: true });
}

function renderQueue() {
  const campName = document.getElementById('campName');
  const campPlatform = document.getElementById('campPlatform');
  const campPolicy = document.getElementById('campPolicy');
  const campCounts = document.getElementById('campCounts');
  const list = document.getElementById('queueList');

  if (!state.campaign) {
    campName.textContent = 'Not synced yet';
    campPlatform.textContent = '—';
    campPolicy.textContent = '—';
    campCounts.textContent = '0 pending / 0 total';
    return;
  }

  campName.textContent = state.campaign.name;
  campPlatform.textContent = state.campaign.platformName + ' (' + (state.campaign.browserProfile || 'Any browser') + ')';
  campPolicy.textContent = state.campaign.duplicatePolicy === 'update_or_readd'
    ? 'Update Price / Re-Add if Exists'
    : 'Skip if Already Exists';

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

async function persistQueue() {
  await chrome.storage.local.set({
    sjCampaign: state.campaign,
    sjPlatform: state.platform,
    sjItems: state.items,
    sjKnown: state.knownDomains
  });
}

async function syncQueue(opts = {}) {
  // Always check open SemitynJournal tabs first on manual click too
  if (!opts.silentIfLocalExists) {
    const tabLoaded = await pullFromOpenAppTab();
    if (tabLoaded) {
      document.getElementById('connStatus').textContent = 'Synced';
      log('Loaded ' + state.items.length + ' site(s) from open SemitynJournal tab.');
    }
  }

  const baseUrl = (state.config.appUrl || '').replace(/\\/+$/, '');
  const token = (state.config.syncToken || '').trim();
  if (!baseUrl || !token) {
    if (!state.campaign) log('Enter App URL and Sync Token in Sync & Browser tab.');
    return;
  }
  document.getElementById('connStatus').textContent = 'Syncing...';
  try {
    const res = await fetch(baseUrl + '/api/extension/queue?token=' + encodeURIComponent(token));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sync failed');
    if (!data.campaign) {
      if (state.campaign && state.items.length > 0) {
        document.getElementById('connStatus').textContent = 'Synced';
        if (!opts.silentIfLocalExists) {
          log('Queue ready (' + state.items.length + ' site(s) synced from app tab).');
        }
      } else {
        document.getElementById('connStatus').textContent = 'Connected';
        log('Connected, but no active campaign is pushed yet. Click "Push to Extension" in SemitynJournal.');
      }
      return;
    }
    await applyBridgePayload(data);
    document.getElementById('connStatus').textContent = 'Synced';
    log('Loaded ' + state.items.length + ' site(s) for ' + state.campaign.platformName);
  } catch (err) {
    if (state.campaign && state.items.length > 0) {
      document.getElementById('connStatus').textContent = 'Local Ready';
      if (!opts.silentIfLocalExists) {
        log('Using browser-synced queue (' + state.items.length + ' site(s)).');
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

async function reportItemStatus(item, status, message) {
  item.status = status;
  item.message = message;
  await persistQueue();
  renderQueue();

  const baseUrl = (state.config.appUrl || '').replace(/\\/+$/, '');
  const token = (state.config.syncToken || '').trim();
  if (!baseUrl || !token || !state.campaign) return;
  try {
    await fetch(baseUrl + '/api/extension/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sync-token': token },
      body: JSON.stringify({
        campaignId: state.campaign.id,
        platformId: state.campaign.platformId,
        itemId: item.id,
        domain: item.domain,
        status,
        message,
        browserProfile: state.config.browserProfile
      })
    });
  } catch {
    // Keep local progress if offline
  }
}

async function scanCurrentTab() {
  try {
    const resp = await sendTabMessage({
      type: 'SCAN_DOMAINS',
      rowSelector: state.platform?.selectors?.existingDomainRow || ''
    });
    const found = Array.from(new Set((resp?.domains || []).map(normalizeDomain).filter(Boolean)));
    state.knownDomains = Array.from(new Set([...state.knownDomains, ...found]));
    await persistQueue();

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

async function processNextSite() {
  const next = state.items.find(i => i.status === 'pending');
  if (!next) {
    log('All queued sites processed.');
    return false;
  }

  const dom = normalizeDomain(next.domain);
  const existsOnPlatform = state.knownDomains.includes(dom);
  const policy = state.campaign?.duplicatePolicy || 'skip_existing';

  if (existsOnPlatform && policy === 'skip_existing') {
    await reportItemStatus(next, 'already_listed', 'Skipped: Already listed on platform');
    log('Skipped existing: ' + dom);
    return true;
  }

  const autoSave = document.getElementById('autoSaveCheck').checked;
  try {
    const result = await sendTabMessage({
      type: 'FILL_SITE',
      site: next,
      selectors: state.platform?.selectors || {},
      autoSave
    });

    if (!result || !result.ok) {
      if (result?.needsManualReview) {
        next.message = result.error || 'Complete highlighted dropdowns & click Save';
        await persistQueue();
        renderQueue();
        log('Review needed for ' + dom + ': ' + (result.error || 'Finish highlighted fields & click Mark Added'));
        return false;
      }
      await reportItemStatus(next, 'failed', result?.error || 'Could not locate form fields on tab');
      log('Failed ' + dom + ': ' + (result?.error || 'Form fields not found'));
      return true;
    }

    const finalStatus = existsOnPlatform && policy === 'update_or_readd' ? 'updated' : 'added';
    const note = autoSave
      ? (result.clickedSubmit ? 'Auto-filled & submitted via ' + state.config.browserProfile : 'Filled; click Save manually')
      : 'Auto-filled (Auto-Save paused)';
    await reportItemStatus(next, finalStatus, note);
    log((finalStatus === 'updated' ? 'Updated ' : 'Submitted ') + dom);
    return true;
  } catch (err) {
    await reportItemStatus(next, 'failed', err.message);
    log('Error ' + dom + ': ' + err.message);
    return true;
  }
}

async function startLoop() {
  if (state.running) return;
  state.running = true;
  state.stopRequested = false;
  document.getElementById('startLoopBtn').disabled = true;
  document.getElementById('stopLoopBtn').disabled = false;

  const delaySec = Math.max(1, Number(document.getElementById('delayInput').value) || 4);
  while (!state.stopRequested) {
    const hadMore = await processNextSite();
    if (!hadMore) break;
    const stillPending = state.items.some(i => i.status === 'pending');
    if (!stillPending || state.stopRequested) break;
    log('Waiting ' + delaySec + 's before next site...');
    await new Promise(r => setTimeout(r, delaySec * 1000));
  }

  state.running = false;
  document.getElementById('startLoopBtn').disabled = false;
  document.getElementById('stopLoopBtn').disabled = true;
}

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});

document.getElementById('syncBtn').addEventListener('click', syncQueue);
document.getElementById('scanBtn').addEventListener('click', scanCurrentTab);
document.getElementById('fillOneBtn').addEventListener('click', processNextSite);
document.getElementById('startLoopBtn').addEventListener('click', startLoop);
document.getElementById('markDoneBtn').addEventListener('click', async () => {
  const next = state.items.find(i => i.status === 'pending' || i.status === 'failed');
  if (!next) {
    log('No pending site to mark.');
    return;
  }
  await reportItemStatus(next, 'added', 'Confirmed manually via ' + state.config.browserProfile);
  log('Marked ' + next.domain + ' as Added.');
});
document.getElementById('stopLoopBtn').addEventListener('click', () => {
  state.stopRequested = true;
  log('Stopping after current site...');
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

document.getElementById('loadBundleBtn').addEventListener('click', async () => {
  try {
    const parsed = JSON.parse(document.getElementById('bundleInput').value);
    state.campaign = parsed.campaign;
    state.platform = parsed.platform;
    state.items = parsed.items || [];
    state.knownDomains = (parsed.knownDomains || []).map(normalizeDomain);
    await persistQueue();
    renderQueue();
    document.querySelector('.tab[data-tab="runner"]').click();
    log('Offline bundle loaded (' + state.items.length + ' sites).');
  } catch (err) {
    log('Invalid JSON bundle: ' + err.message);
  }
});

loadLocalState();
`;

  const contentJs = `(function () {
  if (window.__semitynJournalLoaded) return;
  window.__semitynJournalLoaded = true;

  async function saveBridgeQueueToExtensionStorage(payload) {
    if (!payload || !payload.campaign || !Array.isArray(payload.items)) return;
    try {
      const stored = await chrome.storage.local.get(['sjConfig']);
      const nextConfig = {
        ...(stored.sjConfig || {}),
        ...(payload.appUrl ? { appUrl: String(payload.appUrl).replace(/\\/+$/, '') } : {}),
        ...(payload.syncToken ? { syncToken: String(payload.syncToken).trim() } : {})
      };
      const camp = { ...payload.campaign, _pushedAt: payload.pushedAt || Date.now() };
      await chrome.storage.local.set({
        sjConfig: nextConfig,
        sjCampaign: camp,
        sjPlatform: payload.platform || null,
        sjItems: payload.items,
        sjKnown: Array.isArray(payload.knownDomains) ? payload.knownDomains : []
      });
    } catch {
      // Ignore storage failures
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === 'SEMITYNJOURNAL_WEB' && event.data.type === 'PUSH_QUEUE') {
      saveBridgeQueueToExtensionStorage(event.data.payload).then(() => {
        window.postMessage(
          {
            source: 'SEMITYNJOURNAL_EXT',
            type: 'PUSH_QUEUE_ACK',
            count: event.data.payload?.items?.length || 0
          },
          '*'
        );
      });
    }
  });

  try {
    const rawQueue = window.localStorage.getItem('semitynjournal_bridge_queue');
    if (rawQueue) {
      const parsed = JSON.parse(rawQueue);
      if (parsed && parsed.campaign && Array.isArray(parsed.items)) {
        saveBridgeQueueToExtensionStorage(parsed);
      }
    }
  } catch {
    // Ignore localStorage access restrictions
  }

  function setNativeValue(el, value) {
    if (!el) return false;
    el.focus();
    const tag = el.tagName.toLowerCase();
    if (tag === 'select') {
      const target = String(value || '').toLowerCase();
      const options = Array.from(el.options || []);
      const exact = options.find(o => o.text.toLowerCase() === target || o.value.toLowerCase() === target);
      const partial = exact || options.find(o => o.text.toLowerCase().includes(target) || target.includes(o.text.toLowerCase()));
      if (partial) {
        el.value = partial.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      }
      return false;
    }

    const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(el, String(value ?? ''));
    } else {
      el.value = String(value ?? '');
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !el.disabled && el.type !== 'hidden';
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
      const nearLabel = cursor.querySelector('label, .label, .form-label, legend, h1, h2, h3, h4, strong');
      if (nearLabel) txt += ' ' + nearLabel.textContent;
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

  function findField(customSelector, keywords, allowedTags) {
    if (customSelector && customSelector.trim()) {
      const explicit = document.querySelector(customSelector.trim());
      if (explicit && isVisible(explicit)) return explicit;
    }
    const candidates = Array.from(document.querySelectorAll(allowedTags || 'input, textarea, select')).filter(isVisible);
    for (const kw of keywords) {
      const match = candidates.find(el => findLabelText(el).includes(kw));
      if (match) return match;
    }
    return null;
  }

  function findSubmitButton(customSelector) {
    if (customSelector && customSelector.trim()) {
      const explicit = document.querySelector(customSelector.trim());
      if (explicit && isVisible(explicit)) return explicit;
    }
    const buttons = Array.from(document.querySelectorAll('button, input[type="submit"], a.btn')).filter(isVisible);
    const submitKeywords = ['save', 'submit', 'add site', 'add website', 'create', 'publish', 'continuar', 'guardar', 'next'];
    for (const kw of submitKeywords) {
      const btn = buttons.find(b => (b.textContent || b.value || '').toLowerCase().includes(kw));
      if (btn) return btn;
    }
    return buttons.find(b => b.type === 'submit') || null;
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

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'READ_WEB_QUEUE') {
      try {
        const raw = window.localStorage.getItem('semitynjournal_bridge_queue');
        if (raw) {
          const payload = JSON.parse(raw);
          sendResponse({ ok: Boolean(payload?.campaign), payload });
          return true;
        }
      } catch {
        // Ignore storage error
      }
      sendResponse({ ok: false });
      return true;
    }

    if (msg.type === 'SCAN_DOMAINS') {
      sendResponse({ ok: true, domains: extractDomains(msg.rowSelector) });
      return true;
    }

    if (msg.type === 'HIGHLIGHT_FIELDS') {
      const sel = msg.selectors || {};
      const fields = [
        findField(sel.urlInput, ['root url', 'example.com', 'website', 'domain', 'url', 'site'], 'input'),
        findField(sel.gpPriceInput, ['guest post', 'article price', 'post price', 'price', 'precio'], 'input'),
        findField(sel.liPriceInput, ['link insertion', 'niche edit', 'insertion'], 'input'),
        findField(sel.nicheInput, ['niche', 'category', 'topic', 'categor', 'typology'], 'input, select'),
        findField(sel.languageInput, ['language', 'lang', 'idioma'], 'input, select'),
        findField(sel.notesInput, ['note', 'guideline', 'requirement', 'description'], 'textarea, input'),
        findSubmitButton(sel.submitButton)
      ].filter(Boolean);

      fields.forEach(el => {
        el.style.outline = '2px solid #1d4ed8';
        el.style.outlineOffset = '2px';
      });
      sendResponse({ ok: true, matchedCount: fields.length });
      return true;
    }

    if (msg.type === 'FILL_SITE') {
      (async () => {
        const site = msg.site || {};
        const sel = msg.selectors || {};

        function selectSmartOption(selectEl, preferredValues, fallbackFirstValid) {
          if (!selectEl || selectEl.tagName.toLowerCase() !== 'select') return false;
          const opts = Array.from(selectEl.options || []).filter(o => !o.disabled && String(o.value || '').trim() !== '');
          if (opts.length === 0) return false;
          for (const pref of preferredValues) {
            const p = String(pref || '').toLowerCase().trim();
            if (!p) continue;
            const exact = opts.find(o => o.text.toLowerCase().trim() === p || o.value.toLowerCase().trim() === p);
            if (exact) {
              selectEl.value = exact.value;
              selectEl.dispatchEvent(new Event('change', { bubbles: true }));
              selectEl.dispatchEvent(new Event('blur', { bubbles: true }));
              return true;
            }
            const partial = opts.find(o => o.text.toLowerCase().includes(p) || p.includes(o.text.toLowerCase()));
            if (partial) {
              selectEl.value = partial.value;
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

        function triggerConditionalTogglesAndDropdowns() {
          // 1. Handle visible <select> elements cleanly based on label context
          const selects = Array.from(document.querySelectorAll('select')).filter(isVisible);
          for (const sEl of selects) {
            const lbl = findLabelText(sEl);
            if (/typolog|media type|type/i.test(lbl)) {
              selectSmartOption(sEl, ['blog', 'newspaper', 'magazine', 'digital', 'web'], true);
            } else if (/language|idioma|lang/i.test(lbl)) {
              selectSmartOption(sEl, [site.language || 'English', 'english', 'en'], true);
            } else if (/country|país|pais|region/i.test(lbl)) {
              selectSmartOption(sEl, [site.country || 'United States', 'global', 'international', 'united states', 'us'], true);
            } else if (/categor|niche|topic|thematic|temática/i.test(lbl)) {
              selectSmartOption(sEl, [site.niche || 'General', 'general', 'news', 'business', 'technology'], true);
            } else if (/dofollow|follow|sponsored|accept|guest|link/i.test(lbl) && !/casino|cbd|adult|gambl|crypto|bet/i.test(lbl)) {
              const prefer = (site.linkType || 'Dofollow').toLowerCase();
              selectSmartOption(sEl, [prefer, 'dofollow', 'do follow', 'yes', 'sí', 'true', '1'], false);
            }
          }

          // 2. Click Yes / Dofollow radios, checkboxes, or toggle labels so conditional Price inputs appear
          const wantDofollow = String(site.linkType || 'Dofollow').toLowerCase() !== 'nofollow';
          const inputs = Array.from(document.querySelectorAll('input[type="radio"], input[type="checkbox"]')).filter(isVisible);
          for (const inp of inputs) {
            const groupEl = inp.closest('fieldset, .form-group, .mb-3, .mb-4, div');
            const groupTxt = (groupEl ? groupEl.textContent : findLabelText(inp)).toLowerCase();
            const selfTxt = findLabelText(inp);
            const isSensitive = /casino|gambl|bet|cbd|cannabis|adult|porn|crypto|forex|dating|pharma|erotic/i.test(groupTxt);
            if (isSensitive) continue;

            const isLinkOrSponsored = /dofollow|do follow|do-follow|follow link|sponsored|accept|guest post|link insertion|sell|publication/i.test(groupTxt);
            if (!isLinkOrSponsored) continue;

            if (inp.type === 'radio') {
              const wantsYes = wantDofollow ? /\\byes\\b|\\bsí\\b|\\bsi\\b|dofollow|do follow|accept/i.test(selfTxt) : /nofollow|\\bno\\b/i.test(selfTxt);
              if (wantsYes && !inp.checked) {
                inp.click();
              }
            } else if (inp.type === 'checkbox') {
              const isTermsOrConfirm = /dofollow|sponsored|accept|publish/i.test(selfTxt);
              if (isTermsOrConfirm && wantDofollow && !inp.checked) {
                inp.click();
              }
            }
          }

          // 3. Also check button-style Yes/Dofollow toggles (e.g. headless toggle buttons)
          const toggleBtns = Array.from(document.querySelectorAll('button[role="switch"], button[role="radio"], [role="radio"], label.btn')).filter(isVisible);
          for (const btn of toggleBtns) {
            const box = btn.closest('fieldset, .form-group, .mb-3, div');
            const boxTxt = (box ? box.textContent : '').toLowerCase();
            if (/casino|gambl|bet|cbd|adult|crypto/i.test(boxTxt)) continue;
            if (/dofollow|do follow|sponsored|follow link/i.test(boxTxt)) {
              const btnTxt = (btn.textContent || '').toLowerCase().trim();
              const isOffSwitch = btn.getAttribute('role') === 'switch' && btn.getAttribute('aria-checked') === 'false';
              const isYesOption = /^yes$|^sí$|^dofollow$/i.test(btnTxt) && btn.getAttribute('aria-checked') !== 'true';
              if (isOffSwitch || isYesOption) {
                btn.click();
              }
            }
          }
        }

        const urlField = findField(sel.urlInput, ['root url', 'example.com', 'website', 'domain', 'url', 'site', 'portal'], 'input');
        if (urlField) setNativeValue(urlField, site.url || ('https://' + site.domain));

        // Pass 1: select dropdowns & toggle Dofollow/Yes so conditional Price fields appear
        triggerConditionalTogglesAndDropdowns();

        // Wait for conditional fields (e.g. Price after Dofollow = Yes) to mount
        await new Promise(r => setTimeout(r, 500));

        // Re-run dropdown helper once in case secondary dropdowns appeared
        triggerConditionalTogglesAndDropdowns();

        const gpField = findField(sel.gpPriceInput, ['guest post', 'article price', 'post price', 'sponsored post', 'price', 'precio', 'cost', 'tarifa'], 'input');
        const liField = findField(sel.liPriceInput, ['link insertion', 'niche edit', 'insertion', 'link price'], 'input');
        const nicheField = findField(sel.nicheInput, ['niche', 'category', 'topic', 'categor', 'typology'], 'input, select');
        const langField = findField(sel.languageInput, ['language', 'lang', 'idioma'], 'input, select');
        const notesField = findField(sel.notesInput, ['note', 'guideline', 'requirement', 'description', 'rule', 'observ'], 'textarea, input');

        if (!urlField && !gpField) {
          sendResponse({ ok: false, error: 'Open the platform Add Site form first (no URL/Price fields visible).' });
          return;
        }

        if (gpField) setNativeValue(gpField, site.guestPostPrice);
        if (liField) setNativeValue(liField, site.linkInsertionPrice);
        if (nicheField && site.niche) setNativeValue(nicheField, site.niche);
        if (langField && site.language) setNativeValue(langField, site.language);
        if (notesField && site.editorialNotes) setNativeValue(notesField, site.editorialNotes);

        // Check for missing critical fields or unfilled required inputs/selects before submitting
        const missing = [];
        if (!urlField || !String(urlField.value || '').trim()) missing.push('URL');
        if (!gpField && !liField) missing.push('Price (reveal Dofollow/Price field first)');
        else if (gpField && !String(gpField.value || '').trim()) missing.push('Price');

        const emptyRequiredSelects = Array.from(document.querySelectorAll('select[required]')).filter(el => isVisible(el) && !String(el.value || '').trim());
        if (emptyRequiredSelects.length > 0) {
          emptyRequiredSelects.forEach(el => {
            el.style.outline = '2px solid #d97706';
            el.style.outlineOffset = '2px';
          });
          missing.push(emptyRequiredSelects.length + ' required dropdown(s)');
        }

        if (missing.length > 0) {
          const targetScroll = gpField || emptyRequiredSelects[0] || urlField;
          if (targetScroll) targetScroll.scrollIntoView({ behavior: 'smooth', block: 'center' });
          sendResponse({
            ok: false,
            needsManualReview: true,
            error: 'Needs manual selection: ' + missing.join(', ') + '. Pick remaining options on page & click Save, then click Mark Added.'
          });
          return;
        }

        let clickedSubmit = false;
        if (msg.autoSave) {
          const submitBtn = findSubmitButton(sel.submitButton);
          if (submitBtn) {
            submitBtn.click();
            clickedSubmit = true;
            await new Promise(r => setTimeout(r, 750));

            const visibleErrors = Array.from(
              document.querySelectorAll('[aria-invalid="true"], .is-invalid, .invalid-feedback, .field-error, .text-red-500, .text-danger')
            ).filter(el => isVisible(el) && (el.textContent || el.tagName === 'INPUT' || el.tagName === 'SELECT'));
            if (visibleErrors.length > 0) {
              visibleErrors[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
              sendResponse({
                ok: false,
                needsManualReview: true,
                error: 'Form still has required fields/dropdowns highlighted. Complete them & click Save, then click Mark Added.'
              });
              return;
            }
          }
        }

        sendResponse({ ok: true, clickedSubmit });
      })();
      return true;
    }
  });
})();
`;

  const readmeTxt = `SemitynJournal Multi-Browser Chrome Extension (v2.0.0)
=====================================================
Works in: Google Chrome (all profiles), Microsoft Edge, Brave, Opera, Vivaldi, AdsPower, Dolphin Anty.

Install Steps (Free, 30 seconds):
1. Extract this ZIP into a permanent folder on your computer.
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" in the top-right corner.
4. Click "Load unpacked" and select the extracted folder.
5. Repeat on any other Chrome profile or browser where your accounts are logged in!
`;

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('popup.html', popupHtml);
  zip.file('popup.css', popupCss);
  zip.file('popup.js', popupJs);
  zip.file('content.js', contentJs);
  zip.file('README.txt', readmeTxt);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
