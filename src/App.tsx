/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Activity,
  BadgeDollarSign,
  BarChart3,
  Compass,
  Download,
  Globe,
  Layers,
  LogOut,
  Menu,
  Play,
  Puzzle,
  ScanSearch,
  Share2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgencyHubView } from './components/AgencyHubView';
import { AnalyticsView, type AutoSyncInterval, type SyncLogEntry } from './components/AnalyticsView';
import { ApiQuotasView } from './components/ApiQuotasView';
import { CampaignsView } from './components/CampaignsView';
import { CheckPlatformView } from './components/CheckPlatformView';
import { ClientPortalView, PublicPitchPortal } from './components/ClientPortalView';
import { DomainHealthView } from './components/DomainHealthView';
import { ExtensionHubView } from './components/ExtensionHubView';
import { InventoryView } from './components/InventoryView';
import { OrdersView } from './components/OrdersView';
import { PlatformFinderView } from './components/PlatformFinderView';
import { PlatformsView } from './components/PlatformsView';
import { PricingRulesView } from './components/PricingRulesView';
import { SitesFinderView } from './components/SitesFinderView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { BUILTIN_PLATFORM_PRESETS, normalizeDomain } from './data/platformPresets';
import { isGuestPostNowPlatform } from './utils/guestPostNowExport';
import { isLinkavistaPlatform, isSemjuicePlatform } from './utils/pricingRules';
import { auth } from './firebase';
import {
  appendAuditLog,
  bulkImportSites,
  createCampaignWithItems,
  createDefaultWorkspaceSettings,
  createPitchList,
  deduplicateKnownPlatformSites,
  deletePitchList,
  ensureUserWorkspace,
  fetchAuditLogs,
  fetchCampaignItems,
  fetchCampaigns,
  fetchKnownPlatformSites,
  fetchOrderBatches,
  fetchOwnerPitchLists,
  fetchPlatforms,
  fetchSites,
  fetchTeamMembers,
  fetchWorkspaceSettings,
  getPrivateSecrets,
  recordKnownPlatformDomains,
  regenerateSyncToken,
  removeCampaign,
  removeKnownDomainRecords,
  removeKnownPlatformSite,
  removeKnownPlatformSitesBatch,
  removePlatform,
  removeSite,
  removeSitesBatch,
  removeTeamMember,
  saveLinkedSheetConfig,
  saveOrderBatch,
  savePlatform,
  savePrivateSecrets,
  saveTeamMember,
  saveWorkspaceSettings,
  togglePitchListActive,
  updateCampaignItemAndTotals,
  updatePlatformPricingAssignment,
  upsertSite,
} from './services/firestoreService';
import type {
  AuditLogEntry,
  AutomationStep,
  CampaignQueueItem,
  CampaignRun,
  CustomLookupApiConfig,
  GeminiApiKeyConfig,
  MarketplaceOrderBatch,
  OfferingType,
  OrderCartItem,
  PitchList,
  PitchSiteSnapshot,
  PlatformConfig,
  PlatformCustomPricingRule,
  PlatformKnownSite,
  PlatformOrderItemResult,
  PlatformSelectors,
  PublisherSite,
  QueueItemStatus,
  TeamMember,
  TeamRole,
  UserIntegrationSecrets,
  UserProfile,
  WorkspaceSettings,
} from './types';

type NavSection =
  | 'inventory'
  | 'pricing'
  | 'check'
  | 'orders'
  | 'platforms'
  | 'discover'
  | 'sitesFinder'
  | 'campaigns'
  | 'health'
  | 'portal'
  | 'analytics'
  | 'agency'
  | 'api'
  | 'extension';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<NavSection>('inventory');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [secrets, setSecrets] = useState<UserIntegrationSecrets>({
    ownerId: '',
    growwerApiKey: '',
    linkioApiKey: '',
    linkioAccessMode: 'full_api',
    collaboratorApiKey: '',
    linkwatcherApiKey: '',
    linkavistaApiKey: '',
    semjuicePublicKey: '',
    semjuiceSecretKey: '',
    semjuiceApiBaseUrl: '',
    customLookupApis: [],
    geminiApiKeys: [],
  });
  const [sites, setSites] = useState<PublisherSite[]>([]);
  const [platforms, setPlatforms] = useState<PlatformConfig[]>([]);
  const [knownSites, setKnownSites] = useState<PlatformKnownSite[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRun[]>([]);
  const [orderCartItems, setOrderCartItems] = useState<OrderCartItem[]>([]);
  const [orderBatches, setOrderBatches] = useState<MarketplaceOrderBatch[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [downloadingExt, setDownloadingExt] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [recordedNotice, setRecordedNotice] = useState('');
  const syncingRecordedRef = useRef(false);

  // Automated Platform Sync Scheduler (persisted in localStorage, zero extra Firestore quota on mount)
  const [autoSyncInterval, setAutoSyncInterval] = useState<AutoSyncInterval>(() => {
    try {
      const saved = localStorage.getItem('semityn_autosync_interval');
      if (saved === '6h' || saved === '12h' || saved === '24h' || saved === 'off') return saved;
    } catch {
      // ignore storage errors
    }
    return 'off';
  });
  const [lastAutoSyncAt, setLastAutoSyncAt] = useState<string>(() => {
    try {
      return localStorage.getItem('semityn_autosync_last') || '';
    } catch {
      return '';
    }
  });
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const syncingAllRef = useRef(false);

  const [pitchShareId] = useState<string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('pitch') || '';
    } catch {
      return '';
    }
  });
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(() =>
    createDefaultWorkspaceSettings('')
  );
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [pitchLists, setPitchLists] = useState<PitchList[]>([]);
  const [activeRole, setActiveRole] = useState<TeamRole>('admin');

  const hideCostPrices = activeRole === 'va' || activeRole === 'viewer';
  const hideApiKeys = activeRole === 'manager' || activeRole === 'va' || activeRole === 'viewer';

  const loadWorkspaceData = useCallback(async (uid: string, displayName: string) => {
    setLoadingData(true);
    try {
      const wsProfile = await ensureUserWorkspace(uid, displayName);
      setProfile(wsProfile);
      const [
        userSecrets,
        siteList,
        platformList,
        knownList,
        campaignList,
        batchList,
        settingsDoc,
        memberList,
        logList,
        pitchListDocs,
      ] = await Promise.all([
        getPrivateSecrets(uid),
        fetchSites(uid),
        fetchPlatforms(uid),
        fetchKnownPlatformSites(uid),
        fetchCampaigns(uid),
        fetchOrderBatches(uid),
        fetchWorkspaceSettings(uid).catch(() => createDefaultWorkspaceSettings(uid)),
        fetchTeamMembers(uid).catch(() => [] as TeamMember[]),
        fetchAuditLogs(uid).catch(() => [] as AuditLogEntry[]),
        fetchOwnerPitchLists(uid).catch(() => [] as PitchList[]),
      ]);
      setSecrets(userSecrets);
      setSites(siteList);
      let effectivePlatforms = platformList;
      const gpnSeedKey = `sj_seeded_gpn_v1_${uid}`;
      const hasGpn = platformList.some((p) => isGuestPostNowPlatform(p.slug || p.name));
      if (!hasGpn && !localStorage.getItem(gpnSeedKey)) {
        const gpnPreset = BUILTIN_PLATFORM_PRESETS.find((b) => b.slug === 'guestpostnow');
        if (gpnPreset) {
          try {
            localStorage.setItem(gpnSeedKey, '1');
            await savePlatform(uid, gpnPreset);
            effectivePlatforms = await fetchPlatforms(uid);
          } catch {
            // Non-fatal: user can also add via 1-click button in Platforms & Rules
          }
        }
      }
      const lvSeedKey = `sj_seeded_linkavista_v1_${uid}`;
      const hasLv = effectivePlatforms.some((p) => isLinkavistaPlatform(p.slug || p.name));
      if (!hasLv && !localStorage.getItem(lvSeedKey)) {
        const lvPreset = BUILTIN_PLATFORM_PRESETS.find((b) => b.slug === 'linkavista');
        if (lvPreset) {
          try {
            localStorage.setItem(lvSeedKey, '1');
            await savePlatform(uid, lvPreset);
            effectivePlatforms = await fetchPlatforms(uid);
          } catch {
            // Non-fatal: user can also add via 1-click button in Platforms & Rules
          }
        }
      }
      const sjSeedKey = `sj_seeded_semjuice_v1_${uid}`;
      const hasSj = effectivePlatforms.some((p) => isSemjuicePlatform(p.slug || p.name));
      if (!hasSj && !localStorage.getItem(sjSeedKey)) {
        const sjPreset = BUILTIN_PLATFORM_PRESETS.find((b) => b.slug === 'semjuice');
        if (sjPreset) {
          try {
            localStorage.setItem(sjSeedKey, '1');
            await savePlatform(uid, sjPreset);
            effectivePlatforms = await fetchPlatforms(uid);
          } catch {
            // Non-fatal: user can also add via 1-click button in Platforms & Rules
          }
        }
      }
      setPlatforms(effectivePlatforms);
      setKnownSites(knownList);
      setCampaigns(campaignList);
      setOrderBatches(batchList);
      setWorkspaceSettings(settingsDoc);
      setTeamMembers(memberList);
      setAuditLogs(logList);
      setPitchLists(pitchListDocs);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        loadWorkspaceData(currentUser.uid, currentUser.displayName || 'Publisher').catch((err) => {
          setAuthError(err instanceof Error ? err.message : 'Failed to load workspace');
        });
      } else {
        setProfile(null);
        setSites([]);
        setPlatforms([]);
        setKnownSites([]);
        setCampaigns([]);
        setOrderBatches([]);
        try {
          window.localStorage.removeItem('semitynjournal_bridge_queue');
          window.localStorage.removeItem('semitynjournal_bridge_platforms');
        } catch {
          // Ignore storage error
        }
      }
    });
    return unsub;
  }, [loadWorkspaceData]);

  const syncRecordedFlows = useCallback(async (): Promise<number> => {
    const token = profile?.syncToken;
    if (!user || !token || syncingRecordedRef.current) return 0;
    syncingRecordedRef.current = true;
    try {
      const resp = await fetch(
        `/api/extension/recorded-steps?token=${encodeURIComponent(token)}&ack=1`
      );
      if (!resp.ok) return 0;
      const payload = (await resp.json()) as {
        recordedFlows?: Array<{
          platformId?: string;
          platformName?: string;
          host?: string;
          addSiteUrl?: string;
          automationSteps?: AutomationStep[];
          selectors?: Partial<PlatformSelectors>;
        }>;
      };
      const flows = Array.isArray(payload.recordedFlows) ? payload.recordedFlows : [];
      if (flows.length === 0) return 0;

      let currentPlatforms = await fetchPlatforms(user.uid);
      const normHost = (h?: string) => (h || '').toLowerCase().replace(/^www\./, '').trim();
      const hostFromUrl = (u?: string) => {
        try {
          return u ? normHost(new URL(u).hostname) : '';
        } catch {
          return '';
        }
      };

      const savedNames: string[] = [];
      for (const flow of flows) {
        const flowSteps = Array.isArray(flow.automationSteps) ? flow.automationSteps.slice(0, 50) : [];
        if (flowSteps.length === 0) continue;

        const flowHost = normHost(flow.host) || hostFromUrl(flow.addSiteUrl);
        const existing = currentPlatforms.find((p) => {
          if (flow.platformId && (p.id === flow.platformId || p.slug === flow.platformId)) return true;
          if (!flowHost) return false;
          const addH = hostFromUrl(p.addSiteUrl);
          const myH = hostFromUrl(p.mySitesUrl);
          return (
            (addH && (flowHost === addH || flowHost.endsWith(`.${addH}`) || addH.endsWith(`.${flowHost}`))) ||
            (myH && (flowHost === myH || flowHost.endsWith(`.${myH}`) || myH.endsWith(`.${flowHost}`)))
          );
        });

        const mergedSelectors: PlatformSelectors = {
          urlInput: flow.selectors?.urlInput || existing?.selectors?.urlInput || '',
          gpPriceInput: flow.selectors?.gpPriceInput || existing?.selectors?.gpPriceInput || '',
          liPriceInput: flow.selectors?.liPriceInput || existing?.selectors?.liPriceInput || '',
          nicheInput: flow.selectors?.nicheInput || existing?.selectors?.nicheInput || '',
          languageInput: flow.selectors?.languageInput || existing?.selectors?.languageInput || '',
          notesInput: flow.selectors?.notesInput || existing?.selectors?.notesInput || '',
          submitButton: flow.selectors?.submitButton || existing?.selectors?.submitButton || '',
          existingDomainRow:
            flow.selectors?.existingDomainRow || existing?.selectors?.existingDomainRow || '',
        };

        if (existing) {
          await savePlatform(
            user.uid,
            {
              slug: existing.slug,
              name: existing.name,
              mode: existing.mode,
              duplicatePolicy: existing.duplicatePolicy,
              priceMarkupPercent: existing.priceMarkupPercent,
              priceFlatMarkup: existing.priceFlatMarkup,
              pricingSource: existing.customPricingRule?.enabled ? 'platform' : 'global',
              taxPercent: existing.taxPercent,
              customPricingRule: existing.customPricingRule,
              addSiteUrl: existing.addSiteUrl || flow.addSiteUrl || '',
              mySitesUrl: existing.mySitesUrl,
              browserProfile: existing.browserProfile,
              autoSaveEnabled: existing.autoSaveEnabled,
              delaySeconds: existing.delaySeconds,
              selectors: mergedSelectors,
              setupNotes:
                existing.setupNotes ||
                `Recorded via 1-Click Extension Recorder (${flowSteps.length} steps)`,
              automationSteps: flowSteps,
            },
            existing.id
          );
          savedNames.push(`${existing.name} (${flowSteps.length} steps)`);
        } else {
          const baseName = (flow.platformName || flowHost || 'Recorded Platform').slice(0, 100);
          const cleanSlug =
            (flowHost || baseName)
              .toLowerCase()
              .replace(/[^a-z0-9_-]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 64) || 'recorded_platform';
          await savePlatform(user.uid, {
            slug: cleanSlug,
            name: baseName,
            mode: 'extension',
            duplicatePolicy: 'skip_existing',
            priceMarkupPercent: 15,
            priceFlatMarkup: 0,
            addSiteUrl: flow.addSiteUrl || (flowHost ? `https://${flowHost}` : ''),
            mySitesUrl: '',
            browserProfile: 'Chrome Profile 1',
            autoSaveEnabled: true,
            delaySeconds: 4,
            selectors: mergedSelectors,
            setupNotes: `Recorded via 1-Click Extension Recorder (${flowSteps.length} steps)`,
            automationSteps: flowSteps,
          });
          savedNames.push(`${baseName} (${flowSteps.length} steps)`);
        }
        currentPlatforms = await fetchPlatforms(user.uid);
      }

      setPlatforms(currentPlatforms);
      if (savedNames.length > 0) {
        setRecordedNotice(`Synced recorded steps to: ${savedNames.join(', ')}`);
      }
      return savedNames.length;
    } catch {
      return 0;
    } finally {
      syncingRecordedRef.current = false;
    }
  }, [profile?.syncToken, user]);

  useEffect(() => {
    if (!user || !profile?.syncToken) return;
    void syncRecordedFlows();
    const onFocus = () => {
      void syncRecordedFlows();
    };
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      void syncRecordedFlows();
    }, 6000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [user, profile?.syncToken, syncRecordedFlows]);

  useEffect(() => {
    const token = profile?.syncToken;
    if (!token) return;
    fetch('/api/quotas/sync-keys', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sync-token': token,
      },
      body: JSON.stringify({
        syncToken: token,
        geminiKeys: secrets.geminiApiKeys || [],
      }),
    }).catch(() => {
      // Non-fatal background sync
    });
  }, [profile?.syncToken, secrets.geminiApiKeys]);

  useEffect(() => {
    const token = profile?.syncToken;
    if (!user || !token || loadingData) return;
    const bridgePlatforms = platforms.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      mode: p.mode,
      duplicatePolicy: p.duplicatePolicy,
      addSiteUrl: p.addSiteUrl,
      mySitesUrl: p.mySitesUrl,
      browserProfile: p.browserProfile,
      autoSaveEnabled: p.autoSaveEnabled,
      delaySeconds: p.delaySeconds,
      priceMarkupPercent: p.priceMarkupPercent,
      priceFlatMarkup: p.priceFlatMarkup,
      selectors: p.selectors,
      automationSteps: p.automationSteps || [],
    }));
    const activeSiteIds = sites.map((s) => s.id);
    const activeDomains = sites.map((s) => normalizeDomain(s.domain)).filter(Boolean);
    const activeIdsSet = new Set(activeSiteIds);
    const activeDomainsSet = new Set(activeDomains);

    const payload = {
      appUrl: window.location.origin,
      syncToken: token,
      platforms: bridgePlatforms,
      activeSiteIds,
      activeDomains,
      pushedAt: Date.now(),
    };
    try {
      window.localStorage.setItem('semitynjournal_bridge_platforms', JSON.stringify(payload));
      const rawQ = window.localStorage.getItem('semitynjournal_bridge_queue');
      if (rawQ) {
        const parsedQ = JSON.parse(rawQ);
        if (parsedQ?.syncToken && parsedQ.syncToken !== token) {
          window.localStorage.removeItem('semitynjournal_bridge_queue');
        } else if (Array.isArray(parsedQ?.items)) {
          parsedQ.items = parsedQ.items.filter(
            (it: { siteId?: string; domain?: string }) =>
              (it.siteId && activeIdsSet.has(it.siteId)) ||
              (it.domain && activeDomainsSet.has(normalizeDomain(it.domain)))
          );
          window.localStorage.setItem('semitynjournal_bridge_queue', JSON.stringify(parsedQ));
        }
      }
      window.postMessage({ source: 'SEMITYNJOURNAL_WEB', type: 'PUSH_PLATFORMS', payload }, '*');
    } catch {
      // Non-fatal storage error
    }
    fetch('/api/extension/platforms', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sync-token': token,
      },
      body: JSON.stringify({
        syncToken: token,
        platforms: bridgePlatforms,
        activeSiteIds,
        activeDomains,
      }),
    }).catch(() => {
      // Non-fatal background sync
    });
  }, [user, profile?.syncToken, platforms, sites, loadingData]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError('');
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSaveSite(
    draft: Omit<PublisherSite, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) {
    if (!user) return;
    await upsertSite(user.uid, draft, existingId);
    setSites(await fetchSites(user.uid));
  }

  async function handleBulkImport(drafts: Array<Partial<PublisherSite>>) {
    if (!user) return 0;
    const existingByDomain = new Map<string, PublisherSite>();
    for (const s of sites) {
      const dom = normalizeDomain(s.domain || s.url || '');
      if (dom && !existingByDomain.has(dom)) {
        existingByDomain.set(dom, s);
      }
    }
    const mergedDrafts = drafts.map((d) => {
      if (d.id) return d;
      const dom = normalizeDomain(d.domain || d.url || '');
      const hit = dom ? existingByDomain.get(dom) : undefined;
      return hit ? { ...d, id: hit.id } : d;
    });
    const count = await bulkImportSites(user.uid, mergedDrafts);
    setSites(await fetchSites(user.uid));
    return count;
  }

  async function handleDeleteSite(siteId: string) {
    if (!user) return;
    await removeSite(user.uid, siteId);
    setSites((prev) => prev.filter((s) => s.id !== siteId));
  }

  async function handleRemoveDomainFromPlatforms(domain: string): Promise<number> {
    if (!user) return 0;
    const removed = await removeKnownDomainRecords(user.uid, domain);
    if (removed > 0) {
      const [updatedKnown, updatedPlatforms] = await Promise.all([
        fetchKnownPlatformSites(user.uid),
        fetchPlatforms(user.uid),
      ]);
      setKnownSites(updatedKnown);
      setPlatforms(updatedPlatforms);
    }
    return removed;
  }

  async function handleRemoveDuplicateSites(siteIds: string[]): Promise<number> {
    if (!user || siteIds.length === 0) return 0;
    const removed = await removeSitesBatch(user.uid, siteIds);
    const idSet = new Set(siteIds);
    setSites((prev) => prev.filter((s) => !idSet.has(s.id)));
    return removed;
  }

  async function handleSavePlatform(
    draft: Omit<
      PlatformConfig,
      'id' | 'ownerId' | 'knownExistingDomainsCount' | 'createdAt' | 'updatedAt'
    >,
    existingId?: string
  ): Promise<string> {
    if (!user) return '';
    const savedId = await savePlatform(user.uid, draft, existingId);
    setPlatforms(await fetchPlatforms(user.uid));
    return savedId;
  }

  async function handleSavePricingAssignment(
    platformId: string,
    assignment: {
      taxPercent?: number;
      customPricingRule?: PlatformCustomPricingRule;
    }
  ) {
    if (!user) return;
    await updatePlatformPricingAssignment(user.uid, platformId, assignment);
    setPlatforms((prev) =>
      prev.map((p) => {
        if (p.id !== platformId) return p;
        const nextCustom =
          assignment.customPricingRule !== undefined
            ? assignment.customPricingRule
            : p.customPricingRule;
        return {
          ...p,
          taxPercent: assignment.taxPercent,
          customPricingRule: nextCustom,
          pricingSource: nextCustom?.enabled ? 'platform' : 'global',
        };
      })
    );
  }

  async function handleDeletePlatform(platformId: string) {
    if (!user) return;
    await removePlatform(user.uid, platformId);
    setPlatforms((prev) => prev.filter((p) => p.id !== platformId));
  }

  async function handleRecordKnownDomains(
    platformId: string,
    domains: string[],
    source: 'api_sync' | 'mcp_sync' | 'extension_scan' | 'campaign_run',
    priceByDomain?: Record<string, number>
  ) {
    if (!user) return 0;
    const count = await recordKnownPlatformDomains(
      user.uid,
      platformId,
      domains,
      source,
      priceByDomain
    );
    const [updatedKnown, updatedPlatforms] = await Promise.all([
      fetchKnownPlatformSites(user.uid),
      fetchPlatforms(user.uid),
    ]);
    setKnownSites(updatedKnown);
    setPlatforms(updatedPlatforms);
    return count;
  }

  async function handleDeleteKnownSite(platformId: string, recordId: string): Promise<number> {
    if (!user) return 0;
    const remaining = await removeKnownPlatformSite(user.uid, platformId, recordId);
    const [updatedKnown, updatedPlatforms] = await Promise.all([
      fetchKnownPlatformSites(user.uid),
      fetchPlatforms(user.uid),
    ]);
    setKnownSites(updatedKnown);
    setPlatforms(updatedPlatforms);
    return remaining;
  }

  async function handleDeleteKnownSitesBatch(
    platformId: string,
    recordIds: string[]
  ): Promise<{ deletedCount: number; remainingCount: number }> {
    if (!user || recordIds.length === 0) return { deletedCount: 0, remainingCount: 0 };
    const result = await removeKnownPlatformSitesBatch(user.uid, platformId, recordIds);
    const [updatedKnown, updatedPlatforms] = await Promise.all([
      fetchKnownPlatformSites(user.uid),
      fetchPlatforms(user.uid),
    ]);
    setKnownSites(updatedKnown);
    setPlatforms(updatedPlatforms);
    return result;
  }

  async function handleDeduplicateKnownSites(
    platformId: string
  ): Promise<{ removedCount: number; remainingCount: number }> {
    if (!user) return { removedCount: 0, remainingCount: 0 };
    const result = await deduplicateKnownPlatformSites(user.uid, platformId);
    const [updatedKnown, updatedPlatforms] = await Promise.all([
      fetchKnownPlatformSites(user.uid),
      fetchPlatforms(user.uid),
    ]);
    setKnownSites(updatedKnown);
    setPlatforms(updatedPlatforms);
    return result;
  }

  async function handleCreateCampaign(params: {
    name: string;
    platform: PlatformConfig;
    offeringType: OfferingType;
    items: Array<{
      siteId: string;
      domain: string;
      url: string;
      niche: string;
      language: string;
      guestPostPrice: number;
      linkInsertionPrice: number;
      currency: string;
      initialStatus: QueueItemStatus;
      initialMessage: string;
    }>;
  }) {
    if (!user) throw new Error('Not signed in');
    const created = await createCampaignWithItems(user.uid, params);
    setCampaigns(await fetchCampaigns(user.uid));
    return created;
  }

  async function handleLoadCampaignItems(campaignId: string): Promise<CampaignQueueItem[]> {
    if (!user) return [];
    return fetchCampaignItems(user.uid, campaignId);
  }

  async function handleApplyItemUpdates(
    campaignId: string,
    updates: Array<{ itemId: string; status: QueueItemStatus; message: string }>
  ) {
    if (!user) return;
    await updateCampaignItemAndTotals(user.uid, campaignId, updates);
    setCampaigns(await fetchCampaigns(user.uid));
  }

  async function handleDeleteCampaign(campaignId: string) {
    if (!user) return;
    await removeCampaign(user.uid, campaignId);
    setCampaigns((prev) => prev.filter((c) => c.id !== campaignId));
  }

  async function handleRegenerateToken() {
    if (!user) return '';
    const newToken = await regenerateSyncToken(user.uid);
    setProfile((prev) => (prev ? { ...prev, syncToken: newToken } : prev));
    return newToken;
  }

  async function handleSaveSecrets(next: {
    growwerApiKey: string;
    linkioApiKey: string;
    linkioAccessMode?: 'full_api' | 'mcp';
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    linkavistaApiKey?: string;
    semjuicePublicKey?: string;
    semjuiceSecretKey?: string;
    semjuiceApiBaseUrl?: string;
    customLookupApis?: CustomLookupApiConfig[];
    geminiApiKeys?: GeminiApiKeyConfig[];
    telegramBotToken?: string;
    alertWebhookUrl?: string;
  }) {
    if (!user) return;
    await savePrivateSecrets(user.uid, {
      ...next,
      linkioAccessMode: next.linkioAccessMode ?? secrets.linkioAccessMode,
      linkavistaApiKey: next.linkavistaApiKey ?? secrets.linkavistaApiKey ?? '',
      semjuicePublicKey: next.semjuicePublicKey ?? secrets.semjuicePublicKey ?? '',
      semjuiceSecretKey: next.semjuiceSecretKey ?? secrets.semjuiceSecretKey ?? '',
      semjuiceApiBaseUrl: next.semjuiceApiBaseUrl ?? secrets.semjuiceApiBaseUrl ?? '',
      geminiApiKeys: next.geminiApiKeys ?? secrets.geminiApiKeys ?? [],
      telegramBotToken: next.telegramBotToken ?? secrets.telegramBotToken ?? '',
      alertWebhookUrl: next.alertWebhookUrl ?? secrets.alertWebhookUrl ?? '',
    });
    setSecrets(await getPrivateSecrets(user.uid));
  }

  function logWorkspaceAction(
    action: string,
    category: AuditLogEntry['category'],
    summary: string
  ) {
    if (!user) return;
    void appendAuditLog(user.uid, {
      action,
      category,
      summary,
      actorEmail: user.email || 'unknown',
      actorRole: activeRole,
    }).then((created) => {
      if (created) setAuditLogs((prev) => [created, ...prev].slice(0, 120));
    });
  }

  function triggerAutoAlert(
    kind: 'order' | 'upload_fail' | 'sync_issue',
    title: string,
    message: string
  ) {
    if (!workspaceSettings.alertsEnabled) return;
    if (kind === 'order' && !workspaceSettings.alertOnOrder) return;
    if (kind === 'upload_fail' && !workspaceSettings.alertOnUploadFail) return;
    if (kind === 'sync_issue' && !workspaceSettings.alertOnSyncIssue) return;
    if (!secrets.telegramBotToken && !secrets.alertWebhookUrl) return;
    void fetch('/api/alerts/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        message,
        severity: kind === 'order' ? 'success' : 'error',
        telegramBotToken: secrets.telegramBotToken,
        telegramChatId: workspaceSettings.telegramChatId,
        webhookUrl: secrets.alertWebhookUrl,
      }),
    }).catch(() => {});
  }

  async function handleSaveWorkspaceSettings(
    next: Omit<WorkspaceSettings, 'ownerId' | 'updatedAt'>
  ) {
    if (!user) return;
    await saveWorkspaceSettings(user.uid, next);
    setWorkspaceSettings({ ...next, ownerId: user.uid });
  }

  async function handleSaveTeamMember(
    member: {
      email: string;
      displayName: string;
      role: TeamRole;
      status: TeamMember['status'];
      hideCostPrices: boolean;
      hideApiKeys: boolean;
    },
    existingId?: string
  ) {
    if (!user) return;
    const saved = await saveTeamMember(user.uid, member, existingId);
    setTeamMembers((prev) => {
      const idx = prev.findIndex((m) => m.id === saved.id);
      if (idx >= 0) return prev.map((m) => (m.id === saved.id ? saved : m));
      return [saved, ...prev];
    });
  }

  async function handleRemoveTeamMember(memberId: string) {
    if (!user) return;
    await removeTeamMember(user.uid, memberId);
    setTeamMembers((prev) => prev.filter((m) => m.id !== memberId));
    logWorkspaceAction('remove_member', 'team', `Removed team member ${memberId}.`);
  }

  async function handleCreatePitchList(params: {
    title: string;
    clientName: string;
    brandName: string;
    brandTagline: string;
    contactEmail: string;
    currency: string;
    markupPercent: number;
    flatMarkup: number;
    note: string;
    sites: PitchSiteSnapshot[];
  }) {
    if (!user) throw new Error('Not signed in');
    const created = await createPitchList(user.uid, params);
    setPitchLists((prev) => [created, ...prev]);
    logWorkspaceAction(
      'create_pitch_list',
      'portal',
      `Created client pitch link "${created.title}" (${created.sites.length} sites).`
    );
    return created;
  }

  async function handleTogglePitchList(list: PitchList, active: boolean) {
    if (!user) return;
    await togglePitchListActive(user.uid, list, active);
    setPitchLists((prev) => prev.map((l) => (l.id === list.id ? { ...l, active } : l)));
    logWorkspaceAction(
      active ? 'activate_pitch_list' : 'pause_pitch_list',
      'portal',
      `${active ? 'Activated' : 'Paused'} pitch link "${list.title}".`
    );
  }

  async function handleDeletePitchList(shareId: string) {
    await deletePitchList(shareId);
    setPitchLists((prev) => prev.filter((l) => l.id !== shareId));
    logWorkspaceAction('delete_pitch_list', 'portal', `Deleted pitch link ${shareId}.`);
  }

  async function handleQueueHealthJob(domains: string[]) {
    if (!syncToken || domains.length === 0) return;
    const resp = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sync-token': syncToken },
      body: JSON.stringify({
        token: syncToken,
        type: 'health_check',
        title: `Domain Health Check (${domains.length} sites)`,
        items: domains.map((d) => ({ label: d, domain: d })),
      }),
    });
    const json = (await resp.json()) as { ok?: boolean; error?: string };
    if (!resp.ok || !json.ok) throw new Error(json.error || 'Failed to queue job');
    logWorkspaceAction(
      'queue_health_job',
      'sync',
      `Queued background health check for ${domains.length} domain(s).`
    );
  }

  async function handleSaveLinkedSheet(linkedSheetUrl: string, linkedSheetName: string) {
    if (!user) return;
    await saveLinkedSheetConfig(user.uid, linkedSheetUrl, linkedSheetName);
    setProfile((prev) =>
      prev ? { ...prev, linkedSheetUrl, linkedSheetName } : prev
    );
  }

  function handleChangeAutoSyncInterval(next: AutoSyncInterval) {
    setAutoSyncInterval(next);
    try {
      localStorage.setItem('semityn_autosync_interval', next);
    } catch {
      // ignore storage errors
    }
  }

  const handleRunFullSync = useCallback(async () => {
    if (!user || syncingAllRef.current) return;
    syncingAllRef.current = true;
    setSyncingAll(true);
    const logs: SyncLogEntry[] = [];
    try {
      for (const p of platforms) {
        const s = `${p.slug} ${p.name}`.toLowerCase();
        const builtin = s.includes('linkio')
          ? 'linkio'
          : s.includes('growwer')
            ? 'growwer'
            : s.includes('collaborator')
              ? 'collaborator'
              : s.includes('linkavista')
                ? 'linkavista'
                : s.includes('semjuice')
                  ? 'semjuice'
                  : s.includes('linkwatcher')
                    ? 'linkwatcher'
                    : null;

        let apiKey = '';
        let secretKey = '';
        let endpointUrl = '';
        let accessMode: 'full_api' | 'mcp' = 'full_api';
        let authScheme: 'bearer' | 'x_api_key' = 'bearer';

        if (builtin === 'linkio') {
          apiKey = secrets.linkioApiKey?.trim() || '';
          accessMode =
            secrets.linkioAccessMode === 'mcp' ||
            (!apiKey.startsWith('acc_') && secrets.linkioAccessMode !== 'full_api')
              ? 'mcp'
              : 'full_api';
        } else if (builtin === 'growwer') {
          apiKey = secrets.growwerApiKey?.trim() || '';
        } else if (builtin === 'collaborator') {
          apiKey = secrets.collaboratorApiKey?.trim() || '';
          authScheme = 'x_api_key';
        } else if (builtin === 'linkavista') {
          apiKey = secrets.linkavistaApiKey?.trim() || '';
          authScheme = 'x_api_key';
        } else if (builtin === 'semjuice') {
          apiKey = secrets.semjuicePublicKey?.trim() || '';
          secretKey = secrets.semjuiceSecretKey?.trim() || '';
          endpointUrl = secrets.semjuiceApiBaseUrl?.trim() || '';
          authScheme = 'x_api_key';
        } else if (builtin === 'linkwatcher') {
          apiKey = secrets.linkwatcherApiKey?.trim() || '';
        } else {
          const customCfg = (secrets.customLookupApis || []).find(
            (c) =>
              c.enabled &&
              c.endpointUrl.trim() &&
              (c.platformId === p.id || c.name.trim().toLowerCase() === p.name.trim().toLowerCase())
          );
          if (customCfg) {
            apiKey = customCfg.apiKey || '';
            endpointUrl = customCfg.endpointUrl.trim();
            accessMode = customCfg.protocol === 'mcp' ? 'mcp' : 'full_api';
            authScheme = customCfg.authScheme;
          }
        }

        if (!apiKey && !endpointUrl) continue;
        if (builtin === 'semjuice' && (!apiKey || !secretKey || !endpointUrl)) continue;

        try {
          const resp = await fetch('/api/platforms/test-and-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              slug: builtin || p.slug,
              name: p.name,
              accessMode,
              apiKey,
              secretKey: secretKey || undefined,
              endpointUrl,
              authScheme,
            }),
          });
          const data = (await resp.json()) as {
            ok?: boolean;
            error?: string;
            message?: string;
            domains?: string[];
            priceByDomain?: Record<string, number>;
          };
          if (resp.ok && data.ok) {
            const doms = Array.isArray(data.domains) ? data.domains : [];
            if (doms.length > 0) {
              await recordKnownPlatformDomains(
                user.uid,
                p.id,
                doms,
                accessMode === 'mcp' ? 'mcp_sync' : 'api_sync',
                data.priceByDomain
              );
            }
            logs.push({
              platformId: p.id,
              platformName: p.name,
              ok: true,
              domainsFound: doms.length,
              message: data.message || `Synced ${doms.length} domain(s).`,
              syncedAt: new Date().toISOString(),
            });
          } else {
            logs.push({
              platformId: p.id,
              platformName: p.name,
              ok: false,
              domainsFound: 0,
              message: data.error || data.message || `HTTP ${resp.status}`,
              syncedAt: new Date().toISOString(),
            });
          }
        } catch (err) {
          logs.push({
            platformId: p.id,
            platformName: p.name,
            ok: false,
            domainsFound: 0,
            message: err instanceof Error ? err.message : 'Sync failed',
            syncedAt: new Date().toISOString(),
          });
        }
      }

      if (logs.some((l) => l.ok && l.domainsFound > 0)) {
        const [updatedKnown, updatedPlatforms] = await Promise.all([
          fetchKnownPlatformSites(user.uid),
          fetchPlatforms(user.uid),
        ]);
        setKnownSites(updatedKnown);
        setPlatforms(updatedPlatforms);
      }

      const ts = new Date().toISOString();
      setLastAutoSyncAt(ts);
      setSyncLogs(logs);
      try {
        localStorage.setItem('semityn_autosync_last', ts);
      } catch {
        // ignore storage errors
      }
    } finally {
      syncingAllRef.current = false;
      setSyncingAll(false);
    }
  }, [user, platforms, secrets]);

  // Run scheduled auto-sync while the app is open when interval is due
  useEffect(() => {
    if (!user || autoSyncInterval === 'off' || platforms.length === 0) return;
    const hours = autoSyncInterval === '6h' ? 6 : autoSyncInterval === '12h' ? 12 : 24;
    const intervalMs = hours * 3600 * 1000;

    const checkAndSync = () => {
      const lastMs = lastAutoSyncAt ? new Date(lastAutoSyncAt).getTime() : 0;
      if (!lastMs || Date.now() - lastMs >= intervalMs) {
        void handleRunFullSync();
      }
    };

    const timer = setInterval(checkAndSync, 15 * 60 * 1000);
    return () => clearInterval(timer);
  }, [user, autoSyncInterval, lastAutoSyncAt, platforms.length, handleRunFullSync]);

  // Public read-only client portal mode (?pitch=<shareId>) requires no login
  if (pitchShareId) {
    return <PublicPitchPortal shareId={pitchShareId} />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading SemitynJournal...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="text-xs font-semibold text-blue-700 tracking-wide">SemitynJournal</div>
          <h1 className="mt-2 text-2xl font-bold text-slate-900 tracking-tight">
            Publisher Multi-Platform Campaign Studio
          </h1>
          <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
            Manage your website inventory and prices once, sync duplicates across Growwer and Linkio, and run 1-by-1 automated uploads across every browser profile.
          </p>

          <div className="mt-6 pt-5 border-t border-slate-100 space-y-2 text-xs text-slate-600">
            <div>01. Master Inventory with AI Bulk Sheet Parser &amp; Pricing Advisor</div>
            <div>02. Per-Platform Duplicate Policies (Skip Existing vs Update Price)</div>
            <div>03. Multi-Browser Chrome Extension for Chrome, Edge, Brave &amp; AdsPower</div>
          </div>

          {authError && (
            <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={signingIn}
            className="mt-6 w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </button>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: NavSection; label: string; icon: typeof Layers }> = [
    { id: 'inventory', label: 'Master Inventory', icon: Layers },
    { id: 'pricing', label: 'Pricing Rules', icon: BadgeDollarSign },
    { id: 'check', label: 'Check From Platform', icon: ScanSearch },
    {
      id: 'orders',
      label: orderCartItems.length > 0 ? `Orders & Checkout (${orderCartItems.length})` : 'Orders & Checkout',
      icon: ShoppingBag,
    },
    { id: 'platforms', label: 'Platforms & Rules', icon: Globe },
    { id: 'discover', label: 'Platform Finder', icon: Compass },
    { id: 'sitesFinder', label: 'Sites Finder (SaaS)', icon: Sparkles },
    { id: 'campaigns', label: 'Campaign Runner', icon: Play },
    { id: 'health', label: 'Rank & Health', icon: ShieldCheck },
    { id: 'portal', label: 'Client Portal', icon: Share2 },
    { id: 'analytics', label: 'Analytics & Sync', icon: BarChart3 },
    { id: 'agency', label: 'Agency Hub', icon: SlidersHorizontal },
    ...(!hideApiKeys
      ? [
          { id: 'api' as NavSection, label: 'API & Quotas', icon: Activity },
          { id: 'extension' as NavSection, label: 'Extension & Keys', icon: Puzzle },
        ]
      : []),
  ];

  const sectionTitle: Record<NavSection, string> = {
    inventory: 'Master Inventory',
    pricing: 'Global Pricing Rules & Tax',
    check: 'Check From Platform',
    orders: 'Multi-Platform Orders & Checkout',
    platforms: 'Platforms & Duplicate Rules',
    discover: 'Platform Finder & Daily Discovery',
    sitesFinder: 'SaaS & Keyword Sites Finder',
    campaigns: 'Campaign Runner',
    health: 'Bulk Global Rank (Top 1M) & Domain Health',
    portal: 'Client Portal & Pitch Lists',
    analytics: 'Analytics, Profit & Auto-Sync',
    agency: 'Agency Hub (Guardrails, Alerts, Team, Jobs & AI)',
    api: 'API & Daily Quotas',
    extension: 'Multi-Browser Extension & Keys',
  };

  function handleAddToOrderCart(item: OrderCartItem) {
    setOrderCartItems((prev) => {
      const exists = prev.some((x) => x.id === item.id);
      if (exists) return prev.filter((x) => x.id !== item.id);
      return [...prev, item].slice(0, 50);
    });
  }

  async function handleSaveOrderBatch(params: {
    targetUrl: string;
    anchorText: string;
    completeCheckout: boolean;
    results: PlatformOrderItemResult[];
  }) {
    if (!user) throw new Error('Not signed in');
    const saved = await saveOrderBatch(user.uid, params);
    setOrderBatches((prev) => [saved, ...prev]);
    logWorkspaceAction(
      'place_order',
      'order',
      `Saved order batch for ${params.targetUrl} (${saved.submittedCount}/${saved.totalItems} submitted).`
    );
    triggerAutoAlert(
      'order',
      'New Order Batch Submitted',
      `${saved.submittedCount}/${saved.totalItems} order item(s) for ${params.targetUrl} · est. ${saved.currency} ${saved.totalEstimatedSpend}`
    );
    return saved;
  }

  const syncToken = profile?.syncToken || '';
  const extensionZipHref = `/api/extension/download?token=${encodeURIComponent(
    syncToken
  )}&workspace=${encodeURIComponent(profile?.displayName || 'SemitynJournal')}`;

  async function handleDownloadExtensionZip() {
    if (!syncToken || downloadingExt) return;
    setDownloadingExt(true);
    setDownloadError('');
    try {
      const resp = await fetch(extensionZipHref);
      if (!resp.ok) {
        let msg = `Download failed (HTTP ${resp.status})`;
        try {
          const errJson = (await resp.json()) as { error?: string };
          if (errJson?.error) msg = errJson.error;
        } catch {
          // Keep HTTP status message
        }
        throw new Error(msg);
      }
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = 'semitynjournal-extension.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Failed to download extension ZIP');
    } finally {
      setDownloadingExt(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            SemitynJournal
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <PWAInstallButton />
          <div className="text-xs">
            <div className="font-medium text-slate-900 truncate">
              {user.displayName || 'Publisher'}
            </div>
            <div className="text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-base font-bold text-slate-900">
                SemitynJournal
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden text-slate-600 hover:text-slate-900"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span className="font-medium text-slate-900">SemitynJournal</span>
              <span className="mx-2">/</span>
              <span>{sectionTitle[section]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
            {downloadError && (
              <span className="text-xs text-red-600 max-w-[220px] truncate">{downloadError}</span>
            )}
            {syncToken ? (
              <button
                type="button"
                onClick={handleDownloadExtensionZip}
                disabled={downloadingExt}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingExt ? 'Downloading ZIP...' : 'Download Extension'}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-400 bg-slate-100 rounded-lg whitespace-nowrap">
                Loading Extension...
              </span>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1400px] w-full mx-auto space-y-6">
          {/* Compact KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">Master Sites</div>
              <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900">
                {sites.length}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Configured Platforms</div>
              <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900">
                {platforms.length}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Campaign Runs</div>
              <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900">
                {campaigns.length}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Known Existing Listings</div>
              <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900">
                {knownSites.length}
              </div>
            </div>
          </div>

          {section === 'inventory' && (
            <InventoryView
              uid={user.uid}
              syncToken={syncToken}
              sites={sites}
              platforms={platforms}
              globalPricingRule={workspaceSettings.pricingRule}
              loading={loadingData}
              linkedSheetUrl={profile?.linkedSheetUrl}
              linkedSheetName={profile?.linkedSheetName}
              onSaveLinkedSheet={handleSaveLinkedSheet}
              onSaveSite={handleSaveSite}
              onBulkImport={handleBulkImport}
              onDeleteSite={handleDeleteSite}
              onRemoveDuplicateSites={handleRemoveDuplicateSites}
              onRemoveDomainFromPlatforms={handleRemoveDomainFromPlatforms}
            />
          )}

          {section === 'pricing' && (
            <PricingRulesView
              settings={workspaceSettings}
              platforms={platforms}
              onSaveSettings={handleSaveWorkspaceSettings}
              onSavePricingAssignment={handleSavePricingAssignment}
            />
          )}

          {section === 'check' && (
            <CheckPlatformView
              secrets={secrets}
              sites={sites}
              platforms={platforms}
              orderCartItems={orderCartItems}
              onAddToOrderCart={handleAddToOrderCart}
              onOpenOrders={() => setSection('orders')}
              onSaveSecrets={handleSaveSecrets}
              onSaveSite={handleSaveSite}
            />
          )}

          {section === 'orders' && (
            <OrdersView
              cartItems={orderCartItems}
              secrets={secrets}
              platforms={platforms}
              sites={sites}
              orderBatches={orderBatches}
              onAddToOrderCart={handleAddToOrderCart}
              onRemoveCartItem={(id) =>
                setOrderCartItems((prev) => prev.filter((x) => x.id !== id))
              }
              onUpdateCartItemType={(id, orderType) =>
                setOrderCartItems((prev) =>
                  prev.map((x) => (x.id === id ? { ...x, orderType } : x))
                )
              }
              onClearCart={() => setOrderCartItems([])}
              onSaveOrderBatch={handleSaveOrderBatch}
              onSaveSecrets={handleSaveSecrets}
              onGoToCheckPlatforms={() => setSection('check')}
            />
          )}

          {section === 'platforms' && (
            <PlatformsView
              platforms={platforms}
              sites={sites}
              knownSites={knownSites}
              secrets={secrets}
              globalPricingRule={workspaceSettings.pricingRule}
              eurRate={workspaceSettings.fxRates?.EUR || 0.92}
              syncToken={syncToken}
              recordedNotice={recordedNotice}
              onClearRecordedNotice={() => setRecordedNotice('')}
              onPullRecordedSteps={syncRecordedFlows}
              onSavePlatform={handleSavePlatform}
              onSavePricingAssignment={handleSavePricingAssignment}
              onDeletePlatform={handleDeletePlatform}
              onRecordKnownDomains={handleRecordKnownDomains}
              onDeleteKnownSite={handleDeleteKnownSite}
              onDeleteKnownSitesBatch={handleDeleteKnownSitesBatch}
              onDeduplicateKnownSites={handleDeduplicateKnownSites}
              onSaveSecrets={handleSaveSecrets}
            />
          )}

          {section === 'discover' && (
            <PlatformFinderView
              uid={user.uid}
              syncToken={syncToken}
              platforms={platforms}
              secrets={secrets}
              onSavePlatform={handleSavePlatform}
            />
          )}

          {section === 'sitesFinder' && (
            <SitesFinderView
              uid={user.uid}
              syncToken={syncToken}
              sites={sites}
              secrets={secrets}
            />
          )}

          {section === 'campaigns' && (
            <CampaignsView
              syncToken={syncToken}
              sites={sites}
              platforms={platforms}
              knownSites={knownSites}
              campaigns={campaigns}
              secrets={secrets}
              globalPricingRule={workspaceSettings.pricingRule}
              fxRates={workspaceSettings.fxRates}
              onCreateCampaign={handleCreateCampaign}
              onLoadCampaignItems={handleLoadCampaignItems}
              onApplyItemUpdates={handleApplyItemUpdates}
              onDeleteCampaign={handleDeleteCampaign}
              onRecordKnownDomains={handleRecordKnownDomains}
            />
          )}

          {activeRole !== 'admin' && (
            <div className="px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center justify-between gap-3">
              <span>
                Previewing role: <strong className="uppercase">{activeRole}</strong>
                {hideCostPrices ? ' · Vendor costs hidden' : ''}
                {hideApiKeys ? ' · API keys & alert tokens hidden' : ''}
              </span>
              <button
                type="button"
                onClick={() => setActiveRole('admin')}
                className="font-semibold text-amber-900 underline"
              >
                Return to Admin
              </button>
            </div>
          )}

          {section === 'health' && (
            <DomainHealthView
              sites={sites}
              knownSites={knownSites}
              syncToken={syncToken}
              onLogAction={(action, summary) => logWorkspaceAction(action, 'inventory', summary)}
              onQueueHealthJob={handleQueueHealthJob}
            />
          )}

          {section === 'portal' && (
            <ClientPortalView
              sites={sites}
              pitchLists={pitchLists}
              settings={workspaceSettings}
              hideCostPrices={hideCostPrices}
              onCreatePitchList={handleCreatePitchList}
              onToggleActive={handleTogglePitchList}
              onDeleteList={handleDeletePitchList}
            />
          )}

          {section === 'analytics' && (
            <AnalyticsView
              sites={sites}
              platforms={platforms}
              knownSites={knownSites}
              campaigns={campaigns}
              orderBatches={orderBatches}
              secrets={secrets}
              autoSyncInterval={autoSyncInterval}
              onChangeAutoSyncInterval={handleChangeAutoSyncInterval}
              lastAutoSyncAt={lastAutoSyncAt}
              syncingAll={syncingAll}
              syncLogs={syncLogs}
              onRunFullSync={handleRunFullSync}
            />
          )}

          {section === 'agency' && (
            <AgencyHubView
              syncToken={syncToken}
              sites={sites}
              platforms={platforms}
              knownSites={knownSites}
              secrets={secrets}
              settings={workspaceSettings}
              teamMembers={teamMembers}
              auditLogs={auditLogs}
              activeRole={activeRole}
              onChangeRolePreview={setActiveRole}
              hideCostPrices={hideCostPrices}
              hideApiKeys={hideApiKeys}
              onSaveSettings={handleSaveWorkspaceSettings}
              onSaveSecrets={handleSaveSecrets}
              onSaveTeamMember={handleSaveTeamMember}
              onRemoveTeamMember={handleRemoveTeamMember}
              onLogAction={logWorkspaceAction}
            />
          )}

          {section === 'api' && !hideApiKeys && (
            <ApiQuotasView
              syncToken={syncToken}
              secrets={secrets}
              onSaveSecrets={handleSaveSecrets}
            />
          )}

          {section === 'extension' && !hideApiKeys && (
            <ExtensionHubView
              workspaceName={profile?.displayName || 'SemitynJournal'}
              syncToken={syncToken}
              secrets={secrets}
              downloadingExt={downloadingExt}
              downloadError={downloadError}
              onDownloadExtension={handleDownloadExtensionZip}
              onRegenerateToken={handleRegenerateToken}
              onSaveSecrets={handleSaveSecrets}
            />
          )}
        </main>
      </div>
      <OfflineIndicator />
    </div>
  );
}
