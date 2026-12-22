import { Check, Copy, Download, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { UserIntegrationSecrets } from '../types';

interface ExtensionHubViewProps {
  workspaceName: string;
  syncToken: string;
  secrets: UserIntegrationSecrets;
  downloadingExt: boolean;
  downloadError: string;
  onDownloadExtension: () => Promise<void>;
  onRegenerateToken: () => Promise<string>;
  onSaveSecrets: (secrets: {
    growwerApiKey: string;
    linkioApiKey: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    customLookupApis?: UserIntegrationSecrets['customLookupApis'];
    geminiApiKeys?: UserIntegrationSecrets['geminiApiKeys'];
  }) => Promise<void>;
}

export function ExtensionHubView({
  workspaceName,
  syncToken,
  secrets,
  downloadingExt,
  downloadError,
  onDownloadExtension,
  onRegenerateToken,
  onSaveSecrets,
}: ExtensionHubViewProps) {
  const [growwerKey, setGrowwerKey] = useState(secrets.growwerApiKey || '');
  const [linkioKey, setLinkioKey] = useState(secrets.linkioApiKey || '');
  const [linkioMode, setLinkioMode] = useState<'full_api' | 'mcp'>(
    secrets.linkioAccessMode ||
      (secrets.linkioApiKey?.trim().startsWith('acc_') ? 'full_api' : 'mcp')
  );
  const [collabKey, setCollabKey] = useState(secrets.collaboratorApiKey || '');
  const [savingKeys, setSavingKeys] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  useEffect(() => {
    setGrowwerKey(secrets.growwerApiKey || '');
    setLinkioKey(secrets.linkioApiKey || '');
    setLinkioMode(
      secrets.linkioAccessMode ||
        (secrets.linkioApiKey?.trim().startsWith('acc_') ? 'full_api' : 'mcp')
    );
    setCollabKey(secrets.collaboratorApiKey || '');
  }, [secrets]);

  function copyToken() {
    navigator.clipboard.writeText(syncToken);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  }

  async function handleRegenerate() {
    setRegenerating(true);
    try {
      await onRegenerateToken();
    } finally {
      setRegenerating(false);
    }
  }

  async function handleSaveKeys(e: React.FormEvent) {
    e.preventDefault();
    setSavingKeys(true);
    setSavedNotice('');
    try {
      await onSaveSecrets({
        growwerApiKey: growwerKey,
        linkioApiKey: linkioKey,
        linkioAccessMode: linkioMode,
        collaboratorApiKey: collabKey,
        linkwatcherApiKey: secrets.linkwatcherApiKey || '',
        customLookupApis: secrets.customLookupApis || [],
        geminiApiKeys: secrets.geminiApiKeys || [],
      });
      setSavedNotice('API keys saved securely in your private workspace.');
    } finally {
      setSavingKeys(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Multi-Browser Chrome Extension Card */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Multi-Browser Chrome Extension (v3.2.8)
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-lg">
              Workspace: <span className="font-medium text-slate-700">{workspaceName}</span>. Install this ZIP in Chrome, Edge, Brave, Opera, or AdsPower/Dolphin Anty for exact Linkio 3-page &amp; Prensalink multi-page auto-upload, automatic skip of already-added sites, live Sample Post fetcher, AI Human Mode, and error recovery.
            </p>
          </div>
          {syncToken ? (
            <button
              type="button"
              onClick={onDownloadExtension}
              disabled={downloadingExt}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              {downloadingExt ? 'Packaging ZIP...' : 'Download Extension (.zip)'}
            </button>
          ) : (
            <span className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-400 bg-slate-100 rounded-lg whitespace-nowrap shrink-0">
              Loading token...
            </span>
          )}
        </div>
        {downloadError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {downloadError}
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            Workspace Sync Token (Pre-baked into your ZIP download)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              readOnly
              value={syncToken}
              className="flex-1 min-w-[200px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
            />
            <button
              type="button"
              onClick={copyToken}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedToken ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={handleRegenerate}
              disabled={regenerating}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
              Rotate Token
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-2.5 text-xs text-slate-600">
          <div className="font-semibold text-slate-900">
            How to Install Across Multiple Browsers (100% Free)
          </div>
          <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
            <li>Click <strong>Download Extension (.zip)</strong> and extract it into a folder on your PC.</li>
            <li>
              Open <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">chrome://extensions</code> (or{' '}
              <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">edge://extensions</code> /{' '}
              <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">brave://extensions</code>).
            </li>
            <li>Turn ON <strong>Developer mode</strong> in the top-right, click <strong>Load unpacked</strong>, and pick the extracted folder.</li>
            <li>Log into your Adsy, Linkio, WhitePress, LinksMan, or iCopify accounts inside each browser profile, open the Add Site page, and click <strong>Start 1-by-1 Auto</strong> inside the extension.</li>
          </ol>
        </div>
      </div>

      {/* Platform API Keys Card */}
      <form
        onSubmit={handleSaveKeys}
        className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-start gap-3 pb-4 border-b border-slate-200">
          <KeyRound className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Platform API &amp; MCP Credentials
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Optional keys for platforms that expose an official Seller API or MCP endpoint. Stored privately per user.
            </p>
          </div>
        </div>

        <label className="block text-xs font-medium text-slate-700">
          Growwer Seller API Key
          <input
            type="password"
            value={growwerKey}
            onChange={(e) => setGrowwerKey(e.target.value)}
            placeholder="gw_sk_..."
            className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            Enables direct bulk &amp; 1-by-1 site uploads plus duplicate checks on Growwer.
          </span>
        </label>

        <div className="block text-xs font-medium text-slate-700 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span>Linkio API / MCP Key</span>
            <select
              value={linkioMode}
              onChange={(e) => setLinkioMode(e.target.value as 'full_api' | 'mcp')}
              aria-label="Linkio Access Mode"
              className="px-2 py-0.5 border border-slate-200 rounded text-[11px] bg-white text-slate-700"
            >
              <option value="full_api">Full Access API (acc_...)</option>
              <option value="mcp">MCP Access (pub_...)</option>
            </select>
          </div>
          <input
            type="password"
            value={linkioKey}
            onChange={(e) => {
              const v = e.target.value;
              setLinkioKey(v);
              if (v.trim().startsWith('acc_')) setLinkioMode('full_api');
            }}
            placeholder={linkioMode === 'full_api' ? 'acc_...' : 'pub_...'}
            className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            Supports Full Access API keys (acc_...) for REST + MCP read/write or pub_... for MCP read-only sync.
          </span>
        </div>

        <label className="block text-xs font-medium text-slate-700">
          Collaborator.pro API Key
          <input
            type="password"
            value={collabKey}
            onChange={(e) => setCollabKey(e.target.value)}
            placeholder="Optional API v2 key"
            className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
          />
        </label>

        {savedNotice && (
          <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={savingKeys}
          className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
        >
          {savingKeys ? 'Saving...' : 'Save Private Keys'}
        </button>
      </form>
    </div>
  );
}
