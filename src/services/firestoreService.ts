import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { BUILTIN_PLATFORM_PRESETS, normalizeDomain } from '../data/platformPresets';
import type {
  AuditLogEntry,
  CampaignQueueItem,
  CampaignRun,
  CustomFootprint,
  CustomLookupApiConfig,
  DiscoveredPlatformLead,
  DiscoveryLeadStatus,
  GeminiApiKeyConfig,
  MarketplaceOrderBatch,
  PitchList,
  PitchSiteSnapshot,
  PlatformConfig,
  PlatformKnownSite,
  PlatformOrderItemResult,
  PlatformSelectors,
  PublisherSite,
  QueueItemStatus,
  SiteProspect,
  SiteProspectLinkType,
  SiteProspectStatus,
  TeamMember,
  TeamRole,
  UserIntegrationSecrets,
  UserProfile,
  WorkspaceSettings,
} from '../types';
import { createDefaultGlobalPricingRule, sanitizePricingRule } from '../utils/pricingRules';
import { DEFAULT_FX_RATES } from '../utils/pricing';
import { trackFirestoreUsage } from './firestoreTracker';

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function generateSyncToken(): string {
  const raw =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}${Math.random().toString(36).slice(2)}`;
  return `sj_${raw.slice(0, 28)}`;
}

function sanitizeSelectors(sel?: Partial<PlatformSelectors>): PlatformSelectors {
  return {
    urlInput: clampStr(sel?.urlInput, 300),
    gpPriceInput: clampStr(sel?.gpPriceInput, 300),
    liPriceInput: clampStr(sel?.liPriceInput, 300),
    nicheInput: clampStr(sel?.nicheInput, 300),
    languageInput: clampStr(sel?.languageInput, 300),
    notesInput: clampStr(sel?.notesInput, 300),
    submitButton: clampStr(sel?.submitButton, 300),
    existingDomainRow: clampStr(sel?.existingDomainRow, 300),
  };
}

const ALLOWED_STEP_ACTIONS = new Set([
  'fill_url',
  'fill_gp_price',
  'fill_li_price',
  'select_niche',
  'select_site_type',
  'select_language',
  'select_country',
  'select_link_type',
  'fill_notes',
  'click_toggle_or_radio',
  'click_button',
  'wait',
]);

function sanitizeAutomationSteps(steps?: PlatformConfig['automationSteps']) {
  if (!Array.isArray(steps)) return [];
  return steps.slice(0, 50).map((s, idx) => ({
    id: clampStr(s?.id || `step_${idx + 1}`, 40) || `step_${idx + 1}`,
    action: ALLOWED_STEP_ACTIONS.has(String(s?.action)) ? s.action : 'click_button',
    labelOrSelector: clampStr(s?.labelOrSelector, 240),
    valueHint: clampStr(s?.valueHint, 120),
    waitMs: clampNum(s?.waitMs ?? 300, 0, 15000),
  }));
}

export async function ensureUserWorkspace(
  uid: string,
  displayName: string
): Promise<UserProfile> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    trackFirestoreUsage('read', 1, 'other');
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      if (!existing.syncToken || !existing.syncToken.startsWith('sj_')) {
        const token = generateSyncToken();
        await updateDoc(userRef, { syncToken: token, updatedAt: serverTimestamp() });
        trackFirestoreUsage('write', 1, 'other');
        return { ...existing, syncToken: token };
      }
      return existing;
    }

    const profile: UserProfile = {
      uid,
      displayName: clampStr(displayName || 'Publisher', 120) || 'Publisher',
      syncToken: generateSyncToken(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(userRef, profile);
    trackFirestoreUsage('write', 1, 'other');

    // Seed built-in platform presets once on first workspace creation
    const batch = writeBatch(db);
    for (const preset of BUILTIN_PLATFORM_PRESETS) {
      const pId = `plat_${preset.slug}`;
      const pRef = doc(db, 'users', uid, 'platforms', pId);
      batch.set(pRef, {
        ownerId: uid,
        slug: clampStr(preset.slug, 80),
        name: clampStr(preset.name, 100),
        mode: preset.mode,
        duplicatePolicy: preset.duplicatePolicy,
        priceMarkupPercent: preset.priceMarkupPercent,
        priceFlatMarkup: preset.priceFlatMarkup,
        addSiteUrl: clampStr(preset.addSiteUrl, 500),
        mySitesUrl: clampStr(preset.mySitesUrl, 500),
        browserProfile: clampStr(preset.browserProfile, 100),
        autoSaveEnabled: preset.autoSaveEnabled,
        delaySeconds: preset.delaySeconds,
        selectors: sanitizeSelectors(preset.selectors),
        knownExistingDomainsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    trackFirestoreUsage('write', BUILTIN_PLATFORM_PRESETS.length, 'platforms');

    return {
      uid,
      displayName: profile.displayName,
      syncToken: profile.syncToken,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function regenerateSyncToken(uid: string): Promise<string> {
  const newToken = generateSyncToken();
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      syncToken: newToken,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
    return newToken;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveLinkedSheetConfig(
  uid: string,
  linkedSheetUrl: string,
  linkedSheetName: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      linkedSheetUrl: clampStr(linkedSheetUrl, 1000),
      linkedSheetName: clampStr(linkedSheetName || 'Master Google Sheet', 120),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getPrivateSecrets(uid: string): Promise<UserIntegrationSecrets> {
  const path = `users/${uid}/private/secrets`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'secrets'));
    trackFirestoreUsage('read', 1, 'other');
    if (snap.exists()) {
      const data = snap.data() as UserIntegrationSecrets;
      return {
        ownerId: data.ownerId || uid,
        growwerApiKey: data.growwerApiKey || '',
        linkioApiKey: data.linkioApiKey || '',
        linkioAccessMode:
          data.linkioAccessMode === 'full_api' || data.linkioAccessMode === 'mcp'
            ? data.linkioAccessMode
            : undefined,
        collaboratorApiKey: data.collaboratorApiKey || '',
        linkwatcherApiKey: data.linkwatcherApiKey || '',
        linkavistaApiKey: data.linkavistaApiKey || '',
        semjuicePublicKey: data.semjuicePublicKey || '',
        semjuiceSecretKey: data.semjuiceSecretKey || '',
        semjuiceApiBaseUrl: data.semjuiceApiBaseUrl || '',
        customLookupApis: Array.isArray(data.customLookupApis) ? data.customLookupApis : [],
        geminiApiKeys: Array.isArray(data.geminiApiKeys) ? data.geminiApiKeys : [],
        telegramBotToken: data.telegramBotToken || '',
        alertWebhookUrl: data.alertWebhookUrl || '',
        updatedAt: data.updatedAt,
      };
    }
    return {
      ownerId: uid,
      growwerApiKey: '',
      linkioApiKey: '',
      linkioAccessMode: undefined,
      collaboratorApiKey: '',
      linkwatcherApiKey: '',
      linkavistaApiKey: '',
      semjuicePublicKey: '',
      semjuiceSecretKey: '',
      semjuiceApiBaseUrl: '',
      customLookupApis: [],
      geminiApiKeys: [],
      telegramBotToken: '',
      alertWebhookUrl: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function sanitizeCustomLookupApis(apis?: CustomLookupApiConfig[]): CustomLookupApiConfig[] {
  if (!Array.isArray(apis)) return [];
  return apis.slice(0, 40).map((a, idx) => {
    const cleanPlatformId = clampStr(a?.platformId || '', 128);
    const entry: CustomLookupApiConfig = {
      id: clampStr(a?.id || `mcp_${idx + 1}`, 48) || `mcp_${idx + 1}`,
      name: clampStr(a?.name || 'Custom Platform', 80) || 'Custom Platform',
      endpointUrl: clampStr(a?.endpointUrl, 500),
      orderEndpointUrl: clampStr(a?.orderEndpointUrl || '', 500),
      detailsEndpointUrl: clampStr(a?.detailsEndpointUrl || '', 500),
      websiteUrl: clampStr(a?.websiteUrl || '', 500),
      apiKey: clampStr(a?.apiKey, 256),
      protocol:
        a?.protocol === 'full_api'
          ? 'full_api'
          : a?.protocol === 'rest_get'
            ? 'rest_get'
            : 'mcp',
      authScheme: a?.authScheme === 'x_api_key' ? 'x_api_key' : 'bearer',
      enabled: a?.enabled !== false,
    };
    if (cleanPlatformId) entry.platformId = cleanPlatformId;
    return entry;
  });
}

function sanitizeGeminiApiKeys(keys?: GeminiApiKeyConfig[]): GeminiApiKeyConfig[] {
  if (!Array.isArray(keys)) return [];
  return keys
    .slice(0, 10)
    .map((k, idx) => ({
      id: clampStr(k?.id || `gem_${idx + 1}`, 48) || `gem_${idx + 1}`,
      label: clampStr(k?.label || `Gemini Key #${idx + 1}`, 60) || `Gemini Key #${idx + 1}`,
      apiKey: clampStr(k?.apiKey, 256),
      dailyLimit: clampNum(k?.dailyLimit ?? 1500, 1, 1000000),
      enabled: k?.enabled !== false,
    }))
    .filter((k) => k.apiKey.length >= 8);
}

export async function savePrivateSecrets(
  uid: string,
  secrets: {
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
  }
): Promise<void> {
  const path = `users/${uid}/private/secrets`;
  const ref = doc(db, 'users', uid, 'private', 'secrets');
  const resolvedLinkioMode: 'full_api' | 'mcp' =
    secrets.linkioAccessMode === 'full_api' ||
    (!secrets.linkioAccessMode && clampStr(secrets.linkioApiKey, 256).startsWith('acc_'))
      ? 'full_api'
      : 'mcp';
  try {
    await setDoc(ref, {
      ownerId: uid,
      growwerApiKey: clampStr(secrets.growwerApiKey, 256),
      linkioApiKey: clampStr(secrets.linkioApiKey, 256),
      linkioAccessMode: resolvedLinkioMode,
      collaboratorApiKey: clampStr(secrets.collaboratorApiKey, 256),
      linkwatcherApiKey: clampStr(secrets.linkwatcherApiKey ?? '', 256),
      linkavistaApiKey: clampStr(secrets.linkavistaApiKey ?? '', 256),
      semjuicePublicKey: clampStr(secrets.semjuicePublicKey ?? '', 256),
      semjuiceSecretKey: clampStr(secrets.semjuiceSecretKey ?? '', 256),
      semjuiceApiBaseUrl: clampStr(secrets.semjuiceApiBaseUrl ?? '', 500),
      customLookupApis: sanitizeCustomLookupApis(secrets.customLookupApis),
      geminiApiKeys: sanitizeGeminiApiKeys(secrets.geminiApiKeys),
      telegramBotToken: clampStr(secrets.telegramBotToken ?? '', 256),
      alertWebhookUrl: clampStr(secrets.alertWebhookUrl ?? '', 500),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchSites(uid: string): Promise<PublisherSite[]> {
  const path = `users/${uid}/sites`;
  try {
    const q = query(
      collection(db, 'users', uid, 'sites'),
      where('ownerId', '==', uid),
      limit(1000)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'sites');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PublisherSite, 'id'>) }))
      .sort((a, b) => a.domain.localeCompare(b.domain));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertSite(
  uid: string,
  site: Omit<PublisherSite, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeDocId('site');
  const path = `users/${uid}/sites/${id}`;
  const normDomain = clampStr(normalizeDomain(site.domain || site.url), 200);
  const fullUrl = clampStr(
    site.url && /^https?:\/\//i.test(site.url) ? site.url : `https://${normDomain}`,
    500
  );

  const payload = {
    ownerId: uid,
    domain: normDomain.length >= 3 ? normDomain : 'example.com',
    url: fullUrl.length >= 4 ? fullUrl : `https://${normDomain}`,
    niche: clampStr(site.niche || 'General', 120),
    language: clampStr(site.language || 'English', 40),
    country: clampStr(site.country || 'Global', 60),
    guestPostPrice: clampNum(site.guestPostPrice, 0, 1000000),
    linkInsertionPrice: clampNum(site.linkInsertionPrice, 0, 1000000),
    currency: clampStr(site.currency || 'USD', 10) || 'USD',
    da: clampNum(site.da, 0, 100),
    dr: clampNum(site.dr, 0, 100),
    traffic: clampNum(site.traffic, 0, 1000000000),
    turnaroundDays: clampNum(site.turnaroundDays, 1, 365),
    linkType: clampStr(site.linkType || 'Dofollow', 30),
    siteType: clampStr(site.siteType || 'Blog', 40),
    editorialNotes: clampStr(site.editorialNotes, 1000),
    samplePostUrl: clampStr(site.samplePostUrl, 500),
  };

  try {
    if (existingId) {
      await updateDoc(doc(db, 'users', uid, 'sites', id), {
        domain: payload.domain,
        url: payload.url,
        niche: payload.niche,
        language: payload.language,
        country: payload.country,
        guestPostPrice: payload.guestPostPrice,
        linkInsertionPrice: payload.linkInsertionPrice,
        currency: payload.currency,
        da: payload.da,
        dr: payload.dr,
        traffic: payload.traffic,
        turnaroundDays: payload.turnaroundDays,
        linkType: payload.linkType,
        siteType: payload.siteType,
        editorialNotes: payload.editorialNotes,
        samplePostUrl: payload.samplePostUrl,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'users', uid, 'sites', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    trackFirestoreUsage('write', 1, 'sites');
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function bulkImportSites(
  uid: string,
  drafts: Array<Partial<PublisherSite>>
): Promise<number> {
  const path = `users/${uid}/sites`;
  try {
    // Deduplicate incoming drafts by normalized domain so a single CSV import never writes duplicates
    const dedupMap = new Map<string, Partial<PublisherSite>>();
    for (const s of drafts) {
      const normDomain = clampStr(normalizeDomain(s.domain || s.url || ''), 200);
      if (normDomain.length < 3) continue;
      const prev = dedupMap.get(normDomain);
      dedupMap.set(
        normDomain,
        prev
          ? {
              ...prev,
              ...s,
              id: s.id || prev.id,
              domain: normDomain,
            }
          : { ...s, domain: normDomain }
      );
    }
    const cleanDrafts = Array.from(dedupMap.values());

    let added = 0;
    const chunkSize = 100;
    for (let i = 0; i < cleanDrafts.length; i += chunkSize) {
      const slice = cleanDrafts.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      let chunkCount = 0;
      for (const s of slice) {
        const normDomain = clampStr(normalizeDomain(s.domain || s.url || ''), 200);
        if (normDomain.length < 3) continue;
        const existingId = typeof s.id === 'string' && s.id.length > 0 ? s.id : '';
        const id = existingId || makeDocId('site');
        const fullUrl = clampStr(
          s.url && /^https?:\/\//i.test(s.url) ? s.url : `https://${normDomain}`,
          500
        );
        if (existingId) {
          batch.update(doc(db, 'users', uid, 'sites', id), {
            domain: normDomain,
            url: fullUrl,
            niche: clampStr(s.niche || 'General', 120),
            language: clampStr(s.language || 'English', 40),
            country: clampStr(s.country || 'Global', 60),
            guestPostPrice: clampNum(s.guestPostPrice, 0, 1000000),
            linkInsertionPrice: clampNum(s.linkInsertionPrice, 0, 1000000),
            currency: clampStr(s.currency || 'USD', 10) || 'USD',
            da: clampNum(s.da, 0, 100),
            dr: clampNum(s.dr, 0, 100),
            traffic: clampNum(s.traffic, 0, 1000000000),
            turnaroundDays: clampNum(s.turnaroundDays ?? 3, 1, 365),
            linkType: clampStr(s.linkType || 'Dofollow', 30),
            siteType: clampStr(s.siteType || 'Blog', 40),
            editorialNotes: clampStr(s.editorialNotes, 1000),
            samplePostUrl: clampStr(s.samplePostUrl, 500),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'users', uid, 'sites', id), {
            ownerId: uid,
            domain: normDomain,
            url: fullUrl,
            niche: clampStr(s.niche || 'General', 120),
            language: clampStr(s.language || 'English', 40),
            country: clampStr(s.country || 'Global', 60),
            guestPostPrice: clampNum(s.guestPostPrice, 0, 1000000),
            linkInsertionPrice: clampNum(s.linkInsertionPrice, 0, 1000000),
            currency: clampStr(s.currency || 'USD', 10) || 'USD',
            da: clampNum(s.da, 0, 100),
            dr: clampNum(s.dr, 0, 100),
            traffic: clampNum(s.traffic, 0, 1000000000),
            turnaroundDays: clampNum(s.turnaroundDays ?? 3, 1, 365),
            linkType: clampStr(s.linkType || 'Dofollow', 30),
            siteType: clampStr(s.siteType || 'Blog', 40),
            editorialNotes: clampStr(s.editorialNotes, 1000),
            samplePostUrl: clampStr(s.samplePostUrl, 500),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        added++;
        chunkCount++;
      }
      if (chunkCount > 0) {
        await batch.commit();
        trackFirestoreUsage('write', chunkCount, 'sites');
      }
    }
    return added;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSite(uid: string, siteId: string): Promise<void> {
  const path = `users/${uid}/sites/${siteId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'sites', siteId));
    trackFirestoreUsage('delete', 1, 'sites');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeSitesBatch(uid: string, siteIds: string[]): Promise<number> {
  const path = `users/${uid}/sites`;
  const cleanIds = Array.from(new Set(siteIds.filter((id) => typeof id === 'string' && id.length > 0)));
  if (cleanIds.length === 0) return 0;
  try {
    let deleted = 0;
    const chunkSize = 250;
    for (let i = 0; i < cleanIds.length; i += chunkSize) {
      const slice = cleanIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const sid of slice) {
        batch.delete(doc(db, 'users', uid, 'sites', sid));
      }
      await batch.commit();
      trackFirestoreUsage('delete', slice.length, 'sites');
      deleted += slice.length;
    }
    return deleted;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchPlatforms(uid: string): Promise<PlatformConfig[]> {
  const path = `users/${uid}/platforms`;
  try {
    const q = query(
      collection(db, 'users', uid, 'platforms'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'platforms');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformConfig, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePlatform(
  uid: string,
  platform: Omit<
    PlatformConfig,
    'id' | 'ownerId' | 'knownExistingDomainsCount' | 'createdAt' | 'updatedAt'
  >,
  existingId?: string
): Promise<string> {
  const cleanSlug =
    clampStr(platform.slug || platform.name, 80)
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || makeDocId('custom');
  const id = existingId || `plat_${cleanSlug}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `users/${uid}/platforms/${id}`;

  const cleanSetupNotes = clampStr(platform.setupNotes, 1000);
  const cleanSteps = sanitizeAutomationSteps(platform.automationSteps);

  try {
    const taxPayload =
      typeof platform.taxPercent === 'number' && Number.isFinite(platform.taxPercent)
        ? clampNum(platform.taxPercent, 0, 100)
        : undefined;
    const customRulePayload = platform.customPricingRule
      ? {
          enabled: Boolean(platform.customPricingRule.enabled),
          mode: platform.customPricingRule.mode === 'tiered' ? 'tiered' : 'margin',
          marginPercent: clampNum(platform.customPricingRule.marginPercent, -90, 1000),
          flatMarkup: clampNum(platform.customPricingRule.flatMarkup, -10000, 100000),
          aboveMaxMultiplier: clampNum(platform.customPricingRule.aboveMaxMultiplier ?? 1.7, 1, 10),
          brackets: Array.isArray(platform.customPricingRule.brackets)
            ? platform.customPricingRule.brackets.slice(0, 40).map((b, idx) => ({
                id: clampStr(b?.id || `b_${idx + 1}`, 48) || `b_${idx + 1}`,
                minCost: clampNum(b?.minCost, 0, 1000000),
                maxCost: clampNum(b?.maxCost, 0, 1000000),
                targetPrice: clampNum(b?.targetPrice, 1, 10000000),
              }))
            : [],
        }
      : undefined;

    if (existingId) {
      const updatePayload: Record<string, unknown> = {
        name: clampStr(platform.name, 100) || 'Custom Platform',
        mode: platform.mode,
        duplicatePolicy: platform.duplicatePolicy,
        pricingSource: customRulePayload?.enabled ? 'platform' : 'global',
        priceMarkupPercent: clampNum(platform.priceMarkupPercent, -90, 1000),
        priceFlatMarkup: clampNum(platform.priceFlatMarkup, -10000, 100000),
        addSiteUrl: clampStr(platform.addSiteUrl, 500),
        mySitesUrl: clampStr(platform.mySitesUrl, 500),
        browserProfile: clampStr(platform.browserProfile || 'Chrome Profile 1', 100),
        autoSaveEnabled: Boolean(platform.autoSaveEnabled),
        delaySeconds: clampNum(platform.delaySeconds, 1, 120),
        selectors: sanitizeSelectors(platform.selectors),
        setupNotes: cleanSetupNotes,
        automationSteps: cleanSteps,
        updatedAt: serverTimestamp(),
      };
      if (taxPayload !== undefined) updatePayload.taxPercent = taxPayload;
      else updatePayload.taxPercent = deleteField();
      if (customRulePayload !== undefined) updatePayload.customPricingRule = customRulePayload;
      await updateDoc(doc(db, 'users', uid, 'platforms', id), updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        ownerId: uid,
        slug: cleanSlug,
        name: clampStr(platform.name, 100) || 'Custom Platform',
        mode: platform.mode,
        duplicatePolicy: platform.duplicatePolicy,
        pricingSource: customRulePayload?.enabled ? 'platform' : 'global',
        priceMarkupPercent: clampNum(platform.priceMarkupPercent, -90, 1000),
        priceFlatMarkup: clampNum(platform.priceFlatMarkup, -10000, 100000),
        addSiteUrl: clampStr(platform.addSiteUrl, 500),
        mySitesUrl: clampStr(platform.mySitesUrl, 500),
        browserProfile: clampStr(platform.browserProfile || 'Chrome Profile 1', 100),
        autoSaveEnabled: Boolean(platform.autoSaveEnabled),
        delaySeconds: clampNum(platform.delaySeconds, 1, 120),
        selectors: sanitizeSelectors(platform.selectors),
        setupNotes: cleanSetupNotes,
        automationSteps: cleanSteps,
        knownExistingDomainsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (taxPayload !== undefined) createPayload.taxPercent = taxPayload;
      if (customRulePayload !== undefined) createPayload.customPricingRule = customRulePayload;
      await setDoc(doc(db, 'users', uid, 'platforms', id), createPayload);
    }
    trackFirestoreUsage('write', 1, 'platforms');
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updatePlatformPricingSource(
  uid: string,
  platformId: string,
  pricingSource: 'global' | 'platform'
): Promise<void> {
  const path = `users/${uid}/platforms/${platformId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'platforms', platformId), {
      pricingSource: pricingSource === 'global' ? 'global' : 'platform',
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'platforms');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePlatformPricingAssignment(
  uid: string,
  platformId: string,
  assignment: {
    taxPercent?: number;
    customPricingRule?: PlatformConfig['customPricingRule'];
  }
): Promise<void> {
  const path = `users/${uid}/platforms/${platformId}`;
  try {
    const cleanCustom = assignment.customPricingRule
      ? {
          enabled: Boolean(assignment.customPricingRule.enabled),
          mode: assignment.customPricingRule.mode === 'tiered' ? 'tiered' : 'margin',
          marginPercent: clampNum(assignment.customPricingRule.marginPercent, -90, 1000),
          flatMarkup: clampNum(assignment.customPricingRule.flatMarkup, -10000, 100000),
          aboveMaxMultiplier: clampNum(assignment.customPricingRule.aboveMaxMultiplier ?? 1.7, 1, 10),
          brackets: Array.isArray(assignment.customPricingRule.brackets)
            ? assignment.customPricingRule.brackets.slice(0, 40).map((b, idx) => ({
                id: clampStr(b?.id || `b_${idx + 1}`, 48) || `b_${idx + 1}`,
                minCost: clampNum(b?.minCost, 0, 1000000),
                maxCost: clampNum(b?.maxCost, 0, 1000000),
                targetPrice: clampNum(b?.targetPrice, 1, 10000000),
              }))
            : [],
        }
      : {
          enabled: false,
          mode: 'margin',
          marginPercent: 90,
          flatMarkup: 0,
          aboveMaxMultiplier: 1.7,
          brackets: [],
        };

    const payload: Record<string, unknown> = {
      pricingSource: cleanCustom.enabled ? 'platform' : 'global',
      customPricingRule: cleanCustom,
      updatedAt: serverTimestamp(),
    };
    if (typeof assignment.taxPercent === 'number' && Number.isFinite(assignment.taxPercent)) {
      payload.taxPercent = clampNum(assignment.taxPercent, 0, 100);
    } else {
      payload.taxPercent = deleteField();
    }
    await updateDoc(doc(db, 'users', uid, 'platforms', platformId), payload);
    trackFirestoreUsage('write', 1, 'platforms');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removePlatform(uid: string, platformId: string): Promise<void> {
  const path = `users/${uid}/platforms/${platformId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'platforms', platformId));
    trackFirestoreUsage('delete', 1, 'platforms');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchKnownPlatformSites(
  uid: string,
  platformId?: string
): Promise<PlatformKnownSite[]> {
  const path = `users/${uid}/platformSites`;
  try {
    const q = query(
      collection(db, 'users', uid, 'platformSites'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'platforms');
    const rows = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<PlatformKnownSite, 'id'>),
    }));
    return platformId ? rows.filter((r) => r.platformId === platformId) : rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordKnownPlatformDomains(
  uid: string,
  platformId: string,
  domains: string[],
  source: PlatformKnownSite['source'],
  priceByDomain?: Record<string, number>
): Promise<number> {
  const path = `users/${uid}/platformSites`;
  const cleanDomains = Array.from(
    new Set(domains.map((d) => normalizeDomain(d)).filter((d) => d.length >= 3))
  ).slice(0, 200);

  if (cleanDomains.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    for (const domain of cleanDomains) {
      const safeDomId = domain.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
      const docId = `${platformId}_${safeDomId}`.slice(0, 128);
      const rawPrice = priceByDomain?.[domain];
      const listedPrice = Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0 ? Number(rawPrice) : 0;
      batch.set(doc(db, 'users', uid, 'platformSites', docId), {
        ownerId: uid,
        platformId,
        domain: clampStr(domain, 200),
        listedPrice,
        source,
        lastCheckedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    trackFirestoreUsage('write', cleanDomains.length, 'platforms');

    const allForPlatform = await fetchKnownPlatformSites(uid, platformId);
    await updateDoc(doc(db, 'users', uid, 'platforms', platformId), {
      knownExistingDomainsCount: allForPlatform.length,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'platforms');
    return allForPlatform.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeKnownPlatformSite(
  uid: string,
  platformId: string,
  recordId: string
): Promise<number> {
  const path = `users/${uid}/platformSites/${recordId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'platformSites', recordId));
    trackFirestoreUsage('delete', 1, 'platforms');
    const remaining = await fetchKnownPlatformSites(uid, platformId);
    await updateDoc(doc(db, 'users', uid, 'platforms', platformId), {
      knownExistingDomainsCount: remaining.length,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'platforms');
    return remaining.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeKnownPlatformSitesBatch(
  uid: string,
  platformId: string,
  recordIds: string[]
): Promise<{ deletedCount: number; remainingCount: number }> {
  const path = `users/${uid}/platformSites`;
  const uniqueIds = Array.from(new Set(recordIds.filter((id) => typeof id === 'string' && id.trim())));
  if (uniqueIds.length === 0) {
    const existing = await fetchKnownPlatformSites(uid, platformId);
    return { deletedCount: 0, remainingCount: existing.length };
  }
  try {
    for (let offset = 0; offset < uniqueIds.length; offset += 250) {
      const slice = uniqueIds.slice(offset, offset + 250);
      const batch = writeBatch(db);
      for (const id of slice) {
        batch.delete(doc(db, 'users', uid, 'platformSites', id));
      }
      await batch.commit();
      trackFirestoreUsage('delete', slice.length, 'platforms');
    }
    const remaining = await fetchKnownPlatformSites(uid, platformId);
    await updateDoc(doc(db, 'users', uid, 'platforms', platformId), {
      knownExistingDomainsCount: remaining.length,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'platforms');
    return { deletedCount: uniqueIds.length, remainingCount: remaining.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deduplicateKnownPlatformSites(
  uid: string,
  platformId: string
): Promise<{ removedCount: number; remainingCount: number }> {
  const path = `users/${uid}/platformSites`;
  try {
    const rows = await fetchKnownPlatformSites(uid, platformId);
    const byNorm = new Map<string, PlatformKnownSite[]>();
    for (const r of rows) {
      const norm = normalizeDomain(r.domain);
      if (!norm) continue;
      const list = byNorm.get(norm) || [];
      list.push(r);
      byNorm.set(norm, list);
    }

    const toDeleteIds: string[] = [];
    for (const [norm, group] of byNorm.entries()) {
      if (group.length <= 1) continue;
      const safeDomId = norm.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
      const canonicalId = `${platformId}_${safeDomId}`.slice(0, 128);
      // Keep canonical doc or record with non-zero price / newest timestamp
      const sorted = [...group].sort((a, b) => {
        if (a.id === canonicalId && b.id !== canonicalId) return -1;
        if (b.id === canonicalId && a.id !== canonicalId) return 1;
        const priceDiff = (b.listedPrice || 0) - (a.listedPrice || 0);
        if (priceDiff !== 0) return priceDiff;
        const ta = (a.lastCheckedAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.lastCheckedAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      });
      for (let i = 1; i < sorted.length; i++) {
        toDeleteIds.push(sorted[i].id);
      }
    }

    if (toDeleteIds.length > 0) {
      for (let offset = 0; offset < toDeleteIds.length; offset += 250) {
        const slice = toDeleteIds.slice(offset, offset + 250);
        const batch = writeBatch(db);
        for (const id of slice) {
          batch.delete(doc(db, 'users', uid, 'platformSites', id));
        }
        await batch.commit();
        trackFirestoreUsage('delete', slice.length, 'platforms');
      }
    }

    const remainingCount = rows.length - toDeleteIds.length;
    await updateDoc(doc(db, 'users', uid, 'platforms', platformId), {
      knownExistingDomainsCount: Math.max(0, remainingCount),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'platforms');

    return { removedCount: toDeleteIds.length, remainingCount: Math.max(0, remainingCount) };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchCampaigns(uid: string): Promise<CampaignRun[]> {
  const path = `users/${uid}/campaigns`;
  try {
    const q = query(
      collection(db, 'users', uid, 'campaigns'),
      where('ownerId', '==', uid),
      limit(40)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'campaigns');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CampaignRun, 'id'>) }))
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchCampaignItems(
  uid: string,
  campaignId: string
): Promise<CampaignQueueItem[]> {
  const path = `users/${uid}/campaigns/${campaignId}/items`;
  try {
    const q = query(
      collection(db, 'users', uid, 'campaigns', campaignId, 'items'),
      where('ownerId', '==', uid),
      limit(1000)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'campaigns');
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CampaignQueueItem, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCampaignWithItems(
  uid: string,
  params: {
    name: string;
    platform: PlatformConfig;
    offeringType: CampaignRun['offeringType'];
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
  }
): Promise<{ campaign: CampaignRun; items: CampaignQueueItem[] }> {
  const campaignId = makeDocId('camp');
  const campPath = `users/${uid}/campaigns/${campaignId}`;

  const skippedCount = params.items.filter(
    (i) => i.initialStatus === 'already_listed' || i.initialStatus === 'skipped'
  ).length;

  const campaignDoc = {
    ownerId: uid,
    name: clampStr(params.name, 140) || `${params.platform.name} Upload`,
    platformId: params.platform.id,
    platformName: clampStr(params.platform.name, 100),
    duplicatePolicy: params.platform.duplicatePolicy,
    offeringType: params.offeringType,
    browserProfile: clampStr(params.platform.browserProfile || 'Chrome Profile 1', 100),
    status: 'active' as const,
    totalCount: params.items.length,
    addedCount: 0,
    updatedCount: 0,
    skippedCount,
    failedCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'campaigns', campaignId), campaignDoc);
    trackFirestoreUsage('write', 1, 'campaigns');

    const createdItems: CampaignQueueItem[] = [];
    const itemsToSave = params.items.slice(0, 1000);
    for (let offset = 0; offset < itemsToSave.length; offset += 250) {
      const slice = itemsToSave.slice(offset, offset + 250);
      const batch = writeBatch(db);
      for (const item of slice) {
        const itemId = makeDocId('item');
        const payload = {
          ownerId: uid,
          campaignId,
          siteId: item.siteId,
          domain: clampStr(item.domain, 200),
          url: clampStr(item.url, 500),
          niche: clampStr(item.niche, 120),
          language: clampStr(item.language, 40),
          guestPostPrice: clampNum(item.guestPostPrice, 0, 1000000),
          linkInsertionPrice: clampNum(item.linkInsertionPrice, 0, 1000000),
          currency: clampStr(item.currency || 'USD', 10),
          status: item.initialStatus,
          message: clampStr(item.initialMessage, 400),
          updatedAt: serverTimestamp(),
        };
        batch.set(doc(db, 'users', uid, 'campaigns', campaignId, 'items', itemId), payload);
        createdItems.push({ id: itemId, ...payload });
      }
      await batch.commit();
      trackFirestoreUsage('write', slice.length, 'campaigns');
    }

    return {
      campaign: { id: campaignId, ...campaignDoc },
      items: createdItems,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, campPath);
  }
}

export async function updateCampaignItemAndTotals(
  uid: string,
  campaignId: string,
  updates: Array<{ itemId: string; status: QueueItemStatus; message: string }>
): Promise<void> {
  const path = `users/${uid}/campaigns/${campaignId}`;
  try {
    const currentItems = await fetchCampaignItems(uid, campaignId);
    const campSnap = await getDoc(doc(db, 'users', uid, 'campaigns', campaignId));
    trackFirestoreUsage('read', 1, 'campaigns');
    if (!campSnap.exists()) return;
    const campData = campSnap.data() as CampaignRun;
    if (campData.status === 'completed') return;

    const terminalLock = new Set<QueueItemStatus>(['added', 'updated', 'skipped']);
    const statusById = new Map<string, QueueItemStatus>();

    for (const it of currentItems) {
      statusById.set(it.id, it.status);
    }

    const pendingWrites: Array<{ itemId: string; status: QueueItemStatus; message: string }> = [];
    for (const u of updates) {
      const prev = statusById.get(u.itemId);
      if (prev && !terminalLock.has(prev)) {
        pendingWrites.push(u);
        statusById.set(u.itemId, u.status);
      }
    }

    for (let offset = 0; offset < pendingWrites.length; offset += 250) {
      const slice = pendingWrites.slice(offset, offset + 250);
      const batch = writeBatch(db);
      for (const u of slice) {
        batch.update(doc(db, 'users', uid, 'campaigns', campaignId, 'items', u.itemId), {
          status: u.status,
          message: clampStr(u.message, 400),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      trackFirestoreUsage('write', slice.length, 'campaigns');
    }

    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let pendingCount = 0;

    for (const st of statusById.values()) {
      if (st === 'added') addedCount++;
      else if (st === 'updated') updatedCount++;
      else if (st === 'skipped' || st === 'already_listed') skippedCount++;
      else if (st === 'failed') failedCount++;
      else pendingCount++;
    }

    const nextCampaignStatus = pendingCount === 0 ? 'completed' : 'active';
    await updateDoc(doc(db, 'users', uid, 'campaigns', campaignId), {
      status: nextCampaignStatus,
      addedCount,
      updatedCount,
      skippedCount,
      failedCount,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'campaigns');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markCampaignStatus(
  uid: string,
  campaignId: string,
  status: CampaignRun['status']
): Promise<void> {
  const path = `users/${uid}/campaigns/${campaignId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'campaigns', campaignId), {
      status,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'campaigns');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeCampaign(uid: string, campaignId: string): Promise<void> {
  const path = `users/${uid}/campaigns/${campaignId}`;
  try {
    const items = await fetchCampaignItems(uid, campaignId);
    for (let offset = 0; offset < items.length; offset += 250) {
      const slice = items.slice(offset, offset + 250);
      const batch = writeBatch(db);
      for (const it of slice) {
        batch.delete(doc(db, 'users', uid, 'campaigns', campaignId, 'items', it.id));
      }
      await batch.commit();
      trackFirestoreUsage('delete', slice.length, 'campaigns');
    }
    await deleteDoc(doc(db, 'users', uid, 'campaigns', campaignId));
    trackFirestoreUsage('delete', 1, 'campaigns');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeKnownDomainRecords(uid: string, domain: string): Promise<number> {
  const norm = normalizeDomain(domain);
  if (!norm) return 0;
  const path = `users/${uid}/platformSites`;
  try {
    const all = await fetchKnownPlatformSites(uid);
    const matching = all.filter((r) => normalizeDomain(r.domain) === norm);
    if (matching.length === 0) return 0;
    const touchedPlatformIds = new Set<string>();
    for (let offset = 0; offset < matching.length; offset += 250) {
      const slice = matching.slice(offset, offset + 250);
      const batch = writeBatch(db);
      for (const m of slice) {
        batch.delete(doc(db, 'users', uid, 'platformSites', m.id));
        touchedPlatformIds.add(m.platformId);
      }
      await batch.commit();
      trackFirestoreUsage('delete', slice.length, 'platforms');
    }
    for (const pid of touchedPlatformIds) {
      const remaining = all.filter((r) => r.platformId === pid && normalizeDomain(r.domain) !== norm);
      try {
        await updateDoc(doc(db, 'users', uid, 'platforms', pid), {
          knownExistingDomainsCount: remaining.length,
          updatedAt: serverTimestamp(),
        });
        trackFirestoreUsage('write', 1, 'platforms');
      } catch {
        // Ignore if platform was already deleted
      }
    }
    return matching.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchOrderBatches(uid: string): Promise<MarketplaceOrderBatch[]> {
  const path = `users/${uid}/orders`;
  try {
    const q = query(
      collection(db, 'users', uid, 'orders'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<MarketplaceOrderBatch, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveOrderBatch(
  uid: string,
  params: {
    targetUrl: string;
    anchorText: string;
    completeCheckout: boolean;
    results: PlatformOrderItemResult[];
  }
): Promise<MarketplaceOrderBatch> {
  const orderId = makeDocId('ord');
  const path = `users/${uid}/orders/${orderId}`;
  try {
    const cleanResults = params.results.slice(0, 50).map((r) => ({
      cartItemId: clampStr(r.cartItemId, 64),
      domain: clampStr(r.domain, 200),
      platformId: clampStr(r.platformId, 80),
      platformName: clampStr(r.platformName, 100),
      orderType: r.orderType === 'link_insertion' ? 'link_insertion' : 'guest_post',
      price: clampNum(r.price, 0, 1000000),
      currency: clampStr(r.currency || 'USD', 10) || 'USD',
      status: r.status,
      externalOrderId: clampStr(r.externalOrderId || '', 120),
      message: clampStr(r.message, 400),
      checkoutUrl: clampStr(r.checkoutUrl || '', 500),
    }));
    const submittedCount = cleanResults.filter(
      (r) => r.status === 'submitted' || r.status === 'in_cart'
    ).length;
    const totalEstimatedSpend =
      Math.round(cleanResults.reduce((acc, r) => acc + r.price, 0) * 100) / 100;
    const currency = cleanResults[0]?.currency || 'USD';

    await setDoc(doc(db, 'users', uid, 'orders', orderId), {
      ownerId: uid,
      targetUrl: clampStr(params.targetUrl, 500),
      anchorText: clampStr(params.anchorText, 255),
      completeCheckout: Boolean(params.completeCheckout),
      totalItems: Math.max(1, cleanResults.length),
      submittedCount,
      totalEstimatedSpend,
      currency,
      results: cleanResults,
      createdAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');

    return {
      id: orderId,
      ownerId: uid,
      targetUrl: clampStr(params.targetUrl, 500),
      anchorText: clampStr(params.anchorText, 255),
      completeCheckout: Boolean(params.completeCheckout),
      totalItems: Math.max(1, cleanResults.length),
      submittedCount,
      totalEstimatedSpend,
      currency,
      results: cleanResults as PlatformOrderItemResult[],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function createDefaultWorkspaceSettings(uid: string): WorkspaceSettings {
  return {
    ownerId: uid,
    defaultCurrency: 'USD',
    minProfitPercent: 15,
    minFlatProfit: 10,
    platformCommissions: {
      growwer: 15,
      linkio: 10,
      adsy: 15,
      whitepress: 12,
      collaborator: 10,
      icopify: 15,
    },
    fxRates: { ...DEFAULT_FX_RATES },
    pricingRule: createDefaultGlobalPricingRule(),
    telegramChatId: '',
    alertsEnabled: false,
    alertOnOrder: true,
    alertOnUploadFail: true,
    alertOnSyncIssue: true,
    brandName: 'SemitynJournal Media',
    brandTagline: 'Curated High-Authority Guest Post & Link Insertion Inventory',
    contactEmail: '',
  };
}

export async function fetchWorkspaceSettings(uid: string): Promise<WorkspaceSettings> {
  const path = `users/${uid}/settings/workspace`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'workspace'));
    trackFirestoreUsage('read', 1, 'other');
    if (snap.exists()) {
      const d = snap.data() as Partial<WorkspaceSettings>;
      const def = createDefaultWorkspaceSettings(uid);
      return {
        ownerId: uid,
        defaultCurrency:
          d.defaultCurrency === 'EUR' || d.defaultCurrency === 'GBP' ? d.defaultCurrency : 'USD',
        minProfitPercent: clampNum(d.minProfitPercent ?? def.minProfitPercent, 0, 500),
        minFlatProfit: clampNum(d.minFlatProfit ?? def.minFlatProfit, 0, 100000),
        platformCommissions:
          d.platformCommissions && typeof d.platformCommissions === 'object'
            ? (d.platformCommissions as Record<string, number>)
            : def.platformCommissions,
        fxRates:
          d.fxRates && typeof d.fxRates === 'object'
            ? { ...DEFAULT_FX_RATES, ...(d.fxRates as WorkspaceSettings['fxRates']) }
            : def.fxRates,
        pricingRule: sanitizePricingRule(d.pricingRule),
        telegramChatId: clampStr(d.telegramChatId || '', 80),
        alertsEnabled: Boolean(d.alertsEnabled),
        alertOnOrder: d.alertOnOrder !== false,
        alertOnUploadFail: d.alertOnUploadFail !== false,
        alertOnSyncIssue: d.alertOnSyncIssue !== false,
        brandName: clampStr(d.brandName || def.brandName, 100),
        brandTagline: clampStr(d.brandTagline || def.brandTagline, 200),
        contactEmail: clampStr(d.contactEmail || '', 160),
        updatedAt: d.updatedAt,
      };
    }
    return createDefaultWorkspaceSettings(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveWorkspaceSettings(
  uid: string,
  settings: Omit<WorkspaceSettings, 'ownerId' | 'updatedAt'>
): Promise<void> {
  const path = `users/${uid}/settings/workspace`;
  const cleanCommissions: Record<string, number> = {};
  for (const [k, v] of Object.entries(settings.platformCommissions || {}).slice(0, 60)) {
    const safeKey = clampStr(k, 80).toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (safeKey) cleanCommissions[safeKey] = clampNum(v, 0, 80);
  }
  const cleanFx = {
    USD: 1,
    EUR: clampNum(settings.fxRates?.EUR ?? DEFAULT_FX_RATES.EUR, 0.05, 50),
    GBP: clampNum(settings.fxRates?.GBP ?? DEFAULT_FX_RATES.GBP, 0.05, 50),
    CAD: clampNum(settings.fxRates?.CAD ?? DEFAULT_FX_RATES.CAD, 0.05, 50),
    AUD: clampNum(settings.fxRates?.AUD ?? DEFAULT_FX_RATES.AUD, 0.05, 50),
    updatedAt: clampStr(settings.fxRates?.updatedAt || new Date().toISOString(), 40),
    source: clampStr(settings.fxRates?.source || 'manual', 30),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'settings', 'workspace'), {
      ownerId: uid,
      defaultCurrency:
        settings.defaultCurrency === 'EUR' || settings.defaultCurrency === 'GBP'
          ? settings.defaultCurrency
          : 'USD',
      minProfitPercent: clampNum(settings.minProfitPercent, 0, 500),
      minFlatProfit: clampNum(settings.minFlatProfit, 0, 100000),
      platformCommissions: cleanCommissions,
      fxRates: cleanFx,
      pricingRule: sanitizePricingRule(settings.pricingRule),
      telegramChatId: clampStr(settings.telegramChatId, 80),
      alertsEnabled: Boolean(settings.alertsEnabled),
      alertOnOrder: Boolean(settings.alertOnOrder),
      alertOnUploadFail: Boolean(settings.alertOnUploadFail),
      alertOnSyncIssue: Boolean(settings.alertOnSyncIssue),
      brandName: clampStr(settings.brandName || 'SemitynJournal Media', 100),
      brandTagline: clampStr(settings.brandTagline, 200),
      contactEmail: clampStr(settings.contactEmail, 160),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchTeamMembers(uid: string): Promise<TeamMember[]> {
  const path = `users/${uid}/teamMembers`;
  try {
    const q = query(
      collection(db, 'users', uid, 'teamMembers'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<TeamMember, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveTeamMember(
  uid: string,
  member: {
    email: string;
    displayName: string;
    role: TeamRole;
    status: TeamMember['status'];
    hideCostPrices: boolean;
    hideApiKeys: boolean;
  },
  existingId?: string
): Promise<TeamMember> {
  const id = existingId || makeDocId('mem');
  const path = `users/${uid}/teamMembers/${id}`;
  const cleanEmail = clampStr(member.email, 160).toLowerCase();
  const cleanName = clampStr(member.displayName || cleanEmail.split('@')[0], 100) || 'Member';
  const safeRole: TeamRole =
    member.role === 'admin' || member.role === 'manager' || member.role === 'va' || member.role === 'viewer'
      ? member.role
      : 'viewer';
  const safeStatus: TeamMember['status'] =
    member.status === 'active' || member.status === 'disabled' ? member.status : 'invited';

  try {
    if (existingId) {
      await updateDoc(doc(db, 'users', uid, 'teamMembers', id), {
        email: cleanEmail,
        displayName: cleanName,
        role: safeRole,
        status: safeStatus,
        hideCostPrices: Boolean(member.hideCostPrices),
        hideApiKeys: Boolean(member.hideApiKeys),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'users', uid, 'teamMembers', id), {
        ownerId: uid,
        email: cleanEmail,
        displayName: cleanName,
        role: safeRole,
        status: safeStatus,
        hideCostPrices: Boolean(member.hideCostPrices),
        hideApiKeys: Boolean(member.hideApiKeys),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    trackFirestoreUsage('write', 1, 'other');
    return {
      id,
      ownerId: uid,
      email: cleanEmail,
      displayName: cleanName,
      role: safeRole,
      status: safeStatus,
      hideCostPrices: Boolean(member.hideCostPrices),
      hideApiKeys: Boolean(member.hideApiKeys),
    };
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function removeTeamMember(uid: string, memberId: string): Promise<void> {
  const path = `users/${uid}/teamMembers/${memberId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'teamMembers', memberId));
    trackFirestoreUsage('delete', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAuditLogs(uid: string): Promise<AuditLogEntry[]> {
  const path = `users/${uid}/auditLogs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'auditLogs'),
      where('ownerId', '==', uid),
      limit(120)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }))
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appendAuditLog(
  uid: string,
  entry: {
    action: string;
    category: AuditLogEntry['category'];
    summary: string;
    actorEmail: string;
    actorRole: TeamRole;
  }
): Promise<AuditLogEntry | null> {
  const id = makeDocId('log');
  const path = `users/${uid}/auditLogs/${id}`;
  const cleanSummary = clampStr(entry.summary, 400);
  if (!cleanSummary) return null;
  try {
    await setDoc(doc(db, 'users', uid, 'auditLogs', id), {
      ownerId: uid,
      action: clampStr(entry.action || 'update', 80),
      category: entry.category,
      summary: cleanSummary,
      actorEmail: clampStr(entry.actorEmail, 160),
      actorRole: entry.actorRole,
      createdAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
    return {
      id,
      ownerId: uid,
      action: clampStr(entry.action || 'update', 80),
      category: entry.category,
      summary: cleanSummary,
      actorEmail: clampStr(entry.actorEmail, 160),
      actorRole: entry.actorRole,
      createdAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch {
    // Non-blocking audit logging
    return null;
  }
}

function makeShareId(): string {
  const raw =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 16)}`;
  return `pl_${raw.slice(0, 22)}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function fetchOwnerPitchLists(uid: string): Promise<PitchList[]> {
  const path = 'pitchLists';
  try {
    const q = query(collection(db, 'pitchLists'), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PitchList, 'id'>) }))
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicPitchList(shareId: string): Promise<PitchList | null> {
  const cleanId = clampStr(shareId, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleanId.length < 16) return null;
  const path = `pitchLists/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'pitchLists', cleanId));
    if (!snap.exists()) return null;
    const data = snap.data() as Omit<PitchList, 'id'>;
    if (!data.active) return null;
    return { id: snap.id, ...data };
  } catch {
    return null;
  }
}

export async function createPitchList(
  uid: string,
  params: {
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
  }
): Promise<PitchList> {
  const id = makeShareId();
  const path = `pitchLists/${id}`;
  const cleanSites: PitchSiteSnapshot[] = params.sites.slice(0, 250).map((s) => ({
    domain: clampStr(s.domain, 200),
    niche: clampStr(s.niche || 'General', 100),
    language: clampStr(s.language || 'English', 40),
    country: clampStr(s.country || 'Global', 60),
    dr: clampNum(s.dr, 0, 100),
    da: clampNum(s.da, 0, 100),
    traffic: clampNum(s.traffic, 0, 1000000000),
    turnaroundDays: clampNum(s.turnaroundDays || 3, 1, 365),
    linkType: clampStr(s.linkType || 'Dofollow', 30),
    siteType: clampStr(s.siteType || 'Blog', 40),
    guestPostPrice: clampNum(s.guestPostPrice, 0, 1000000),
    linkInsertionPrice: clampNum(s.linkInsertionPrice, 0, 1000000),
    currency: clampStr(s.currency || params.currency || 'USD', 10),
  }));

  const payload = {
    ownerId: uid,
    title: clampStr(params.title || 'Link Building Proposal', 140),
    clientName: clampStr(params.clientName, 100),
    brandName: clampStr(params.brandName || 'SemitynJournal Media', 100),
    brandTagline: clampStr(params.brandTagline, 200),
    contactEmail: clampStr(params.contactEmail, 160),
    currency: clampStr(params.currency || 'USD', 10),
    markupPercent: clampNum(params.markupPercent, -90, 1000),
    flatMarkup: clampNum(params.flatMarkup, -10000, 100000),
    note: clampStr(params.note, 600),
    active: true,
    sites: cleanSites,
  };

  try {
    await setDoc(doc(db, 'pitchLists', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
    return { id, ...payload, createdAt: { seconds: Math.floor(Date.now() / 1000) } };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function togglePitchListActive(
  uid: string,
  list: PitchList,
  active: boolean
): Promise<void> {
  const path = `pitchLists/${list.id}`;
  try {
    await updateDoc(doc(db, 'pitchLists', list.id), {
      ownerId: uid,
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePitchList(shareId: string): Promise<void> {
  const path = `pitchLists/${shareId}`;
  try {
    await deleteDoc(doc(db, 'pitchLists', shareId));
    trackFirestoreUsage('delete', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_LEAD_STATUSES = new Set<DiscoveryLeadStatus>([
  'new',
  'testing',
  'approved',
  'bulk_ready',
  'rejected',
]);

function makeDomainDocId(domain: string): string {
  const clean = normalizeDomain(domain).replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return `lead_${clean || makeDocId('x')}`.slice(0, 120);
}

function sanitizeLeadPayload(
  uid: string,
  lead: Omit<DiscoveredPlatformLead, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
) {
  const dom = normalizeDomain(lead.domain || lead.url);
  const safeUrl = /^https?:\/\//i.test(String(lead.url || '').trim())
    ? clampStr(lead.url, 600)
    : `https://${dom}`;
  const status: DiscoveryLeadStatus = VALID_LEAD_STATUSES.has(lead.status) ? lead.status : 'new';
  const source: 'ai_search' | 'inspector' | 'manual' =
    lead.source === 'inspector' || lead.source === 'manual' ? lead.source : 'ai_search';
  const roles = Array.isArray(lead.roles)
    ? lead.roles.map((r) => clampStr(r, 40)).filter(Boolean).slice(0, 10)
    : [];

  const payload: Record<string, unknown> = {
    ownerId: uid,
    name: clampStr(lead.name || dom || 'Platform', 120) || 'Platform',
    domain: clampStr(dom, 200),
    url: safeUrl,
    country: clampStr(lead.country || 'Global', 80),
    roles: roles.length > 0 ? roles : ['Publisher'],
    verification: clampStr(lead.verification || 'Unknown', 80),
    uploadType: clampStr(lead.uploadType || 'Unknown', 60),
    aiVisibility: clampStr(lead.aiVisibility || 'Medium', 40),
    howToAdd: clampStr(lead.howToAdd || '', 500),
    footprintMatched: clampStr(lead.footprintMatched || '', 200),
    caution: clampStr(lead.caution || '', 400),
    status,
    source,
    discoveredAt: clampStr(lead.discoveredAt || new Date().toISOString().slice(0, 10), 32),
  };

  if (lead.signupUrl && /^https?:\/\//i.test(lead.signupUrl.trim())) {
    payload.signupUrl = clampStr(lead.signupUrl, 600);
  }
  if (typeof lead.aiBotsAllowed === 'boolean') {
    payload.aiBotsAllowed = lead.aiBotsAllowed;
  }
  if (typeof lead.trustScore === 'number' && Number.isFinite(lead.trustScore)) {
    payload.trustScore = Math.round(clampNum(lead.trustScore, 0, 100));
  }
  if (typeof lead.opportunityScore === 'number' && Number.isFinite(lead.opportunityScore)) {
    payload.opportunityScore = Math.round(clampNum(lead.opportunityScore, 0, 100));
  }
  if (typeof lead.payoutMethods === 'string' && lead.payoutMethods.trim()) {
    payload.payoutMethods = clampStr(lead.payoutMethods, 200);
  }
  if (typeof lead.commissionNote === 'string' && lead.commissionNote.trim()) {
    payload.commissionNote = clampStr(lead.commissionNote, 160);
  }
  if (typeof lead.notes === 'string') {
    payload.notes = clampStr(lead.notes, 1000);
  }

  return payload;
}

export async function fetchDiscoveredPlatforms(uid: string): Promise<DiscoveredPlatformLead[]> {
  const path = `users/${uid}/discoveredPlatforms`;
  try {
    const q = query(
      collection(db, 'users', uid, 'discoveredPlatforms'),
      where('ownerId', '==', uid),
      limit(250)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<DiscoveredPlatformLead, 'id'>) }))
      .sort((a, b) => {
        const ta = (a.updatedAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.updatedAt as { seconds?: number } | undefined)?.seconds ?? 0;
        if (tb !== ta) return tb - ta;
        return String(b.discoveredAt || '').localeCompare(String(a.discoveredAt || ''));
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveDiscoveredPlatform(
  uid: string,
  lead: Omit<DiscoveredPlatformLead, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<DiscoveredPlatformLead> {
  const id = existingId && /^[a-zA-Z0-9_-]{1,128}$/.test(existingId) ? existingId : makeDomainDocId(lead.domain || lead.url);
  const path = `users/${uid}/discoveredPlatforms/${id}`;
  const ref = doc(db, 'users', uid, 'discoveredPlatforms', id);
  const payload = sanitizeLeadPayload(uid, lead);
  if (String(payload.domain || '').length < 3) {
    throw new Error('Valid domain is required.');
  }

  try {
    const snap = await getDoc(ref);
    trackFirestoreUsage('read', 1, 'other');
    if (snap.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    trackFirestoreUsage('write', 1, 'other');
    return {
      id,
      ...(payload as Omit<DiscoveredPlatformLead, 'id'>),
      updatedAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveDiscoveredPlatformsBatch(
  uid: string,
  leads: Array<Omit<DiscoveredPlatformLead, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<DiscoveredPlatformLead[]> {
  if (leads.length === 0) return [];
  const path = `users/${uid}/discoveredPlatforms`;
  const saved: DiscoveredPlatformLead[] = [];
  const capped = leads.slice(0, 40);
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'discoveredPlatforms'),
        where('ownerId', '==', uid),
        limit(250)
      )
    );
    trackFirestoreUsage('read', Math.max(1, existingSnap.size), 'other');
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const batch = writeBatch(db);
    let writeCount = 0;

    for (const lead of capped) {
      const payload = sanitizeLeadPayload(uid, lead);
      if (String(payload.domain || '').length < 3) continue;
      const id = makeDomainDocId(String(payload.domain));
      if (existingIds.has(id)) continue;
      existingIds.add(id);
      const ref = doc(db, 'users', uid, 'discoveredPlatforms', id);
      batch.set(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      saved.push({
        id,
        ...(payload as Omit<DiscoveredPlatformLead, 'id'>),
        updatedAt: { seconds: Math.floor(Date.now() / 1000) },
      });
      writeCount += 1;
    }

    if (writeCount > 0) {
      await batch.commit();
      trackFirestoreUsage('write', writeCount, 'other');
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateDiscoveredPlatformLead(
  uid: string,
  lead: DiscoveredPlatformLead,
  patch: Partial<Pick<DiscoveredPlatformLead, 'status' | 'notes' | 'payoutMethods' | 'commissionNote'>>
): Promise<DiscoveredPlatformLead> {
  const path = `users/${uid}/discoveredPlatforms/${lead.id}`;
  const ref = doc(db, 'users', uid, 'discoveredPlatforms', lead.id);
  const nextStatus: DiscoveryLeadStatus =
    patch.status && VALID_LEAD_STATUSES.has(patch.status) ? patch.status : lead.status;
  const updateFields: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };
  if (typeof patch.notes === 'string') {
    updateFields.notes = clampStr(patch.notes, 1000);
  }
  if (typeof patch.payoutMethods === 'string') {
    updateFields.payoutMethods = clampStr(patch.payoutMethods, 200);
  }
  if (typeof patch.commissionNote === 'string') {
    updateFields.commissionNote = clampStr(patch.commissionNote, 160);
  }

  try {
    await updateDoc(ref, updateFields);
    trackFirestoreUsage('write', 1, 'other');
    return {
      ...lead,
      status: nextStatus,
      notes: typeof patch.notes === 'string' ? clampStr(patch.notes, 1000) : lead.notes,
      payoutMethods:
        typeof patch.payoutMethods === 'string'
          ? clampStr(patch.payoutMethods, 200)
          : lead.payoutMethods,
      commissionNote:
        typeof patch.commissionNote === 'string'
          ? clampStr(patch.commissionNote, 160)
          : lead.commissionNote,
      updatedAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeDiscoveredPlatform(uid: string, leadId: string): Promise<void> {
  const path = `users/${uid}/discoveredPlatforms/${leadId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'discoveredPlatforms', leadId));
    trackFirestoreUsage('delete', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchCustomFootprints(uid: string): Promise<CustomFootprint[]> {
  const path = `users/${uid}/customFootprints`;
  try {
    const q = query(
      collection(db, 'users', uid, 'customFootprints'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CustomFootprint, 'id'>) }))
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCustomFootprint(
  uid: string,
  draft: { label: string; query: string; country: string }
): Promise<CustomFootprint> {
  const id = makeDocId('fp');
  const path = `users/${uid}/customFootprints/${id}`;
  const payload = {
    ownerId: uid,
    label: clampStr(draft.label || 'Custom Footprint', 120) || 'Custom Footprint',
    query: clampStr(draft.query, 500),
    country: clampStr(draft.country || 'Global', 80),
  };
  if (!payload.query) {
    throw new Error('Footprint query cannot be empty.');
  }
  try {
    await setDoc(doc(db, 'users', uid, 'customFootprints', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreUsage('write', 1, 'other');
    return { id, ...payload, createdAt: { seconds: Math.floor(Date.now() / 1000) } };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeCustomFootprint(uid: string, fpId: string): Promise<void> {
  const path = `users/${uid}/customFootprints/${fpId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customFootprints', fpId));
    trackFirestoreUsage('delete', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_PROSPECT_STATUSES = new Set<SiteProspectStatus>([
  'new',
  'shortlisted',
  'contacted',
  'saved',
  'rejected',
]);

const VALID_PROSPECT_LINK_TYPES = new Set<SiteProspectLinkType>([
  'guest_post',
  'link_insertion',
  'both',
]);

const VALID_PROSPECT_LIVE_STATUSES = new Set<SiteProspect['liveStatus']>([
  'verified',
  'blocked',
  'unreachable',
  'unverified',
]);

function sanitizeSiteProspectPayload(
  uid: string,
  item: Omit<SiteProspect, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Record<string, unknown> {
  const dom = normalizeDomain(item.domain || item.url || '');
  const rawUrl = String(item.url || '').trim();
  const safeUrl = /^https?:\/\//i.test(rawUrl)
    ? clampStr(rawUrl, 600)
    : clampStr(`https://${dom}`, 600);
  const linkType: SiteProspectLinkType = VALID_PROSPECT_LINK_TYPES.has(item.linkType)
    ? item.linkType
    : 'both';
  const status: SiteProspectStatus = VALID_PROSPECT_STATUSES.has(item.status)
    ? item.status
    : 'new';
  const liveStatus: SiteProspect['liveStatus'] = VALID_PROSPECT_LIVE_STATUSES.has(item.liveStatus)
    ? item.liveStatus
    : 'unverified';
  const source: SiteProspect['source'] =
    item.source === 'manual_check' ? 'manual_check' : 'ai_search';
  const signals = Array.isArray(item.saasSignals)
    ? item.saasSignals
        .map((s) => clampStr(s, 40))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const payload: Record<string, unknown> = {
    ownerId: uid,
    domain: clampStr(dom, 200),
    name: clampStr(item.name || dom || 'SaaS Site', 120) || 'SaaS Site',
    url: safeUrl,
    keyword: clampStr(item.keyword || '', 120),
    country: clampStr(item.country || 'Global', 80),
    niche: clampStr(item.niche || 'SaaS', 120),
    linkType,
    isSaasVerified: Boolean(item.isSaasVerified),
    saasScore: Math.round(clampNum(item.saasScore ?? 0, 0, 100)),
    saasSignals: signals,
    keywordMatched: Boolean(item.keywordMatched),
    liveStatus,
    status,
    source,
    discoveredAt: clampStr(item.discoveredAt || new Date().toISOString().slice(0, 10), 32),
  };

  if (item.targetPageUrl && /^https?:\/\//i.test(item.targetPageUrl.trim())) {
    payload.targetPageUrl = clampStr(item.targetPageUrl, 600);
  }
  if (item.writeForUsUrl && /^https?:\/\//i.test(item.writeForUsUrl.trim())) {
    payload.writeForUsUrl = clampStr(item.writeForUsUrl, 600);
  }
  if (item.contactUrl && /^https?:\/\//i.test(item.contactUrl.trim())) {
    payload.contactUrl = clampStr(item.contactUrl, 600);
  }
  if (typeof item.dr === 'number' && Number.isFinite(item.dr) && item.dr >= 0) {
    payload.dr = Math.round(clampNum(item.dr, 0, 100));
  }
  if (
    typeof item.estimatedTraffic === 'number' &&
    Number.isFinite(item.estimatedTraffic) &&
    item.estimatedTraffic >= 0
  ) {
    payload.estimatedTraffic = Math.round(clampNum(item.estimatedTraffic, 0, 1000000000));
  }
  if (typeof item.notes === 'string') {
    payload.notes = clampStr(item.notes, 1000);
  }

  return payload;
}

export async function fetchSiteProspects(uid: string): Promise<SiteProspect[]> {
  const path = `users/${uid}/siteProspects`;
  try {
    const q = query(
      collection(db, 'users', uid, 'siteProspects'),
      where('ownerId', '==', uid),
      limit(400)
    );
    const snap = await getDocs(q);
    trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SiteProspect, 'id'>) }))
      .sort((a, b) => {
        const ta = (a.updatedAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.updatedAt as { seconds?: number } | undefined)?.seconds ?? 0;
        if (tb !== ta) return tb - ta;
        return (b.saasScore || 0) - (a.saasScore || 0);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSiteProspectsBatch(
  uid: string,
  items: Array<Omit<SiteProspect, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
  existingDomains?: Set<string>
): Promise<SiteProspect[]> {
  if (items.length === 0) return [];
  const path = `users/${uid}/siteProspects`;
  const saved: SiteProspect[] = [];
  const known = new Set<string>(existingDomains ? Array.from(existingDomains) : []);
  try {
    if (!existingDomains) {
      const snap = await getDocs(
        query(
          collection(db, 'users', uid, 'siteProspects'),
          where('ownerId', '==', uid),
          limit(400)
        )
      );
      trackFirestoreUsage('read', Math.max(1, snap.size), 'other');
      for (const d of snap.docs) {
        known.add(d.id);
      }
    }
    const batch = writeBatch(db);
    let writeCount = 0;

    for (const raw of items.slice(0, 40)) {
      const payload = sanitizeSiteProspectPayload(uid, raw);
      const dom = String(payload.domain || '');
      if (dom.length < 3) continue;
      const id = makeDomainDocId(dom);
      if (known.has(id) || known.has(dom)) continue;
      known.add(id);
      known.add(dom);
      const ref = doc(db, 'users', uid, 'siteProspects', id);
      batch.set(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      saved.push({
        id,
        ...(payload as Omit<SiteProspect, 'id'>),
        updatedAt: { seconds: Math.floor(Date.now() / 1000) },
      });
      writeCount += 1;
    }

    if (writeCount > 0) {
      await batch.commit();
      trackFirestoreUsage('write', writeCount, 'other');
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSingleSiteProspect(
  uid: string,
  item: Omit<SiteProspect, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<SiteProspect> {
  const payload = sanitizeSiteProspectPayload(uid, item);
  const dom = String(payload.domain || '');
  if (dom.length < 3) throw new Error('Valid domain is required.');
  const id = makeDomainDocId(dom);
  const path = `users/${uid}/siteProspects/${id}`;
  const ref = doc(db, 'users', uid, 'siteProspects', id);
  try {
    const snap = await getDoc(ref);
    trackFirestoreUsage('read', 1, 'other');
    if (snap.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    trackFirestoreUsage('write', 1, 'other');
    return {
      id,
      ...(payload as Omit<SiteProspect, 'id'>),
      updatedAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateSiteProspect(
  uid: string,
  item: SiteProspect,
  patch: Partial<Pick<SiteProspect, 'status' | 'notes' | 'dr' | 'estimatedTraffic' | 'linkType'>>
): Promise<SiteProspect> {
  const path = `users/${uid}/siteProspects/${item.id}`;
  const ref = doc(db, 'users', uid, 'siteProspects', item.id);
  const nextStatus: SiteProspectStatus =
    patch.status && VALID_PROSPECT_STATUSES.has(patch.status) ? patch.status : item.status;
  const updateFields: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };
  if (patch.linkType && VALID_PROSPECT_LINK_TYPES.has(patch.linkType)) {
    updateFields.linkType = patch.linkType;
  }
  if (typeof patch.notes === 'string') {
    updateFields.notes = clampStr(patch.notes, 1000);
  }
  if (typeof patch.dr === 'number' && Number.isFinite(patch.dr) && patch.dr >= 0) {
    updateFields.dr = Math.round(clampNum(patch.dr, 0, 100));
  }
  if (
    typeof patch.estimatedTraffic === 'number' &&
    Number.isFinite(patch.estimatedTraffic) &&
    patch.estimatedTraffic >= 0
  ) {
    updateFields.estimatedTraffic = Math.round(clampNum(patch.estimatedTraffic, 0, 1000000000));
  }

  try {
    await updateDoc(ref, updateFields);
    trackFirestoreUsage('write', 1, 'other');
    return {
      ...item,
      status: nextStatus,
      linkType: (updateFields.linkType as SiteProspectLinkType) || item.linkType,
      notes: typeof patch.notes === 'string' ? clampStr(patch.notes, 1000) : item.notes,
      dr: typeof updateFields.dr === 'number' ? updateFields.dr : item.dr,
      estimatedTraffic:
        typeof updateFields.estimatedTraffic === 'number'
          ? updateFields.estimatedTraffic
          : item.estimatedTraffic,
      updatedAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeSiteProspect(uid: string, prospectId: string): Promise<void> {
  const path = `users/${uid}/siteProspects/${prospectId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'siteProspects', prospectId));
    trackFirestoreUsage('delete', 1, 'other');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeSiteProspectsBatch(
  uid: string,
  prospectIds: string[]
): Promise<number> {
  const uniqueIds = Array.from(new Set(prospectIds.filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))));
  if (uniqueIds.length === 0) return 0;
  const path = `users/${uid}/siteProspects`;
  let deleted = 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += 250) {
      const slice = uniqueIds.slice(i, i + 250);
      const batch = writeBatch(db);
      for (const id of slice) {
        batch.delete(doc(db, 'users', uid, 'siteProspects', id));
      }
      await batch.commit();
      deleted += slice.length;
      trackFirestoreUsage('delete', slice.length, 'other');
    }
    return deleted;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
