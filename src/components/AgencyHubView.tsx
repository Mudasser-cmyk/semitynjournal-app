import {
  Bell,
  Download,
  History,
  ListChecks,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  AuditLogEntry,
  BackgroundJob,
  FxRatesMap,
  OpportunityInsight,
  PlatformConfig,
  PlatformKnownSite,
  PublisherSite,
  TeamMember,
  TeamRole,
  UserIntegrationSecrets,
  WorkspaceSettings,
} from '../types';
import { downloadCsv } from '../utils/exportCsv';
import { evaluateMarginGuardrail } from '../utils/pricing';

type HubTab = 'guardrails' | 'alerts' | 'team' | 'jobs' | 'opportunities' | 'logs';

interface AgencyHubViewProps {
  syncToken: string;
  sites: PublisherSite[];
  platforms: PlatformConfig[];
  knownSites: PlatformKnownSite[];
  secrets: UserIntegrationSecrets;
  settings: WorkspaceSettings;
  teamMembers: TeamMember[];
  auditLogs: AuditLogEntry[];
  activeRole: TeamRole;
  onChangeRolePreview: (role: TeamRole) => void;
  hideCostPrices: boolean;
  hideApiKeys: boolean;
  onSaveSettings: (next: Omit<WorkspaceSettings, 'ownerId' | 'updatedAt'>) => Promise<void>;
  onSaveSecrets: (next: {
    growwerApiKey: string;
    linkioApiKey: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    customLookupApis?: UserIntegrationSecrets['customLookupApis'];
    geminiApiKeys?: UserIntegrationSecrets['geminiApiKeys'];
    telegramBotToken?: string;
    alertWebhookUrl?: string;
  }) => Promise<void>;
  onSaveTeamMember: (
    member: {
      email: string;
      displayName: string;
      role: TeamRole;
      status: TeamMember['status'];
      hideCostPrices: boolean;
      hideApiKeys: boolean;
    },
    existingId?: string
  ) => Promise<void>;
  onRemoveTeamMember: (memberId: string) => Promise<void>;
  onLogAction: (action: string, category: AuditLogEntry['category'], summary: string) => void;
}

export function AgencyHubView({
  syncToken,
  sites,
  platforms,
  knownSites,
  secrets,
  settings,
  teamMembers,
  auditLogs,
  activeRole,
  onChangeRolePreview,
  hideCostPrices,
  hideApiKeys,
  onSaveSettings,
  onSaveSecrets,
  onSaveTeamMember,
  onRemoveTeamMember,
  onLogAction,
}: AgencyHubViewProps) {
  const [tab, setTab] = useState<HubTab>('guardrails');

  // Guardrails & Branding state
  const [draftSettings, setDraftSettings] = useState<Omit<WorkspaceSettings, 'ownerId' | 'updatedAt'>>({
    defaultCurrency: settings.defaultCurrency,
    minProfitPercent: settings.minProfitPercent,
    minFlatProfit: settings.minFlatProfit,
    platformCommissions: { ...settings.platformCommissions },
    fxRates: { ...settings.fxRates },
    telegramChatId: settings.telegramChatId,
    alertsEnabled: settings.alertsEnabled,
    alertOnOrder: settings.alertOnOrder,
    alertOnUploadFail: settings.alertOnUploadFail,
    alertOnSyncIssue: settings.alertOnSyncIssue,
    brandName: settings.brandName,
    brandTagline: settings.brandTagline,
    contactEmail: settings.contactEmail,
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [fetchingFx, setFetchingFx] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');

  // Alert secret channels
  const [telegramToken, setTelegramToken] = useState(secrets.telegramBotToken || '');
  const [webhookUrl, setWebhookUrl] = useState(secrets.alertWebhookUrl || '');
  const [testingAlert, setTestingAlert] = useState(false);
  const [alertNotice, setAlertNotice] = useState('');

  // Team state
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<TeamRole>('va');
  const [newHideCost, setNewHideCost] = useState(true);
  const [newHideKeys, setNewHideKeys] = useState(true);
  const [savingMember, setSavingMember] = useState(false);
  const [teamNotice, setTeamNotice] = useState('');

  // Background Jobs state
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [jobNotice, setJobNotice] = useState('');

  // Opportunities state
  const [insights, setInsights] = useState<OpportunityInsight[]>([]);
  const [aiSummary, setAiSummary] = useState('');
  const [loadingOpps, setLoadingOpps] = useState(false);
  const [oppNotice, setOppNotice] = useState('');

  // Logs filter
  const [logQuery, setLogQuery] = useState('');

  useEffect(() => {
    setDraftSettings({
      defaultCurrency: settings.defaultCurrency,
      minProfitPercent: settings.minProfitPercent,
      minFlatProfit: settings.minFlatProfit,
      platformCommissions: { ...settings.platformCommissions },
      fxRates: { ...settings.fxRates },
      telegramChatId: settings.telegramChatId,
      alertsEnabled: settings.alertsEnabled,
      alertOnOrder: settings.alertOnOrder,
      alertOnUploadFail: settings.alertOnUploadFail,
      alertOnSyncIssue: settings.alertOnSyncIssue,
      brandName: settings.brandName,
      brandTagline: settings.brandTagline,
      contactEmail: settings.contactEmail,
    });
  }, [settings]);

  useEffect(() => {
    setTelegramToken(secrets.telegramBotToken || '');
    setWebhookUrl(secrets.alertWebhookUrl || '');
  }, [secrets.telegramBotToken, secrets.alertWebhookUrl]);

  async function loadJobs() {
    if (!syncToken) return;
    setLoadingJobs(true);
    try {
      const resp = await fetch(`/api/jobs?token=${encodeURIComponent(syncToken)}`, {
        headers: { 'x-sync-token': syncToken },
      });
      const json = (await resp.json()) as { ok?: boolean; jobs?: BackgroundJob[] };
      if (json.ok && Array.isArray(json.jobs)) setJobs(json.jobs);
    } catch {
      // Ignore transient error
    } finally {
      setLoadingJobs(false);
    }
  }

  useEffect(() => {
    if (tab === 'jobs') {
      void loadJobs();
    }
  }, [tab, syncToken]);

  const guardrailPreview = useMemo(() => {
    const sampleSite = sites[0];
    return platforms.map((p) => {
      const key = p.slug.toLowerCase();
      const commPct = Number(
        draftSettings.platformCommissions[key] ??
          draftSettings.platformCommissions[p.name.toLowerCase()] ??
          0
      );
      const sampleEval = evaluateMarginGuardrail({
        basePrice: sampleSite?.guestPostPrice || 100,
        siteCurrency: sampleSite?.currency || 'USD',
        targetCurrency: draftSettings.defaultCurrency,
        markupPercent: p.priceMarkupPercent,
        flatMarkup: p.priceFlatMarkup,
        commissionPercent: commPct,
        minProfitPercent: draftSettings.minProfitPercent,
        minFlatProfit: draftSettings.minFlatProfit,
        rates: draftSettings.fxRates,
      });
      return { platform: p, commKey: key, commPct, sampleEval };
    });
  }, [platforms, sites, draftSettings]);

  async function handleRefreshFx() {
    setFetchingFx(true);
    setSettingsNotice('');
    try {
      const resp = await fetch('/api/fx/rates');
      const json = (await resp.json()) as { ok?: boolean; rates?: FxRatesMap; error?: string };
      if (!resp.ok || !json.ok || !json.rates) {
        throw new Error(json.error || 'FX lookup failed');
      }
      setDraftSettings((prev) => ({ ...prev, fxRates: json.rates! }));
      setSettingsNotice(
        `FX rates updated (${json.rates.source}): 1 USD = ${json.rates.EUR} EUR · ${json.rates.GBP} GBP. Click Save Settings to persist.`
      );
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : 'Failed to refresh FX rates.');
    } finally {
      setFetchingFx(false);
    }
  }

  async function handleSaveSettingsClick() {
    setSavingSettings(true);
    setSettingsNotice('');
    try {
      await onSaveSettings(draftSettings);
      setSettingsNotice('Guardrails, FX rates, and portal branding saved.');
      onLogAction('save_settings', 'settings', 'Updated margin guardrails, FX rates, and branding.');
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveAlertsClick() {
    setSavingSettings(true);
    setAlertNotice('');
    try {
      await onSaveSettings(draftSettings);
      if (!hideApiKeys) {
        await onSaveSecrets({
          growwerApiKey: secrets.growwerApiKey,
          linkioApiKey: secrets.linkioApiKey,
          linkioAccessMode: secrets.linkioAccessMode,
          collaboratorApiKey: secrets.collaboratorApiKey,
          linkwatcherApiKey: secrets.linkwatcherApiKey,
          customLookupApis: secrets.customLookupApis,
          geminiApiKeys: secrets.geminiApiKeys,
          telegramBotToken: telegramToken.trim(),
          alertWebhookUrl: webhookUrl.trim(),
        });
      }
      setAlertNotice('Alert channels and triggers saved securely.');
      onLogAction('save_alerts', 'alerts', 'Updated Telegram / Webhook alert settings.');
    } catch (err) {
      setAlertNotice(err instanceof Error ? err.message : 'Failed to save alert settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSendTestAlert() {
    setTestingAlert(true);
    setAlertNotice('');
    try {
      const resp = await fetch('/api/alerts/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Test Notification',
          message: `SemitynJournal alerts are connected (${sites.length} sites, ${platforms.length} platforms).`,
          severity: 'success',
          telegramBotToken: telegramToken.trim(),
          telegramChatId: draftSettings.telegramChatId.trim(),
          webhookUrl: webhookUrl.trim(),
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        channels?: Array<{ channel: string; ok: boolean; detail: string }>;
        error?: string;
      };
      if (json.channels && json.channels.length > 0) {
        setAlertNotice(
          json.channels.map((c) => `${c.channel.toUpperCase()}: ${c.detail}`).join(' · ')
        );
      } else {
        setAlertNotice(json.error || 'Add a Telegram Bot Token + Chat ID or Webhook URL first.');
      }
    } catch (err) {
      setAlertNotice(err instanceof Error ? err.message : 'Alert test failed.');
    } finally {
      setTestingAlert(false);
    }
  }

  async function handleAddMember() {
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setTeamNotice('Enter a valid email address.');
      return;
    }
    setSavingMember(true);
    setTeamNotice('');
    try {
      await onSaveTeamMember({
        email: cleanEmail,
        displayName: newName.trim() || cleanEmail.split('@')[0],
        role: newRole,
        status: 'invited',
        hideCostPrices: newHideCost,
        hideApiKeys: newHideKeys,
      });
      setNewEmail('');
      setNewName('');
      setTeamNotice(`Added ${cleanEmail} as ${newRole.toUpperCase()}.`);
      onLogAction('add_member', 'team', `Added team member ${cleanEmail} (${newRole}).`);
    } catch (err) {
      setTeamNotice(err instanceof Error ? err.message : 'Failed to add member.');
    } finally {
      setSavingMember(false);
    }
  }

  async function handleRetryJob(jobId: string) {
    setJobNotice('');
    try {
      const resp = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-token': syncToken },
        body: JSON.stringify({ token: syncToken }),
      });
      const json = (await resp.json()) as { ok?: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Retry failed');
      setJobNotice('Retry started for failed items.');
      void loadJobs();
    } catch (err) {
      setJobNotice(err instanceof Error ? err.message : 'Retry failed.');
    }
  }

  async function handleCancelJob(jobId: string) {
    setJobNotice('');
    try {
      const resp = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-token': syncToken },
        body: JSON.stringify({ token: syncToken }),
      });
      const json = (await resp.json()) as { ok?: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Cancel failed');
      setJobNotice('Job cancelled.');
      void loadJobs();
    } catch (err) {
      setJobNotice(err instanceof Error ? err.message : 'Cancel failed.');
    }
  }

  async function handleRunOpportunities(useAi: boolean) {
    setLoadingOpps(true);
    setOppNotice('');
    try {
      const resp = await fetch('/api/ai/opportunities', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(syncToken ? { 'x-sync-token': syncToken } : {}),
        },
        body: JSON.stringify({
          sites: sites.map((s) => ({
            domain: s.domain,
            dr: s.dr,
            da: s.da,
            traffic: s.traffic,
            guestPostPrice: s.guestPostPrice,
            linkInsertionPrice: s.linkInsertionPrice,
            currency: s.currency,
            niche: s.niche,
          })),
          platforms: platforms.map((p) => ({
            id: p.id,
            name: p.name,
            priceMarkupPercent: p.priceMarkupPercent,
            priceFlatMarkup: p.priceFlatMarkup,
          })),
          knownSites: knownSites.map((k) => ({ platformId: k.platformId, domain: k.domain })),
          minProfitPercent: draftSettings.minProfitPercent,
          platformCommissions: draftSettings.platformCommissions,
          geminiKeys: secrets.geminiApiKeys,
          syncToken,
          useAi,
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        insights?: OpportunityInsight[];
        aiSummary?: string;
        error?: string;
      };
      if (!resp.ok || !json.ok) throw new Error(json.error || 'Analysis failed');
      setInsights(json.insights || []);
      setAiSummary(json.aiSummary || '');
      if (useAi && !json.aiSummary) {
        setOppNotice('Deterministic insights generated (add a Gemini API key for AI prose summary).');
      }
    } catch (err) {
      setOppNotice(err instanceof Error ? err.message : 'Opportunity check failed.');
    } finally {
      setLoadingOpps(false);
    }
  }

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q)
    );
  }, [auditLogs, logQuery]);

  const tabs: Array<{ id: HubTab; label: string; icon: typeof Shield }> = [
    { id: 'guardrails', label: 'Margin Guardrails', icon: Shield },
    { id: 'alerts', label: 'Instant Alerts', icon: Bell },
    { id: 'team', label: 'Team Roles', icon: Users },
    { id: 'jobs', label: 'Jobs & Retry', icon: ListChecks },
    { id: 'opportunities', label: 'AI Opportunities', icon: Sparkles },
    { id: 'logs', label: 'Audit Logs', icon: History },
  ];

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap gap-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. Margin Guardrails & FX */}
      {tab === 'guardrails' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Smart Margin Guardrails &amp; Live FX Auto-Repricing
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Prevent selling at a loss across EUR/USD/GBP marketplaces after platform commissions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRefreshFx()}
                disabled={fetchingFx}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${fetchingFx ? 'animate-spin' : ''}`} />
                {fetchingFx ? 'Updating FX...' : 'Refresh Live FX'}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSettingsClick()}
                disabled={savingSettings || activeRole === 'viewer'}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Base Reporting Currency</span>
              <select
                value={draftSettings.defaultCurrency}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    defaultCurrency: e.target.value as 'USD' | 'EUR' | 'GBP',
                  }))
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
              >
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Min Profit Floor (%)</span>
              <input
                type="number"
                min={0}
                max={500}
                value={draftSettings.minProfitPercent}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    minProfitPercent: Number(e.target.value) || 0,
                  }))
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">
                Min Flat Profit ({draftSettings.defaultCurrency})
              </span>
              <input
                type="number"
                min={0}
                value={draftSettings.minFlatProfit}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    minFlatProfit: Number(e.target.value) || 0,
                  }))
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
              />
            </label>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <div className="text-slate-500 font-medium">FX Rates (vs 1 USD)</div>
              <div className="mt-1 font-mono tabular-nums text-slate-800">
                EUR {draftSettings.fxRates.EUR} · GBP {draftSettings.fxRates.GBP}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Source: {draftSettings.fxRates.source || 'fallback'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Client Portal Brand Name</span>
              <input
                type="text"
                value={draftSettings.brandName}
                onChange={(e) => setDraftSettings((prev) => ({ ...prev, brandName: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Brand Tagline</span>
              <input
                type="text"
                value={draftSettings.brandTagline}
                onChange={(e) =>
                  setDraftSettings((prev) => ({ ...prev, brandTagline: e.target.value }))
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Client Contact Email</span>
              <input
                type="email"
                value={draftSettings.contactEmail}
                onChange={(e) =>
                  setDraftSettings((prev) => ({ ...prev, contactEmail: e.target.value }))
                }
                placeholder="sales@youragency.com"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </label>
          </div>

          {settingsNotice && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              {settingsNotice}
            </div>
          )}

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Platform</th>
                  <th className="py-2.5 px-3 font-medium">Markup Rule</th>
                  <th className="py-2.5 px-3 font-medium">Commission %</th>
                  <th className="py-2.5 px-3 font-medium">
                    Sample Cost ({draftSettings.defaultCurrency})
                  </th>
                  <th className="py-2.5 px-3 font-medium">Gross List</th>
                  <th className="py-2.5 px-3 font-medium">Net Profit</th>
                  <th className="py-2.5 px-3 font-medium">Recommended Min Gross</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {guardrailPreview.map(({ platform, commKey, commPct, sampleEval }) => (
                  <tr key={platform.id}>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{platform.name}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      +{platform.priceMarkupPercent}% / +{platform.priceFlatMarkup}
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="number"
                        min={0}
                        max={80}
                        value={commPct}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(80, Number(e.target.value) || 0));
                          setDraftSettings((prev) => ({
                            ...prev,
                            platformCommissions: {
                              ...prev.platformCommissions,
                              [commKey]: val,
                            },
                          }));
                        }}
                        className="w-16 px-2 py-1 border border-slate-200 rounded text-xs font-mono"
                      />
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      {hideCostPrices ? '••••' : sampleEval.vendorCostConverted.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900">
                      {sampleEval.sellPriceGross.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">
                      {hideCostPrices ? (
                        '••••'
                      ) : (
                        <span
                          className={
                            sampleEval.isLoss
                              ? 'text-red-700 font-semibold'
                              : sampleEval.belowMinMargin
                                ? 'text-amber-700 font-semibold'
                                : 'text-emerald-700 font-semibold'
                          }
                        >
                          {sampleEval.netProfit >= 0 ? '+' : ''}
                          {sampleEval.netProfit.toFixed(2)} ({sampleEval.profitPercent}%)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                      {sampleEval.recommendedMinGross.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3">
                      {sampleEval.isLoss ? (
                        <span className="text-red-700 font-semibold">LOSS RISK</span>
                      ) : sampleEval.belowMinMargin ? (
                        <span className="text-amber-700 font-medium">Below Floor</span>
                      ) : (
                        <span className="text-emerald-700 font-medium">Protected</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. Instant Alerts */}
      {tab === 'alerts' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Instant Alerts (Telegram / Slack / Discord / Webhook)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Get notified immediately when orders are placed, Direct API uploads fail, or auto-sync hits an issue. Bot token and webhook URL are stored strictly in private secrets.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSendTestAlert()}
                disabled={testingAlert || hideApiKeys}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                {testingAlert ? 'Sending...' : 'Send Test Alert'}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAlertsClick()}
                disabled={savingSettings || hideApiKeys}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save Alert Config'}
              </button>
            </div>
          </div>

          {hideApiKeys ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
              Alert tokens and webhook secrets are masked in your current role ({activeRole.toUpperCase()}).
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block text-xs space-y-1">
                <span className="font-medium text-slate-700">Telegram Bot Token (from @BotFather)</span>
                <input
                  type="password"
                  value={telegramToken}
                  onChange={(e) => setTelegramToken(e.target.value)}
                  placeholder="123456789:AAH..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="font-medium text-slate-700">Telegram Chat ID</span>
                <input
                  type="text"
                  value={draftSettings.telegramChatId}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({ ...prev, telegramChatId: e.target.value }))
                  }
                  placeholder="-1001234567890 or 123456789"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </label>
              <label className="block text-xs space-y-1 md:col-span-2">
                <span className="font-medium text-slate-700">
                  Slack / Discord / Generic Webhook URL (HTTPS)
                </span>
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hooks.slack.com/services/..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
            {[
              { key: 'alertsEnabled' as const, label: 'Enable Auto Alerts' },
              { key: 'alertOnOrder' as const, label: 'Notify on New Orders' },
              { key: 'alertOnUploadFail' as const, label: 'Notify on Upload Errors' },
              { key: 'alertOnSyncIssue' as const, label: 'Notify on Sync Failures' },
            ].map((opt) => (
              <label
                key={opt.key}
                className="flex items-center gap-2 p-3 border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={draftSettings[opt.key]}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          {alertNotice && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              {alertNotice}
            </div>
          )}
        </div>
      )}

      {/* 3. Team Roles (RBAC) */}
      {tab === 'team' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Team Roles &amp; Access Permissions (RBAC)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Manage Admin, Manager, VA, and Viewer access rules. Switch Active Role Preview below to verify what gets masked (vendor costs, profit margins, and API keys).
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 font-medium">Preview Role:</span>
              <select
                value={activeRole}
                onChange={(e) => onChangeRolePreview(e.target.value as TeamRole)}
                className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white font-medium text-slate-800"
              >
                <option value="admin">Admin (Full Access)</option>
                <option value="manager">Manager (No API Keys)</option>
                <option value="va">VA (Hide Costs &amp; Keys)</option>
                <option value="viewer">Viewer (Read-Only Masked)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end bg-slate-50 border border-slate-200 rounded-lg p-4">
            <label className="md:col-span-2 block text-xs space-y-1">
              <span className="font-medium text-slate-700">Member Email</span>
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="va@agency.com"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Name</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ali"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-700">Role</span>
              <select
                value={newRole}
                onChange={(e) => {
                  const r = e.target.value as TeamRole;
                  setNewRole(r);
                  if (r === 'va' || r === 'viewer') {
                    setNewHideCost(true);
                    setNewHideKeys(true);
                  } else if (r === 'manager') {
                    setNewHideCost(false);
                    setNewHideKeys(true);
                  } else {
                    setNewHideCost(false);
                    setNewHideKeys(false);
                  }
                }}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
              >
                <option value="admin">Admin</option>
                <option value="manager">Manager</option>
                <option value="va">VA</option>
                <option value="viewer">Viewer</option>
              </select>
            </label>
            <div className="flex flex-col gap-1 text-[11px] text-slate-600">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newHideCost}
                  onChange={(e) => setNewHideCost(e.target.checked)}
                />
                Hide Costs
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newHideKeys}
                  onChange={(e) => setNewHideKeys(e.target.checked)}
                />
                Hide API Keys
              </label>
            </div>
            <button
              type="button"
              onClick={() => void handleAddMember()}
              disabled={savingMember || activeRole !== 'admin'}
              className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {savingMember ? 'Adding...' : 'Add Member'}
            </button>
          </div>

          {teamNotice && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              {teamNotice}
            </div>
          )}

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Member</th>
                  <th className="py-2.5 px-3 font-medium">Role</th>
                  <th className="py-2.5 px-3 font-medium">Masking</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teamMembers.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{m.displayName}</div>
                      <div className="text-[11px] text-slate-500">{m.email}</div>
                    </td>
                    <td className="py-2.5 px-3 uppercase font-semibold text-slate-700">{m.role}</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {[m.hideCostPrices && 'No Costs', m.hideApiKeys && 'No Keys']
                        .filter(Boolean)
                        .join(' · ') || 'Full Visibility'}
                    </td>
                    <td className="py-2.5 px-3 capitalize text-slate-600">{m.status}</td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => void onRemoveTeamMember(m.id)}
                        disabled={activeRole !== 'admin'}
                        className="inline-flex items-center gap-1 px-2 py-1 text-red-600 border border-red-200 rounded hover:bg-red-50 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
                {teamMembers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No team members added yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Background Jobs & Retry Queue */}
      {tab === 'jobs' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Server-Side Background Jobs &amp; Auto-Retry Queue
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Long-running bulk domain health checks persist on the server with automatic backoff retries. Queue jobs from the Domain Health tab.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadJobs()}
              disabled={loadingJobs}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingJobs ? 'animate-spin' : ''}`} />
              Refresh Jobs
            </button>
          </div>

          {jobNotice && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              {jobNotice}
            </div>
          )}

          {jobs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
              No background jobs queued yet. Go to Domain Health and click &ldquo;Queue Background Job&rdquo;.
            </div>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => {
                const pct =
                  job.totalCount > 0
                    ? Math.round(((job.doneCount + job.failedCount) / job.totalCount) * 100)
                    : 0;
                return (
                  <div key={job.id} className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{job.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {job.status.toUpperCase()} · {job.doneCount} done · {job.failedCount} failed ·{' '}
                          {job.totalCount} total
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {job.failedCount > 0 && job.status !== 'running' && (
                          <button
                            type="button"
                            onClick={() => void handleRetryJob(job.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Retry Failed
                          </button>
                        )}
                        {(job.status === 'queued' || job.status === 'running') && (
                          <button
                            type="button"
                            onClick={() => void handleCancelJob(job.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          job.failedCount > 0 ? 'bg-amber-500' : 'bg-emerald-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 5. AI Opportunity Finder */}
      {tab === 'opportunities' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                AI Opportunity &amp; Revenue Finder
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Detect high-DR sites missing on specific platforms, margin erosion risks, underpriced domains, and incomplete metrics.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRunOpportunities(false)}
                disabled={loadingOpps}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                Scan Now
              </button>
              <button
                type="button"
                onClick={() => void handleRunOpportunities(true)}
                disabled={loadingOpps}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {loadingOpps ? 'Analyzing...' : 'Scan with AI Summary'}
              </button>
            </div>
          </div>

          {oppNotice && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              {oppNotice}
            </div>
          )}

          {aiSummary && (
            <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
              <div className="font-semibold text-blue-900 mb-1">AI Strategy Summary</div>
              {aiSummary}
            </div>
          )}

          {insights.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
              Click &ldquo;Scan Now&rdquo; or &ldquo;Scan with AI Summary&rdquo; to find missed revenue opportunities across your platforms.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {insights.map((ins) => (
                <div
                  key={ins.id}
                  className="border border-slate-200 rounded-lg p-4 space-y-2 bg-white"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{ins.title}</span>
                    <span
                      className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full ${
                        ins.severity === 'high'
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : ins.severity === 'medium'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {ins.severity}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{ins.detail}</p>
                  {ins.domains.length > 0 && (
                    <div className="text-[11px] font-mono text-slate-500">
                      {ins.domains.join(', ')}
                    </div>
                  )}
                  <div className="text-[11px] font-medium text-blue-700 pt-1">{ins.actionHint}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. Immutable Audit Logs */}
      {tab === 'logs' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Immutable Activity Audit Logs
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Tracks who changed inventory, platforms, campaigns, team permissions, alerts, and shared pitch lists.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={logQuery}
                onChange={(e) => setLogQuery(e.target.value)}
                placeholder="Search logs..."
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg w-48"
              />
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'semitynjournal-audit-logs.csv',
                    ['Time', 'Category', 'Action', 'Actor', 'Role', 'Summary'],
                    filteredLogs.map((l) => [
                      (l.createdAt as { seconds?: number } | undefined)?.seconds
                        ? new Date((l.createdAt as { seconds: number }).seconds * 1000).toISOString()
                        : '',
                      l.category,
                      l.action,
                      l.actorEmail,
                      l.actorRole,
                      l.summary,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Actor</th>
                  <th className="py-2.5 px-3 font-medium">Action</th>
                  <th className="py-2.5 px-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((l) => {
                  const sec = (l.createdAt as { seconds?: number } | undefined)?.seconds;
                  return (
                    <tr key={l.id}>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {sec ? new Date(sec * 1000).toLocaleString() : 'Just now'}
                      </td>
                      <td className="py-2.5 px-3 capitalize font-medium text-slate-700">
                        {l.category}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {l.actorEmail} <span className="text-[10px] uppercase text-slate-400">({l.actorRole})</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{l.action}</td>
                      <td className="py-2.5 px-3 text-slate-800">{l.summary}</td>
                    </tr>
                  );
                })}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No audit logs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
