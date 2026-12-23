import { Check, Copy, Download, FileSpreadsheet, Play, RefreshCw, Search, Send, Square, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { inferSiteType, normalizeDomain } from '../data/platformPresets';
import { downloadCsv } from '../utils/exportCsv';
import {
  exportGuestPostNowFromCampaign,
  isGuestPostNowPlatform,
} from '../utils/guestPostNowExport';
import {
  computeEffectivePrice,
  hasCustomAssignedRule,
  isLinkavistaPlatform,
  isSemjuicePlatform,
  resolvePlatformTaxPercent,
} from '../utils/pricingRules';
import type {
  CampaignQueueItem,
  CampaignRun,
  FxRatesMap,
  GlobalPricingRule,
  OfferingType,
  PlatformConfig,
  PlatformKnownSite,
  PublisherSite,
  QueueItemStatus,
  UserIntegrationSecrets,
} from '../types';

interface CampaignsViewProps {
  syncToken: string;
  sites: PublisherSite[];
  platforms: PlatformConfig[];
  knownSites: PlatformKnownSite[];
  campaigns: CampaignRun[];
  secrets: UserIntegrationSecrets;
  globalPricingRule?: GlobalPricingRule;
  fxRates?: FxRatesMap;
  onCreateCampaign: (params: {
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
  }) => Promise<{ campaign: CampaignRun; items: CampaignQueueItem[] }>;
  onLoadCampaignItems: (campaignId: string) => Promise<CampaignQueueItem[]>;
  onApplyItemUpdates: (
    campaignId: string,
    updates: Array<{ itemId: string; status: QueueItemStatus; message: string }>
  ) => Promise<void>;
  onDeleteCampaign?: (campaignId: string) => Promise<void>;
  onRecordKnownDomains: (
    platformId: string,
    domains: string[],
    source: 'api_sync' | 'extension_scan' | 'campaign_run'
  ) => Promise<number>;
}

export function CampaignsView({
  syncToken,
  sites,
  platforms,
  knownSites,
  campaigns,
  secrets,
  globalPricingRule,
  fxRates,
  onCreateCampaign,
  onLoadCampaignItems,
  onApplyItemUpdates,
  onDeleteCampaign,
  onRecordKnownDomains,
}: CampaignsViewProps) {
  const [selectedPlatformId, setSelectedPlatformId] = useState<string>(platforms[0]?.id || '');
  const [offeringType, setOfferingType] = useState<OfferingType>('both');
  const [campaignName, setCampaignName] = useState('');
  const [selectedSiteIds, setSelectedSiteIds] = useState<string[]>([]);
  const [siteSearch, setSiteSearch] = useState('');
  const [creating, setCreating] = useState(false);

  const [activeCampaignId, setActiveCampaignId] = useState<string>(campaigns[0]?.id || '');
  const [activeItems, setActiveItems] = useState<CampaignQueueItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [runningApi, setRunningApi] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingCamp, setDeletingCamp] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [copiedBundle, setCopiedBundle] = useState(false);
  const [itemStatusFilter, setItemStatusFilter] = useState<'all' | 'added' | 'skipped' | 'failed' | 'pending'>('all');
  const stopApiRef = useRef(false);

  const activePlatform = useMemo(
    () => platforms.find((p) => p.id === selectedPlatformId) || platforms[0],
    [platforms, selectedPlatformId]
  );

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.id === activeCampaignId) || campaigns[0],
    [campaigns, activeCampaignId]
  );

  function isGuestPostNow(plat?: PlatformConfig | null): boolean {
    if (!plat) return false;
    return isGuestPostNowPlatform(plat.slug || plat.name);
  }

  function exportGuestPostNowSheetForCampaign(
    camp: CampaignRun,
    items: CampaignQueueItem[],
    plat?: PlatformConfig | null
  ) {
    const nonSkipped = items.filter((it) => it.status !== 'already_listed');
    const targetItems = nonSkipped.length > 0 ? nonSkipped : items;
    const { exportedCount, fileCount } = exportGuestPostNowFromCampaign(
      targetItems,
      sites,
      camp.name
    );
    const usedGlobal = !hasCustomAssignedRule(plat);
    const taxInfo = resolvePlatformTaxPercent(plat, globalPricingRule);
    const customRule = plat?.customPricingRule;
    const baseLabel = usedGlobal
      ? 'General Pricing Rules'
      : customRule?.mode === 'tiered'
        ? 'Custom Value Slabs'
        : customRule?.flatMarkup
          ? `Custom +${customRule.marginPercent}% / +$${customRule.flatMarkup}`
          : `Custom +${customRule?.marginPercent ?? 0}%`;
    const marginLabel = taxInfo.taxPercent > 0 ? `${baseLabel} + ${taxInfo.taxPercent}% tax` : baseLabel;
    setStatusNotice(
      exportedCount > 0
        ? `Pushed ${exportedCount} site(s) to GuestPostNow Sheet (${fileCount} CSV file${fileCount > 1 ? 's' : ''}, ${marginLabel} applied in whole USD). Upload at GuestPostNow /add-new-website.`
        : 'No eligible sites with a valid domain and Guest Post price to export.'
    );
  }

  function isGrowwerDirectApi(plat?: PlatformConfig | null): boolean {
    if (!plat) return false;
    const isGrowwer = plat.slug === 'growwer' || plat.name.toLowerCase().includes('growwer');
    return isGrowwer && plat.mode === 'api' && Boolean(secrets.growwerApiKey?.trim());
  }

  function isLinkioDirectApi(plat?: PlatformConfig | null): boolean {
    if (!plat) return false;
    const isLinkio = plat.slug === 'linkio' || plat.name.toLowerCase().includes('linkio');
    const key = secrets.linkioApiKey?.trim() || '';
    if (!isLinkio || !key) return false;
    if (plat.mode === 'api') return true;
    return (
      secrets.linkioAccessMode === 'full_api' ||
      (secrets.linkioAccessMode !== 'mcp' && key.startsWith('acc_'))
    );
  }

  function isLinkavistaDirectApi(plat?: PlatformConfig | null): boolean {
    if (!plat) return false;
    return isLinkavistaPlatform(plat.slug || plat.name) && Boolean(secrets.linkavistaApiKey?.trim());
  }

  function isSemjuiceDirectApi(plat?: PlatformConfig | null): boolean {
    if (!plat) return false;
    return (
      isSemjuicePlatform(plat.slug || plat.name) &&
      plat.mode === 'api' &&
      Boolean(
        secrets.semjuicePublicKey?.trim() &&
          secrets.semjuiceSecretKey?.trim() &&
          secrets.semjuiceApiBaseUrl?.trim()
      )
    );
  }

  function findCustomApiForPlatform(plat?: PlatformConfig | null) {
    if (!plat) return undefined;
    return (secrets.customLookupApis || []).find(
      (c) =>
        c.enabled &&
        c.endpointUrl.trim() &&
        (c.platformId === plat.id || c.name.trim().toLowerCase() === plat.name.trim().toLowerCase())
    );
  }

  function isCustomDirectApi(plat?: PlatformConfig | null): boolean {
    if (!plat) return false;
    if (isGrowwerDirectApi(plat)) return false;
    if (isLinkavistaPlatform(plat.slug || plat.name)) return false;
    if (isSemjuicePlatform(plat.slug || plat.name)) return false;
    const isLinkio = plat.slug === 'linkio' || plat.name.toLowerCase().includes('linkio');
    if (isLinkio) return false;
    return Boolean(findCustomApiForPlatform(plat));
  }

  function isDirectApiPlatform(plat?: PlatformConfig | null): boolean {
    return (
      isGrowwerDirectApi(plat) ||
      isLinkioDirectApi(plat) ||
      isLinkavistaDirectApi(plat) ||
      isSemjuiceDirectApi(plat) ||
      isCustomDirectApi(plat)
    );
  }

  const knownSetForSelectedPlatform = useMemo(() => {
    if (!activePlatform) return new Set<string>();
    return new Set(
      knownSites
        .filter((k) => k.platformId === activePlatform.id)
        .map((k) => normalizeDomain(k.domain))
    );
  }, [knownSites, activePlatform]);

  useEffect(() => {
    if (!selectedPlatformId && platforms.length > 0) {
      setSelectedPlatformId(platforms[0].id);
    }
  }, [platforms, selectedPlatformId]);

  useEffect(() => {
    if (!activeCampaignId && campaigns.length > 0) {
      setActiveCampaignId(campaigns[0].id);
    }
  }, [campaigns, activeCampaignId]);

  useEffect(() => {
    if (!activeCampaign) {
      setActiveItems([]);
      return;
    }
    let cancelled = false;
    setLoadingItems(true);
    onLoadCampaignItems(activeCampaign.id)
      .then((items) => {
        if (!cancelled) setActiveItems(items);
      })
      .finally(() => {
        if (!cancelled) setLoadingItems(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeCampaign?.id]);

  // Poll Extension Bridge reports while an active campaign is running
  useEffect(() => {
    if (!syncToken || !activeCampaign || activeCampaign.status === 'completed') return;
    const timer = setInterval(() => {
      pullExtensionUpdates();
    }, 5000);
    return () => clearInterval(timer);
  }, [syncToken, activeCampaign?.id, activeCampaign?.status]);

  async function pullExtensionUpdates() {
    if (!syncToken) return;
    try {
      const resp = await fetch(
        `/api/extension/status?token=${encodeURIComponent(syncToken)}&ack=1`
      );
      if (!resp.ok) return;
      const data = await resp.json();

      if (Array.isArray(data.scans) && data.scans.length > 0) {
        for (const scan of data.scans) {
          if (scan.platformId && Array.isArray(scan.domains)) {
            await onRecordKnownDomains(scan.platformId, scan.domains, 'extension_scan');
          }
        }
      }

      if (Array.isArray(data.reports) && data.reports.length > 0 && activeCampaign) {
        const relevant = data.reports.filter(
          (r: { campaignId: string }) => r.campaignId === activeCampaign.id
        );
        if (relevant.length > 0) {
          await onApplyItemUpdates(
            activeCampaign.id,
            relevant.map((r: { itemId: string; status: QueueItemStatus; message: string }) => ({
              itemId: r.itemId,
              status: r.status,
              message: r.message,
            }))
          );
          const refreshed = await onLoadCampaignItems(activeCampaign.id);
          setActiveItems(refreshed);
        }
      }
    } catch {
      // Silent background sync retry
    }
  }

  function toggleSiteSelection(id: string) {
    setSelectedSiteIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function selectAllSites() {
    if (selectedSiteIds.length === sites.length) {
      setSelectedSiteIds([]);
    } else {
      setSelectedSiteIds(sites.map((s) => s.id));
    }
  }

  function selectNotListedSites() {
    const unlisted = sites
      .filter((s) => !knownSetForSelectedPlatform.has(normalizeDomain(s.domain)))
      .map((s) => s.id);
    setSelectedSiteIds(unlisted);
  }

  const filteredPickerSites = useMemo(() => {
    const q = siteSearch.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter(
      (s) =>
        s.domain.toLowerCase().includes(q) ||
        (s.niche || '').toLowerCase().includes(q)
    );
  }, [sites, siteSearch]);

  async function pushToExtensionBridge(camp: CampaignRun, items: CampaignQueueItem[]) {
    const plat = platforms.find((p) => p.id === camp.platformId);
    if (!plat) return;
    const platKnown = knownSites
      .filter((k) => k.platformId === plat.id)
      .map((k) => normalizeDomain(k.domain));

    const enrichedItems = items.map((it) => {
      const full = sites.find((s) => s.id === it.siteId || s.domain === it.domain);
      return {
        ...it,
        country: full?.country || 'Global',
        linkType: full?.linkType || 'Dofollow',
        siteType: inferSiteType(full || it),
        turnaroundDays: full?.turnaroundDays || 3,
        editorialNotes: full?.editorialNotes || '',
        da: full?.da || 0,
        dr: full?.dr || 0,
        traffic: full?.traffic || 0,
      };
    });

    const bridgePayload = {
      appUrl: window.location.origin,
      syncToken,
      campaign: camp,
      platform: plat,
      items: enrichedItems,
      knownDomains: platKnown,
      pushedAt: Date.now(),
    };

    try {
      localStorage.setItem('semitynjournal_bridge_queue', JSON.stringify(bridgePayload));
      window.postMessage(
        { source: 'SEMITYNJOURNAL_WEB', type: 'PUSH_QUEUE', payload: bridgePayload },
        '*'
      );
    } catch {
      // Ignore storage quota errors in restricted frames
    }

    let serverOk = false;
    try {
      const resp = await fetch('/api/extension/publish-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncToken,
          campaign: camp,
          platform: plat,
          items: enrichedItems,
          knownDomains: platKnown,
        }),
      });
      serverOk = resp.ok;
    } catch {
      serverOk = false;
    }

    setStatusNotice(
      serverOk
        ? `Queue pushed to Chrome Extension (${items.length} sites for ${plat.name}). Switch to your ${plat.name} tab and click the SemitynJournal extension icon.`
        : `Queue saved directly to your Chrome browser (${items.length} sites for ${plat.name}). Switch to your ${plat.name} tab and open the SemitynJournal extension.`
    );
  }

  async function handleCreateAndLaunch(e: React.FormEvent) {
    e.preventDefault();
    if (!activePlatform || selectedSiteIds.length === 0) return;

    setCreating(true);
    setStatusNotice('');
    try {
      const chosen = sites.filter((s) => selectedSiteIds.includes(s.id));
      const queueItems = chosen.map((s) => {
        const gp = computeEffectivePrice(s.guestPostPrice, activePlatform, globalPricingRule);
        const li = computeEffectivePrice(s.linkInsertionPrice, activePlatform, globalPricingRule);
        const already = knownSetForSelectedPlatform.has(normalizeDomain(s.domain));
        const shouldSkip = already && activePlatform.duplicatePolicy === 'skip_existing';
        return {
          siteId: s.id,
          domain: s.domain,
          url: s.url,
          niche: s.niche,
          language: s.language,
          guestPostPrice: gp,
          linkInsertionPrice: li,
          currency: s.currency,
          initialStatus: (shouldSkip ? 'already_listed' : 'pending') as QueueItemStatus,
          initialMessage: shouldSkip
            ? 'Already listed on platform (skipped by duplicate rule)'
            : already
              ? 'Already listed — queued for price update / re-add'
              : 'Queued for upload',
        };
      });

      const created = await onCreateCampaign({
        name:
          campaignName.trim() ||
          `${activePlatform.name} · ${new Date().toLocaleDateString()} (${chosen.length} sites)`,
        platform: activePlatform,
        offeringType,
        items: queueItems,
      });

      setActiveCampaignId(created.campaign.id);
      setActiveItems(created.items);
      setCampaignName('');
      setSelectedSiteIds([]);

      if (isGuestPostNow(activePlatform)) {
        exportGuestPostNowSheetForCampaign(created.campaign, created.items, activePlatform);
      } else if (isGrowwerDirectApi(activePlatform)) {
        await runGrowwerApiCampaign(created.campaign, created.items, activePlatform);
      } else if (isLinkioDirectApi(activePlatform)) {
        await runLinkioApiCampaign(created.campaign, created.items, activePlatform);
      } else if (isLinkavistaDirectApi(activePlatform)) {
        await runLinkavistaApiCampaign(created.campaign, created.items, activePlatform);
      } else if (isSemjuiceDirectApi(activePlatform)) {
        await runSemjuiceApiCampaign(created.campaign, created.items, activePlatform);
      } else if (isCustomDirectApi(activePlatform)) {
        await runCustomApiCampaign(created.campaign, created.items, activePlatform);
      } else {
        await pushToExtensionBridge(created.campaign, created.items);
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Campaign creation failed');
    } finally {
      setCreating(false);
    }
  }

  async function runGrowwerApiCampaign(
    camp: CampaignRun,
    items: CampaignQueueItem[],
    plat: PlatformConfig
  ) {
    if (!secrets.growwerApiKey) {
      setStatusNotice(
        'Campaign created, but Growwer API Key is missing. Save your key in Extension & Keys to push directly.'
      );
      return;
    }

    const pendingItems = items.filter((i) => i.status === 'pending' || i.status === 'failed');
    if (pendingItems.length === 0) {
      setStatusNotice('All sites in this campaign are already completed or skipped.');
      return;
    }

    setRunningApi(true);
    try {
      const resp = await fetch('/api/platforms/growwer/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: secrets.growwerApiKey,
          sites: pendingItems.map((i) => {
            const full = sites.find((s) => s.id === i.siteId || s.domain === i.domain);
            return {
              id: i.siteId,
              domain: i.domain,
              url: i.url,
              niche: full?.niche || i.niche,
              country: full?.country || 'Global',
              linkType: full?.linkType || 'Dofollow',
              guestPostPrice: i.guestPostPrice,
              linkInsertionPrice: i.linkInsertionPrice,
              language: full?.language || i.language,
            };
          }),
          duplicatePolicy: plat.duplicatePolicy,
          priceMarkupPercent: 0,
          priceFlatMarkup: 0,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Growwer upload failed');

      if (Array.isArray(data.existingDomains) && data.existingDomains.length > 0) {
        await onRecordKnownDomains(plat.id, data.existingDomains, 'api_sync');
      }

      const updates: Array<{ itemId: string; status: QueueItemStatus; message: string }> = [];
      for (const r of data.results || []) {
        const match = pendingItems.find((i) => i.siteId === r.siteId || i.domain === r.domain);
        if (match) {
          updates.push({
            itemId: match.id,
            status: r.status as QueueItemStatus,
            message: r.message,
          });
        }
      }
      if (updates.length > 0) {
        await onApplyItemUpdates(camp.id, updates);
        const refreshed = await onLoadCampaignItems(camp.id);
        setActiveItems(refreshed);
      }
      setStatusNotice(`Growwer API run finished (${updates.length} processed).`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Growwer API failed');
    } finally {
      setRunningApi(false);
    }
  }

  async function runLinkioApiCampaign(
    camp: CampaignRun,
    items: CampaignQueueItem[],
    plat: PlatformConfig
  ) {
    const apiKey = secrets.linkioApiKey?.trim() || '';
    if (!apiKey) {
      setStatusNotice(
        'Campaign created, but Linkio Full Access API Key (acc_...) is missing. Add it in Platforms & Rules → Linkio.'
      );
      return;
    }

    const pendingItems = items.filter((i) => i.status === 'pending' || i.status === 'failed');
    if (pendingItems.length === 0) {
      setStatusNotice('All sites in this campaign are already completed or skipped.');
      return;
    }

    setRunningApi(true);
    try {
      const resp = await fetch('/api/platforms/linkio/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey,
          offeringType: camp.offeringType,
          duplicatePolicy: plat.duplicatePolicy,
          sites: pendingItems.map((i) => {
            const full = sites.find((s) => s.id === i.siteId || s.domain === i.domain);
            return {
              id: i.siteId,
              domain: i.domain,
              url: i.url,
              niche: full?.niche || i.niche,
              country: full?.country || 'United States',
              linkType: full?.linkType || 'Dofollow',
              currency: full?.currency || i.currency || 'USD',
              guestPostPrice: i.guestPostPrice,
              linkInsertionPrice: i.linkInsertionPrice,
              language: full?.language || i.language,
              turnaroundDays: full?.turnaroundDays || 3,
              editorialNotes: full?.editorialNotes || '',
            };
          }),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Linkio API upload failed');

      if (Array.isArray(data.existingDomains) && data.existingDomains.length > 0) {
        await onRecordKnownDomains(plat.id, data.existingDomains, 'api_sync');
      }

      const updates: Array<{ itemId: string; status: QueueItemStatus; message: string }> = [];
      for (const r of data.results || []) {
        const match = pendingItems.find((i) => i.siteId === r.siteId || i.domain === r.domain);
        if (match) {
          updates.push({
            itemId: match.id,
            status: r.status as QueueItemStatus,
            message: r.message,
          });
        }
      }
      if (updates.length > 0) {
        await onApplyItemUpdates(camp.id, updates);
        const refreshed = await onLoadCampaignItems(camp.id);
        setActiveItems(refreshed);
      }

      if (data.portalFallbackNeeded && data.notice) {
        setStatusNotice(data.notice);
      } else {
        const added = Number(data.addedOrUpdatedCount) || 0;
        const skipped = updates.filter((u) => u.status === 'already_listed').length;
        const failed = updates.filter((u) => u.status === 'failed').length;
        setStatusNotice(
          `Linkio Direct API run finished: ${added} uploaded, ${skipped} already listed, ${failed} failed.`
        );
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Linkio API upload failed');
    } finally {
      setRunningApi(false);
    }
  }

  async function runLinkavistaApiCampaign(
    camp: CampaignRun,
    items: CampaignQueueItem[],
    plat: PlatformConfig
  ) {
    const apiKey = secrets.linkavistaApiKey?.trim() || '';
    if (!apiKey) {
      setStatusNotice(
        'Campaign created, but Linkavista Publisher API Key is missing. Paste it in API & Quotas or Platforms & Rules → Linkavista.'
      );
      return;
    }

    const pendingItems = items.filter(
      (i) =>
        i.status === 'pending' ||
        i.status === 'failed' ||
        /simulated draft created in sandbox|sandbox simulation/i.test(i.message || '')
    );
    if (pendingItems.length === 0) {
      setStatusNotice('All sites in this campaign are already completed or skipped.');
      return;
    }

    const CHUNK_SIZE = 5;
    let totalAdded = 0;
    let totalSkipped = 0;
    let totalFailed = 0;
    let processed = 0;
    const confirmedDomains = new Set<string>();

    setRunningApi(true);
    stopApiRef.current = false;
    let stoppedByUser = false;
    try {
      const eurRate = fxRates?.EUR && fxRates.EUR > 0 ? fxRates.EUR : 0.92;
      for (let offset = 0; offset < pendingItems.length; offset += CHUNK_SIZE) {
        if (stopApiRef.current) {
          stoppedByUser = true;
          break;
        }
        const chunk = pendingItems.slice(offset, offset + CHUNK_SIZE);
        setStatusNotice(
          `Pushing to Linkavista (${processed}/${pendingItems.length})... ${totalAdded} added, ${totalSkipped} skipped, ${totalFailed} failed.`
        );
        const resp = await fetch('/api/platforms/linkavista/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            apiKey,
            usdToEurRate: eurRate,
            refreshCache: offset === 0,
            sites: chunk.map((i) => {
              const full = sites.find((s) => s.id === i.siteId || s.domain === i.domain);
              return {
                id: i.siteId,
                domain: i.domain,
                url: i.url,
                niche: full?.niche || i.niche,
                country: full?.country || 'United States',
                linkType: full?.linkType || 'Dofollow',
                currency: full?.currency || i.currency || 'USD',
                guestPostPrice: i.guestPostPrice,
                linkInsertionPrice: i.linkInsertionPrice,
                language: full?.language || i.language,
                editorialNotes: full?.editorialNotes || '',
              };
            }),
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || data.message || `Linkavista API stopped at batch ${Math.floor(offset / CHUNK_SIZE) + 1}`);
        }

        if (Array.isArray(data.existingDomains)) {
          for (const d of data.existingDomains) confirmedDomains.add(d);
        }

        const updates: Array<{ itemId: string; status: QueueItemStatus; message: string }> = [];
        for (const r of data.results || []) {
          const match = chunk.find((i) => i.siteId === r.siteId || i.domain === r.domain);
          if (match) {
            updates.push({
              itemId: match.id,
              status: r.status as QueueItemStatus,
              message: r.message,
            });
            if (r.status === 'added') totalAdded += 1;
            else if (r.status === 'already_listed' || r.status === 'skipped') totalSkipped += 1;
            else if (r.status === 'failed') totalFailed += 1;
          }
        }
        processed += chunk.length;

        if (updates.length > 0) {
          await onApplyItemUpdates(camp.id, updates);
          const refreshed = await onLoadCampaignItems(camp.id);
          setActiveItems(refreshed);
        }
      }

      if (confirmedDomains.size > 0) {
        await onRecordKnownDomains(plat.id, Array.from(confirmedDomains), 'api_sync');
      }

      setStatusNotice(
        stoppedByUser
          ? `Linkavista push stopped (${processed}/${pendingItems.length}): ${totalAdded} saved, ${totalSkipped} skipped/already listed, ${totalFailed} failed. Check the failure summary below.`
          : `Linkavista LIVE finished (${processed}/${pendingItems.length}): ${totalAdded} saved, ${totalSkipped} skipped/already listed, ${totalFailed} failed. Refresh Linkavista → My sites to view & verify ownership.`
      );
    } catch (err) {
      if (confirmedDomains.size > 0) {
        await onRecordKnownDomains(plat.id, Array.from(confirmedDomains), 'api_sync').catch(() => {});
      }
      setStatusNotice(
        `${err instanceof Error ? err.message : 'Linkavista API upload failed'}${
          processed > 0 ? ` (Progress saved: ${totalAdded} added, ${totalSkipped} skipped, ${totalFailed} failed.)` : ''
        }`
      );
    } finally {
      stopApiRef.current = false;
      setRunningApi(false);
    }
  }

  async function runSemjuiceApiCampaign(
    camp: CampaignRun,
    items: CampaignQueueItem[],
    plat: PlatformConfig
  ) {
    const publicKey = secrets.semjuicePublicKey?.trim() || '';
    const secretKey = secrets.semjuiceSecretKey?.trim() || '';
    const baseUrl = secrets.semjuiceApiBaseUrl?.trim() || '';
    if (!publicKey || !secretKey || !baseUrl) {
      setStatusNotice(
        'SEMJuice Public Key, Secret Key, and private API Endpoint URL are required. Configure them in API & Quotas or Platforms & Rules → SEMJuice.'
      );
      return;
    }

    const pendingItems = items.filter((i) => i.status === 'pending' || i.status === 'failed');
    if (pendingItems.length === 0) {
      setStatusNotice('All sites in this campaign are already completed or skipped.');
      return;
    }

    setRunningApi(true);
    try {
      const eurRate = fxRates?.EUR && fxRates.EUR > 0 ? fxRates.EUR : 0.92;
      const resp = await fetch('/api/platforms/semjuice/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicKey,
          secretKey,
          baseUrl,
          usdToEurRate: eurRate,
          sites: pendingItems.map((i) => {
            const full = sites.find((s) => s.id === i.siteId || s.domain === i.domain);
            return {
              id: i.siteId,
              domain: i.domain,
              url: i.url,
              niche: full?.niche || i.niche,
              country: full?.country || 'United States',
              linkType: full?.linkType || 'Dofollow',
              currency: full?.currency || i.currency || 'USD',
              guestPostPrice: i.guestPostPrice,
              linkInsertionPrice: i.linkInsertionPrice,
              language: full?.language || i.language,
              editorialNotes: full?.editorialNotes || '',
            };
          }),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'SEMJuice API push failed');

      if (Array.isArray(data.existingDomains) && data.existingDomains.length > 0) {
        await onRecordKnownDomains(plat.id, data.existingDomains, 'api_sync');
      }

      const updates: Array<{ itemId: string; status: QueueItemStatus; message: string }> = [];
      for (const r of data.results || []) {
        const match = pendingItems.find((i) => i.siteId === r.siteId || i.domain === r.domain);
        if (match) {
          updates.push({
            itemId: match.id,
            status: r.status as QueueItemStatus,
            message: r.message,
          });
        }
      }
      if (updates.length > 0) {
        await onApplyItemUpdates(camp.id, updates);
        const refreshed = await onLoadCampaignItems(camp.id);
        setActiveItems(refreshed);
      }
      setStatusNotice(data.message || `SEMJuice API finished (${updates.length} processed).`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'SEMJuice API upload failed');
    } finally {
      setRunningApi(false);
    }
  }

  async function runCustomApiCampaign(
    camp: CampaignRun,
    items: CampaignQueueItem[],
    plat: PlatformConfig
  ) {
    const customCfg = findCustomApiForPlatform(plat);
    if (!customCfg) {
      setStatusNotice(`No active API endpoint found for ${plat.name}. Check Platforms & Rules.`);
      return;
    }

    const pendingItems = items.filter((i) => i.status === 'pending' || i.status === 'failed');
    if (pendingItems.length === 0) {
      setStatusNotice('All sites in this campaign are already completed or skipped.');
      return;
    }

    setRunningApi(true);
    try {
      const platKnown = knownSites
        .filter((k) => k.platformId === plat.id)
        .map((k) => normalizeDomain(k.domain));
      const resp = await fetch('/api/platforms/custom/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platformName: plat.name,
          endpointUrl: customCfg.endpointUrl,
          apiKey: customCfg.apiKey,
          protocol: customCfg.protocol,
          authScheme: customCfg.authScheme,
          offeringType: camp.offeringType,
          duplicatePolicy: plat.duplicatePolicy,
          knownDomains: platKnown,
          sites: pendingItems.map((i) => {
            const full = sites.find((s) => s.id === i.siteId || s.domain === i.domain);
            return {
              id: i.siteId,
              domain: i.domain,
              url: i.url,
              niche: full?.niche || i.niche,
              country: full?.country || 'United States',
              linkType: full?.linkType || 'Dofollow',
              currency: full?.currency || i.currency || 'USD',
              guestPostPrice: i.guestPostPrice,
              linkInsertionPrice: i.linkInsertionPrice,
              language: full?.language || i.language,
              turnaroundDays: full?.turnaroundDays || 3,
            };
          }),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || `${plat.name} API upload failed`);

      if (Array.isArray(data.existingDomains) && data.existingDomains.length > 0) {
        await onRecordKnownDomains(plat.id, data.existingDomains, 'api_sync');
      }

      const updates: Array<{ itemId: string; status: QueueItemStatus; message: string }> = [];
      for (const r of data.results || []) {
        const match = pendingItems.find((i) => i.siteId === r.siteId || i.domain === r.domain);
        if (match) {
          updates.push({
            itemId: match.id,
            status: r.status as QueueItemStatus,
            message: r.message,
          });
        }
      }
      if (updates.length > 0) {
        await onApplyItemUpdates(camp.id, updates);
        const refreshed = await onLoadCampaignItems(camp.id);
        setActiveItems(refreshed);
      }

      if (data.portalFallbackNeeded && data.notice) {
        setStatusNotice(data.notice);
      } else {
        const added = Number(data.addedOrUpdatedCount) || 0;
        const skipped = updates.filter((u) => u.status === 'already_listed').length;
        const failed = updates.filter((u) => u.status === 'failed').length;
        setStatusNotice(
          `${plat.name} Direct API run finished: ${added} uploaded, ${skipped} already listed, ${failed} failed.`
        );
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : `${plat.name} API upload failed`);
    } finally {
      setRunningApi(false);
    }
  }

  function copyOfflineBundle() {
    if (!activeCampaign) return;
    const plat = platforms.find((p) => p.id === activeCampaign.platformId);
    const platKnown = plat
      ? knownSites.filter((k) => k.platformId === plat.id).map((k) => normalizeDomain(k.domain))
      : [];
    const bundle = JSON.stringify(
      {
        campaign: activeCampaign,
        platform: plat,
        knownDomains: platKnown,
        items: activeItems,
      },
      null,
      2
    );
    navigator.clipboard.writeText(bundle);
    setCopiedBundle(true);
    setTimeout(() => setCopiedBundle(false), 2000);
  }

  function statusTextClass(st: QueueItemStatus): string {
    if (st === 'added' || st === 'updated') return 'text-emerald-700 font-semibold';
    if (st === 'already_listed' || st === 'skipped') return 'text-amber-700 font-semibold';
    if (st === 'failed') return 'text-red-700 font-semibold';
    return 'text-blue-700 font-medium';
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Column: Launch New Campaign */}
      <form
        onSubmit={handleCreateAndLaunch}
        className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-slate-900">Launch Platform Campaign</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select a marketplace, review pre-checked duplicates, and start 1-by-1 upload.
          </p>
        </div>

        <label className="block text-xs font-medium text-slate-700">
          Target Platform
          <select
            value={selectedPlatformId}
            onChange={(e) => setSelectedPlatformId(e.target.value)}
            className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
          >
            {platforms.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.duplicatePolicy === 'skip_existing' ? 'Skip Existing' : 'Update/Re-Add'})
              </option>
            ))}
          </select>
        </label>

        {activePlatform && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 space-y-1">
            <div>
              <strong>Browser:</strong>{' '}
              {isDirectApiPlatform(activePlatform)
                ? 'Direct API (No Browser Needed)'
                : activePlatform.browserProfile}{' '}
              · <strong>Pricing:</strong>{' '}
              {(() => {
                const { taxPercent } = resolvePlatformTaxPercent(activePlatform, globalPricingRule);
                const taxSuffix = taxPercent > 0 ? ` + ${taxPercent}% tax` : ' + 0% tax';
                if (hasCustomAssignedRule(activePlatform)) {
                  const cr = activePlatform.customPricingRule!;
                  return cr.mode === 'tiered'
                    ? `Custom Slabs${taxSuffix}`
                    : `Custom +${cr.marginPercent}%${cr.flatMarkup ? ` / +$${cr.flatMarkup}` : ''}${taxSuffix}`;
                }
                return globalPricingRule?.mode === 'margin'
                  ? `General +${globalPricingRule.marginPercent}%${taxSuffix}`
                  : `General Value Slabs${taxSuffix}`;
              })()}
            </div>
            <div>
              <strong>Duplicate Rule:</strong>{' '}
              {activePlatform.duplicatePolicy === 'skip_existing'
                ? 'Skip sites already on platform'
                : 'Update price / re-add existing sites'}
              {Array.isArray(activePlatform.automationSteps) &&
              activePlatform.automationSteps.length > 0
                ? ` · ${activePlatform.automationSteps.length} AI step(s)`
                : ''}
            </div>
            {activePlatform.slug === 'growwer' && (
              <div className="text-amber-700 font-medium">
                Note: Growwer API submits exact numeric prices as EUR.
              </div>
            )}
            {isLinkioDirectApi(activePlatform) && (
              <div className="text-emerald-700 font-medium">
                Linkio Full Access API connected — will check duplicates &amp; submit directly via API.
              </div>
            )}
            {isLinkavistaPlatform(activePlatform.slug || activePlatform.name) && (
              <div className={secrets.linkavistaApiKey?.trim() ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                {secrets.linkavistaApiKey?.trim()
                  ? 'Linkavista Publisher API v1 connected — converts prices to EUR cents, skips 409 duplicates.'
                  : 'Paste your Linkavista X-API-Key in API & Quotas to push directly via API.'}
              </div>
            )}
            {isSemjuicePlatform(activePlatform.slug || activePlatform.name) && (
              <div
                className={
                  isSemjuiceDirectApi(activePlatform)
                    ? 'text-emerald-700 font-medium'
                    : 'text-amber-700 font-medium'
                }
              >
                {isSemjuiceDirectApi(activePlatform)
                  ? 'SEMJuice custom endpoint configured — uses General Pricing Rules + Platform Tax %.'
                  : 'SEMJuice API keys are for automatic post publishing only — use Chrome Extension mode (or Record Steps on app.semjuice.com) to add websites.'}
              </div>
            )}
            {isGuestPostNow(activePlatform) && (
              <div className="text-emerald-700 font-medium">
                GuestPostNow Sheet Mode — prices automatically use{' '}
                {(() => {
                  const { taxPercent } = resolvePlatformTaxPercent(activePlatform, globalPricingRule);
                  const taxSuffix = taxPercent > 0 ? ` + ${taxPercent}% tax` : '';
                  if (hasCustomAssignedRule(activePlatform)) {
                    const cr = activePlatform.customPricingRule!;
                    return cr.mode === 'tiered'
                      ? `Custom Value Slabs${taxSuffix}`
                      : `Custom +${cr.marginPercent}%${cr.flatMarkup ? ` / +$${cr.flatMarkup}` : ''}${taxSuffix}`;
                  }
                  return `General Pricing Rules${taxSuffix}`;
                })()}{' '}
                (converted to whole USD).
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-slate-700">
            Campaign Name
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="Optional label"
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Offering Type
            <select
              value={offeringType}
              onChange={(e) => setOfferingType(e.target.value as OfferingType)}
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
            >
              <option value="both">Guest Post + Link Insertion</option>
              <option value="guest_post">Guest Post Only</option>
              <option value="link_insertion">Link Insertion Only</option>
            </select>
          </label>
        </div>

        {/* Site Picker */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-medium text-slate-700">
              Select Sites ({selectedSiteIds.length} / {sites.length})
            </span>
            <div className="flex items-center gap-3 text-xs font-medium">
              <button
                type="button"
                onClick={selectNotListedSites}
                className="text-emerald-700 hover:underline"
              >
                Select Not Listed
              </button>
              <button
                type="button"
                onClick={selectAllSites}
                className="text-blue-700 hover:underline"
              >
                {selectedSiteIds.length === sites.length ? 'Clear All' : 'Select All'}
              </button>
            </div>
          </div>
          {sites.length > 0 && (
            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={siteSearch}
                onChange={(e) => setSiteSearch(e.target.value)}
                placeholder="Filter sites by domain or niche..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </div>
          )}
          <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
            {sites.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 text-center">
                Add sites in Master Inventory first.
              </div>
            ) : filteredPickerSites.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 text-center">
                No sites match "{siteSearch}".
              </div>
            ) : (
              filteredPickerSites.map((s) => {
                const already = knownSetForSelectedPlatform.has(normalizeDomain(s.domain));
                const computedGp = activePlatform
                  ? computeEffectivePrice(s.guestPostPrice, activePlatform, globalPricingRule)
                  : s.guestPostPrice;
                return (
                  <label
                    key={s.id}
                    className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedSiteIds.includes(s.id)}
                        onChange={() => toggleSiteSelection(s.id)}
                      />
                      <div className="truncate">
                        <span className="font-mono font-medium text-slate-900">{s.domain}</span>
                        {already && (
                          <span className="ml-2 text-amber-700 font-medium">· Already Listed</span>
                        )}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-slate-600 shrink-0 ml-2">
                      {s.currency} {computedGp}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={creating || runningApi || selectedSiteIds.length === 0 || !activePlatform}
          className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white rounded-lg disabled:opacity-40 ${
            isGuestPostNow(activePlatform)
              ? 'bg-emerald-700 hover:bg-emerald-800'
              : 'bg-slate-900 hover:bg-slate-800'
          }`}
        >
          {isGuestPostNow(activePlatform) ? (
            <FileSpreadsheet className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          )}
          {creating || runningApi
            ? 'Launching...'
            : isGuestPostNow(activePlatform)
              ? `Push to GuestPostNow Sheet${selectedSiteIds.length > 0 ? ` (${selectedSiteIds.length})` : ''}`
              : isDirectApiPlatform(activePlatform)
                ? 'Run Direct API Upload'
                : 'Create & Push to Chrome Extension'}
        </button>
      </form>

      {/* Right Column: Live Campaign Queue & History */}
      <div className="xl:col-span-7 space-y-4">
        {statusNotice && (
          <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900">
            {statusNotice}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-3 flex-1 min-w-[220px]">
              <select
                value={activeCampaign?.id || ''}
                onChange={(e) => setActiveCampaignId(e.target.value)}
                aria-label="Select campaign run"
                className="w-full max-w-xs px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white font-medium"
              >
                {campaigns.length === 0 ? (
                  <option value="">No campaigns yet</option>
                ) : (
                  campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.status})
                    </option>
                  ))
                )}
              </select>
            </div>

            {activeCampaign && (
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const campPlatform = platforms.find((p) => p.id === activeCampaign.platformId);
                  if (isGrowwerDirectApi(campPlatform) && campPlatform) {
                    return (
                      <button
                        type="button"
                        disabled={runningApi || activeCampaign.status === 'completed'}
                        onClick={() =>
                          runGrowwerApiCampaign(activeCampaign, activeItems, campPlatform)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningApi ? 'Running API...' : 'Run Growwer API'}
                      </button>
                    );
                  }
                  if (isLinkioDirectApi(campPlatform) && campPlatform) {
                    return (
                      <button
                        type="button"
                        disabled={runningApi || activeCampaign.status === 'completed'}
                        onClick={() =>
                          runLinkioApiCampaign(activeCampaign, activeItems, campPlatform)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningApi ? 'Running API...' : 'Run Linkio API'}
                      </button>
                    );
                  }
                  if (isLinkavistaDirectApi(campPlatform) && campPlatform) {
                    return (
                      <>
                        <button
                          type="button"
                          disabled={runningApi || activeCampaign.status === 'completed'}
                          onClick={() =>
                            runLinkavistaApiCampaign(activeCampaign, activeItems, campPlatform)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {runningApi ? 'Pushing...' : 'Push via Linkavista API'}
                        </button>
                        {runningApi && (
                          <button
                            type="button"
                            onClick={() => {
                              stopApiRef.current = true;
                              setStatusNotice('Stopping after current batch...');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            Stop
                          </button>
                        )}
                      </>
                    );
                  }
                  if (isSemjuiceDirectApi(campPlatform) && campPlatform) {
                    return (
                      <button
                        type="button"
                        disabled={runningApi || activeCampaign.status === 'completed'}
                        onClick={() =>
                          runSemjuiceApiCampaign(activeCampaign, activeItems, campPlatform)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningApi ? 'Pushing...' : 'Push via SEMJuice API'}
                      </button>
                    );
                  }
                  if (isCustomDirectApi(campPlatform) && campPlatform) {
                    return (
                      <button
                        type="button"
                        disabled={runningApi || activeCampaign.status === 'completed'}
                        onClick={() =>
                          runCustomApiCampaign(activeCampaign, activeItems, campPlatform)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningApi ? 'Running API...' : `Run ${campPlatform.name} API`}
                      </button>
                    );
                  }
                  return null;
                })()}
                <button
                  type="button"
                  onClick={pullExtensionUpdates}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync Status
                </button>
                {isGuestPostNowPlatform(activeCampaign.platformName) ? (
                  <button
                    type="button"
                    disabled={activeItems.length === 0}
                    onClick={() => {
                      const campPlat = platforms.find((p) => p.id === activeCampaign.platformId);
                      exportGuestPostNowSheetForCampaign(activeCampaign, activeItems, campPlat);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Push to GuestPostNow Sheet
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => pushToExtensionBridge(activeCampaign, activeItems)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Push to Extension
                  </button>
                )}
                <button
                  type="button"
                  disabled={activeItems.length === 0}
                  onClick={() =>
                    downloadCsv(
                      `campaign-${activeCampaign.platformName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`,
                      ['Domain', 'URL', 'GP Price', 'LI Price', 'Currency', 'Status', 'Message'],
                      activeItems.map((it) => [
                        it.domain,
                        it.url,
                        it.guestPostPrice,
                        it.linkInsertionPrice,
                        it.currency,
                        it.status,
                        it.message,
                      ])
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={copyOfflineBundle}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100"
                >
                  {copiedBundle ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedBundle ? 'Copied JSON' : 'JSON'}
                </button>
                {onDeleteCampaign && (
                  confirmDeleteId === activeCampaign.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingCamp}
                        onClick={async () => {
                          setDeletingCamp(true);
                          try {
                            await onDeleteCampaign(activeCampaign.id);
                            setConfirmDeleteId(null);
                            setActiveCampaignId('');
                            setActiveItems([]);
                            setStatusNotice('Campaign deleted.');
                          } finally {
                            setDeletingCamp(false);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
                      >
                        {deletingCamp ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 text-xs text-slate-600 hover:underline"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeCampaign.id)}
                      aria-label="Delete campaign"
                      className="p-1.5 text-slate-400 hover:text-red-600 border border-slate-200 rounded-lg hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {activeCampaign ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 py-4 border-b border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">Total</div>
                  <div className="mt-0.5 text-base font-mono tabular-nums font-semibold text-slate-900">
                    {activeCampaign.totalCount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Added</div>
                  <div className="mt-0.5 text-base font-mono tabular-nums font-semibold text-emerald-700">
                    {activeCampaign.addedCount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Updated</div>
                  <div className="mt-0.5 text-base font-mono tabular-nums font-semibold text-blue-700">
                    {activeCampaign.updatedCount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Skipped / Existing</div>
                  <div className="mt-0.5 text-base font-mono tabular-nums font-semibold text-amber-700">
                    {activeCampaign.skippedCount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Failed</div>
                  <div className="mt-0.5 text-base font-mono tabular-nums font-semibold text-red-700">
                    {activeCampaign.failedCount}
                  </div>
                </div>
              </div>
              {activeCampaign.totalCount > 0 && (() => {
                const tot = activeCampaign.totalCount;
                const addPct = (activeCampaign.addedCount / tot) * 100;
                const updPct = (activeCampaign.updatedCount / tot) * 100;
                const skpPct = (activeCampaign.skippedCount / tot) * 100;
                const failPct = (activeCampaign.failedCount / tot) * 100;
                const donePct = Math.min(100, Math.round(addPct + updPct + skpPct + failPct));
                return (
                  <div className="py-2.5 border-b border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Execution Progress</span>
                      <span className="font-mono font-semibold text-slate-700">{donePct}% processed</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden flex">
                      <div style={{ width: `${addPct}%` }} className="bg-emerald-600 h-full" />
                      <div style={{ width: `${updPct}%` }} className="bg-blue-600 h-full" />
                      <div style={{ width: `${skpPct}%` }} className="bg-amber-500 h-full" />
                      <div style={{ width: `${failPct}%` }} className="bg-red-500 h-full" />
                    </div>
                  </div>
                );
              })()}

              {!loadingItems && (() => {
                const failedItems = activeItems.filter((i) => i.status === 'failed');
                if (failedItems.length === 0) return null;
                const reasonMap = new Map<string, number>();
                for (const fi of failedItems) {
                  const key = (fi.message || 'Unknown failure').trim().slice(0, 140);
                  reasonMap.set(key, (reasonMap.get(key) || 0) + 1);
                }
                const topReasons = Array.from(reasonMap.entries())
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 3);
                return (
                  <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 space-y-1">
                    <div className="font-semibold">
                      Top failure reasons ({failedItems.length} failed):
                    </div>
                    {topReasons.map(([msg, count]) => (
                      <div key={msg} className="text-red-800 break-words">
                        <span className="font-mono font-semibold mr-1.5">{count}×</span>
                        {msg}
                      </div>
                    ))}
                  </div>
                );
              })()}

              {loadingItems ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading queue items...</div>
              ) : (() => {
                const filteredItems = activeItems.filter((item) => {
                  if (itemStatusFilter === 'all') return true;
                  if (itemStatusFilter === 'skipped') {
                    return item.status === 'skipped' || item.status === 'already_listed';
                  }
                  return item.status === itemStatusFilter;
                });
                const filters: Array<{ id: typeof itemStatusFilter; label: string }> = [
                  { id: 'all', label: `All (${activeItems.length})` },
                  { id: 'added', label: `Added (${activeItems.filter((i) => i.status === 'added').length})` },
                  {
                    id: 'skipped',
                    label: `Skipped (${activeItems.filter((i) => i.status === 'skipped' || i.status === 'already_listed').length})`,
                  },
                  { id: 'failed', label: `Failed (${activeItems.filter((i) => i.status === 'failed').length})` },
                  { id: 'pending', label: `Pending (${activeItems.filter((i) => i.status === 'pending').length})` },
                ];
                return (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5 mt-3 mb-1">
                      {filters.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setItemStatusFilter(f.id)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md border ${
                            itemStatusFilter === f.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="overflow-x-auto mt-1">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3">Domain</th>
                            <th className="py-2 px-3 text-right">GP / LI Price</th>
                            <th className="py-2 px-3">Status</th>
                            <th className="py-2 pl-3">Execution Log</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredItems.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-6 text-center text-slate-400">
                                No items in this filter.
                              </td>
                            </tr>
                          ) : (
                            filteredItems.map((item) => (
                              <tr key={item.id}>
                                <td className="py-2 pr-3 font-mono font-medium text-slate-900">
                                  {item.domain}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                  {item.currency} {item.guestPostPrice} / {item.linkInsertionPrice}
                                </td>
                                <td className={`py-2 px-3 whitespace-nowrap ${statusTextClass(item.status)}`}>
                                  {item.status.replace('_', ' ')}
                                </td>
                                <td className="py-2 pl-3 text-slate-500 break-words">{item.message}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}
            </>
          ) : (
            <div className="py-12 text-center text-sm text-slate-500">
              Select sites on the left to launch your first automated platform campaign.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
