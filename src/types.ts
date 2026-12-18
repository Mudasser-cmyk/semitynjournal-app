export type PlatformMode = 'api' | 'mcp_readonly_ext' | 'csv_extension' | 'extension';
export type DuplicatePolicy = 'skip_existing' | 'update_or_readd';
export type OfferingType = 'both' | 'guest_post' | 'link_insertion';
export type CampaignStatus = 'active' | 'paused' | 'completed';
export type QueueItemStatus =
  | 'pending'
  | 'already_listed'
  | 'added'
  | 'updated'
  | 'skipped'
  | 'failed';

export interface AutomationStep {
  id: string;
  action:
    | 'fill_url'
    | 'fill_gp_price'
    | 'fill_li_price'
    | 'select_niche'
    | 'select_site_type'
    | 'select_language'
    | 'select_country'
    | 'select_link_type'
    | 'fill_notes'
    | 'click_toggle_or_radio'
    | 'click_button'
    | 'wait';
  labelOrSelector: string;
  valueHint?: string;
  waitMs?: number;
}

export interface PlatformSelectors {
  urlInput: string;
  gpPriceInput: string;
  liPriceInput: string;
  nicheInput: string;
  languageInput: string;
  notesInput: string;
  submitButton: string;
  existingDomainRow: string;
}

export interface CustomLookupApiConfig {
  id: string;
  platformId?: string;
  name: string;
  endpointUrl: string;
  orderEndpointUrl?: string;
  detailsEndpointUrl?: string;
  websiteUrl?: string;
  apiKey: string;
  protocol: 'full_api' | 'mcp' | 'rest_get';
  authScheme: 'bearer' | 'x_api_key';
  enabled: boolean;
}

export interface GeminiApiKeyConfig {
  id: string;
  label: string;
  apiKey: string;
  dailyLimit: number;
  enabled: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  syncToken: string;
  linkedSheetUrl?: string;
  linkedSheetName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserIntegrationSecrets {
  ownerId: string;
  growwerApiKey: string;
  linkioApiKey: string;
  linkioAccessMode?: 'full_api' | 'mcp';
  collaboratorApiKey: string;
  linkwatcherApiKey?: string;
  customLookupApis?: CustomLookupApiConfig[];
  geminiApiKeys?: GeminiApiKeyConfig[];
  updatedAt?: unknown;
}

export interface PublisherSite {
  id: string;
  ownerId: string;
  domain: string;
  url: string;
  niche: string;
  language: string;
  country: string;
  guestPostPrice: number;
  linkInsertionPrice: number;
  currency: string;
  da: number;
  dr: number;
  traffic: number;
  turnaroundDays: number;
  linkType: string;
  siteType?: string;
  editorialNotes: string;
  samplePostUrl: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlatformConfig {
  id: string;
  ownerId: string;
  slug: string;
  name: string;
  mode: PlatformMode;
  duplicatePolicy: DuplicatePolicy;
  priceMarkupPercent: number;
  priceFlatMarkup: number;
  addSiteUrl: string;
  mySitesUrl: string;
  browserProfile: string;
  autoSaveEnabled: boolean;
  delaySeconds: number;
  selectors: PlatformSelectors;
  setupNotes?: string;
  automationSteps?: AutomationStep[];
  knownExistingDomainsCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CampaignRun {
  id: string;
  ownerId: string;
  name: string;
  platformId: string;
  platformName: string;
  duplicatePolicy: DuplicatePolicy;
  offeringType: OfferingType;
  browserProfile: string;
  status: CampaignStatus;
  totalCount: number;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CampaignQueueItem {
  id: string;
  ownerId: string;
  campaignId: string;
  siteId: string;
  domain: string;
  url: string;
  niche: string;
  language: string;
  guestPostPrice: number;
  linkInsertionPrice: number;
  currency: string;
  status: QueueItemStatus;
  message: string;
  updatedAt?: unknown;
}

export interface PlatformKnownSite {
  id: string;
  ownerId: string;
  platformId: string;
  domain: string;
  listedPrice: number;
  source: 'api_sync' | 'mcp_sync' | 'extension_scan' | 'campaign_run';
  lastCheckedAt?: unknown;
}

export interface PlatformOfferMatch {
  platformId: string;
  platformName: string;
  domain: string;
  domainVisible: boolean;
  guestPostPrice: number;
  linkInsertionPrice: number;
  writingPrice?: number;
  totalPrice?: number;
  currency: string;
  dr: number;
  da: number;
  traffic: number;
  similarwebTraffic?: number;
  ahrefsTraffic?: number;
  linkType: string;
  turnaroundDays?: number;
  niche?: string;
  language?: string;
  country?: string;
  listingUrl?: string;
  remoteSiteId?: string;
  remoteProjectId?: string;
}

export interface PlatformCheckDiagnostic {
  platformId: string;
  platformName: string;
  ok: boolean;
  matchCount: number;
  message: string;
}

export interface DomainPlatformComparison {
  domain: string;
  offers: PlatformOfferMatch[];
  minGpPrice: number;
  maxGpPrice: number;
  minLiPrice: number;
  bestPlatformName: string;
  dr: number;
  da: number;
  traffic: number;
  similarwebTraffic?: number;
  ahrefsTraffic?: number;
}

export interface OrderCartItem {
  id: string;
  domain: string;
  platformId: string;
  platformName: string;
  orderType: 'guest_post' | 'link_insertion';
  price: number;
  currency: string;
  dr: number;
  da: number;
  traffic: number;
  listingUrl?: string;
  remoteSiteId?: string;
  remoteProjectId?: string;
}

export interface OrderBrief {
  targetUrl: string;
  anchorText: string;
  articleTitle: string;
  articleHtml: string;
  writingMode: 'platform_writes' | 'supply_article';
  linkingFromUrl: string;
  notes: string;
  completeCheckout: boolean;
}

export type PlatformOrderItemStatus =
  | 'submitted'
  | 'in_cart'
  | 'estimated'
  | 'manual_checkout'
  | 'failed';

export interface PlatformOrderItemResult {
  cartItemId: string;
  domain: string;
  platformId: string;
  platformName: string;
  orderType: 'guest_post' | 'link_insertion';
  price: number;
  currency: string;
  status: PlatformOrderItemStatus;
  externalOrderId?: string;
  message: string;
  checkoutUrl?: string;
}

export interface MarketplaceOrderBatch {
  id: string;
  ownerId: string;
  targetUrl: string;
  anchorText: string;
  completeCheckout: boolean;
  totalItems: number;
  submittedCount: number;
  totalEstimatedSpend: number;
  currency: string;
  results: PlatformOrderItemResult[];
  createdAt?: unknown;
}

export interface PlatformOrderDetailItem {
  id: string;
  domain: string;
  status: string;
  price?: number;
  currency?: string;
  publishedUrl?: string;
  anchorText?: string;
  targetUrl?: string;
  createdAt?: string;
  note?: string;
}

export interface PlatformLiveDetailsResult {
  platformId: string;
  platformName: string;
  ok: boolean;
  sourceType: 'api' | 'mcp' | 'rest' | 'portal';
  summary: string;
  accountInfo?: string;
  balanceText?: string;
  projectsCount?: number;
  cartCount?: number;
  availableTools?: string[];
  portalUrl?: string;
  orders: PlatformOrderDetailItem[];
}

