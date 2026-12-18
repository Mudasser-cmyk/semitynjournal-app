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
  Download,
  Globe,
  Layers,
  LogOut,
  Menu,
  Play,
  Puzzle,
  ScanSearch,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CampaignsView } from './components/CampaignsView';
import { CheckPlatformView } from './components/CheckPlatformView';
import { ExtensionHubView } from './components/ExtensionHubView';
import { InventoryView } from './components/InventoryView';
import { PlatformsView } from './components/PlatformsView';
import { auth } from './firebase';
import {
  bulkImportSites,
  createCampaignWithItems,
  ensureUserWorkspace,
  fetchCampaignItems,
  fetchCampaigns,
  fetchKnownPlatformSites,
  fetchPlatforms,
  fetchSites,
  getPrivateSecrets,
  recordKnownPlatformDomains,
  regenerateSyncToken,
  removePlatform,
  removeSite,
  saveLinkedSheetConfig,
  savePlatform,
  savePrivateSecrets,
  updateCampaignItemAndTotals,
  upsertSite,
} from './services/firestoreService';
import type {
  CampaignQueueItem,
  CampaignRun,
  CustomLookupApiConfig,
  OfferingType,
  PlatformConfig,
  PlatformKnownSite,
  PublisherSite,
  QueueItemStatus,
  UserIntegrationSecrets,
  UserProfile,
} from './types';

type NavSection = 'inventory' | 'check' | 'platforms' | 'campaigns' | 'extension';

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
    collaboratorApiKey: '',
    linkwatcherApiKey: '',
    customLookupApis: [],
  });
  const [sites, setSites] = useState<PublisherSite[]>([]);
  const [platforms, setPlatforms] = useState<PlatformConfig[]>([]);
  const [knownSites, setKnownSites] = useState<PlatformKnownSite[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRun[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [downloadingExt, setDownloadingExt] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  const loadWorkspaceData = useCallback(async (uid: string, displayName: string) => {
    setLoadingData(true);
    try {
      const wsProfile = await ensureUserWorkspace(uid, displayName);
      setProfile(wsProfile);
      const [userSecrets, siteList, platformList, knownList, campaignList] = await Promise.all([
        getPrivateSecrets(uid),
        fetchSites(uid),
        fetchPlatforms(uid),
        fetchKnownPlatformSites(uid),
        fetchCampaigns(uid),
      ]);
      setSecrets(userSecrets);
      setSites(siteList);
      setPlatforms(platformList);
      setKnownSites(knownList);
      setCampaigns(campaignList);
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
      }
    });
    return unsub;
  }, [loadWorkspaceData]);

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
    const count = await bulkImportSites(user.uid, drafts);
    setSites(await fetchSites(user.uid));
    return count;
  }

  async function handleDeleteSite(siteId: string) {
    if (!user) return;
    await removeSite(user.uid, siteId);
    setSites((prev) => prev.filter((s) => s.id !== siteId));
  }

  async function handleSavePlatform(
    draft: Omit<
      PlatformConfig,
      'id' | 'ownerId' | 'knownExistingDomainsCount' | 'createdAt' | 'updatedAt'
    >,
    existingId?: string
  ) {
    if (!user) return;
    await savePlatform(user.uid, draft, existingId);
    setPlatforms(await fetchPlatforms(user.uid));
  }

  async function handleDeletePlatform(platformId: string) {
    if (!user) return;
    await removePlatform(user.uid, platformId);
    setPlatforms((prev) => prev.filter((p) => p.id !== platformId));
  }

  async function handleRecordKnownDomains(
    platformId: string,
    domains: string[],
    source: 'api_sync' | 'mcp_sync' | 'extension_scan' | 'campaign_run'
  ) {
    if (!user) return 0;
    const count = await recordKnownPlatformDomains(user.uid, platformId, domains, source);
    const [updatedKnown, updatedPlatforms] = await Promise.all([
      fetchKnownPlatformSites(user.uid),
      fetchPlatforms(user.uid),
    ]);
    setKnownSites(updatedKnown);
    setPlatforms(updatedPlatforms);
    return count;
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

  async function handleRegenerateToken() {
    if (!user) return '';
    const newToken = await regenerateSyncToken(user.uid);
    setProfile((prev) => (prev ? { ...prev, syncToken: newToken } : prev));
    return newToken;
  }

  async function handleSaveSecrets(next: {
    growwerApiKey: string;
    linkioApiKey: string;
    collaboratorApiKey: string;
    linkwatcherApiKey?: string;
    customLookupApis?: CustomLookupApiConfig[];
  }) {
    if (!user) return;
    await savePrivateSecrets(user.uid, next);
    setSecrets(await getPrivateSecrets(user.uid));
  }

  async function handleSaveLinkedSheet(linkedSheetUrl: string, linkedSheetName: string) {
    if (!user) return;
    await saveLinkedSheetConfig(user.uid, linkedSheetUrl, linkedSheetName);
    setProfile((prev) =>
      prev ? { ...prev, linkedSheetUrl, linkedSheetName } : prev
    );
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
    { id: 'check', label: 'Check From Platform', icon: ScanSearch },
    { id: 'platforms', label: 'Platforms & Rules', icon: Globe },
    { id: 'campaigns', label: 'Campaign Runner', icon: Play },
    { id: 'extension', label: 'Extension & Keys', icon: Puzzle },
  ];

  const sectionTitle: Record<NavSection, string> = {
    inventory: 'Master Inventory',
    check: 'Check From Platform',
    platforms: 'Platforms & Duplicate Rules',
    campaigns: 'Campaign Runner',
    extension: 'Multi-Browser Extension & Keys',
  };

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
              sites={sites}
              loading={loadingData}
              linkedSheetUrl={profile?.linkedSheetUrl}
              linkedSheetName={profile?.linkedSheetName}
              onSaveLinkedSheet={handleSaveLinkedSheet}
              onSaveSite={handleSaveSite}
              onBulkImport={handleBulkImport}
              onDeleteSite={handleDeleteSite}
            />
          )}

          {section === 'check' && (
            <CheckPlatformView
              secrets={secrets}
              sites={sites}
              onSaveSecrets={handleSaveSecrets}
              onSaveSite={handleSaveSite}
            />
          )}

          {section === 'platforms' && (
            <PlatformsView
              platforms={platforms}
              sites={sites}
              secrets={secrets}
              onSavePlatform={handleSavePlatform}
              onDeletePlatform={handleDeletePlatform}
              onRecordKnownDomains={handleRecordKnownDomains}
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
              onCreateCampaign={handleCreateCampaign}
              onLoadCampaignItems={handleLoadCampaignItems}
              onApplyItemUpdates={handleApplyItemUpdates}
              onRecordKnownDomains={handleRecordKnownDomains}
            />
          )}

          {section === 'extension' && (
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
    </div>
  );
}
