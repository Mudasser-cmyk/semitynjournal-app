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
  linkavistaApiKey?: string;
  semjuicePublicKey?: string;
  semjuiceSecretKey?: string;
  semjuiceApiBaseUrl?: string;
  customLookupApis?: CustomLookupApiConfig[];
  geminiApiKeys?: GeminiApiKeyConfig[];
  telegramBotToken?: string;
  alertWebhookUrl?: string;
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

export interface PlatformCustomPricingRule {
  enabled: boolean;
  mode: 'margin' | 'tiered';
  marginPercent: number;
  flatMarkup: number;
  aboveMaxMultiplier?: number;
  brackets?: PricingBracket[];
}

export interface PlatformConfig {
  id: string;
  ownerId: string;
  slug: string;
  name: string;
  mode: PlatformMode;
  duplicatePolicy: DuplicatePolicy;
  pricingSource?: 'global' | 'platform';
  taxPercent?: number;
  customPricingRule?: PlatformCustomPricingRule;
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

export type TeamRole = 'admin' | 'manager' | 'va' | 'viewer';

export interface TeamMember {
  id: string;
  ownerId: string;
  email: string;
  displayName: string;
  role: TeamRole;
  status: 'invited' | 'active' | 'disabled';
  hideCostPrices: boolean;
  hideApiKeys: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  ownerId: string;
  action: string;
  category: 'inventory' | 'campaign' | 'platform' | 'order' | 'sync' | 'team' | 'portal' | 'alerts' | 'settings';
  summary: string;
  actorEmail: string;
  actorRole: TeamRole;
  createdAt?: unknown;
}

export interface FxRatesMap {
  USD: number;
  EUR: number;
  GBP: number;
  CAD: number;
  AUD: number;
  updatedAt?: string;
  source?: string;
}

export interface PricingBracket {
  id: string;
  minCost: number;
  maxCost: number;
  targetPrice: number;
}

export interface GlobalPricingRule {
  mode: 'margin' | 'tiered';
  marginPercent: number;
  flatMarkup: number;
  taxPercent: number;
  applyTaxToCustomPlatforms: boolean;
  aboveMaxMultiplier: number;
  roundToWhole: boolean;
  brackets: PricingBracket[];
}

export interface WorkspaceSettings {
  ownerId: string;
  defaultCurrency: 'USD' | 'EUR' | 'GBP';
  minProfitPercent: number;
  minFlatProfit: number;
  platformCommissions: Record<string, number>;
  fxRates: FxRatesMap;
  pricingRule?: GlobalPricingRule;
  telegramChatId: string;
  alertsEnabled: boolean;
  alertOnOrder: boolean;
  alertOnUploadFail: boolean;
  alertOnSyncIssue: boolean;
  brandName: string;
  brandTagline: string;
  contactEmail: string;
  updatedAt?: unknown;
}

export interface PitchSiteSnapshot {
  domain: string;
  niche: string;
  language: string;
  country: string;
  dr: number;
  da: number;
  traffic: number;
  turnaroundDays: number;
  linkType: string;
  siteType: string;
  guestPostPrice: number;
  linkInsertionPrice: number;
  currency: string;
}

export interface PitchList {
  id: string;
  ownerId: string;
  title: string;
  clientName: string;
  brandName: string;
  brandTagline: string;
  contactEmail: string;
  currency: string;
  markupPercent: number;
  flatMarkup: number;
  note: string;
  active: boolean;
  sites: PitchSiteSnapshot[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DomainHealthResult {
  domain: string;
  url: string;
  checkedUrl: string;
  ok: boolean;
  statusCode: number;
  sslValid: boolean;
  redirected: boolean;
  finalUrl: string;
  responseMs: number;
  title: string;
  noindexWarning: boolean;
  qualityScore: number;
  issues: string[];
  checkedAt: string;
}

export interface BackgroundJobItem {
  id: string;
  label: string;
  domain?: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
  attempts: number;
  maxAttempts: number;
  message: string;
  updatedAt: string;
}

export interface BackgroundJob {
  id: string;
  workspaceToken: string;
  type: 'health_check' | 'alert_test' | 'api_upload';
  title: string;
  status: 'queued' | 'running' | 'completed' | 'partial_failed' | 'failed' | 'cancelled';
  totalCount: number;
  doneCount: number;
  failedCount: number;
  createdAt: string;
  updatedAt: string;
  items: BackgroundJobItem[];
}

export interface OpportunityInsight {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'missing_listing' | 'pricing' | 'margin_risk' | 'quality';
  title: string;
  detail: string;
  actionHint: string;
  domains: string[];
}

export type DiscoveryLeadStatus =
  | 'new'
  | 'testing'
  | 'approved'
  | 'bulk_ready'
  | 'rejected';

export interface DiscoveredPlatformLead {
  id: string;
  ownerId: string;
  name: string;
  domain: string;
  url: string;
  signupUrl?: string;
  country: string;
  roles: string[];
  verification: string;
  uploadType: string;
  aiVisibility: string;
  aiBotsAllowed?: boolean;
  howToAdd: string;
  footprintMatched: string;
  caution?: string;
  status: DiscoveryLeadStatus;
  trustScore?: number;
  opportunityScore?: number;
  payoutMethods?: string;
  commissionNote?: string;
  notes?: string;
  source: 'ai_search' | 'inspector' | 'manual';
  discoveredAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CustomFootprint {
  id: string;
  ownerId: string;
  label: string;
  query: string;
  country: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PortalInspectionResult {
  inputUrl: string;
  finalUrl: string;
  domain: string;
  reachable: boolean;
  statusCode: number;
  https: boolean;
  responseMs: number;
  title: string;
  description: string;
  rolesDetected: string[];
  bulkUploadSupported: boolean;
  bulkSignals: string[];
  verificationLabel: string;
  verificationSignals: string[];
  payoutMethods: string[];
  commissionNote: string;
  signupLinks: Array<{ label: string; url: string }>;
  trustPages: string[];
  noindexWarning: boolean;
  robotsTxtFound: boolean;
  aiBots: Array<{ bot: string; allowed: boolean }>;
  aiVisibility: 'High' | 'Medium' | 'Low';
  trustScore: number;
  opportunityScore: number;
  warnings: string[];
  error?: string;
}

export type SiteProspectStatus = 'new' | 'shortlisted' | 'contacted' | 'saved' | 'rejected';

export type SiteProspectLinkType = 'guest_post' | 'link_insertion' | 'both';

export interface SiteProspect {
  id: string;
  ownerId: string;
  domain: string;
  name: string;
  url: string;
  targetPageUrl?: string;
  writeForUsUrl?: string;
  contactUrl?: string;
  keyword: string;
  country: string;
  niche: string;
  linkType: SiteProspectLinkType;
  isSaasVerified: boolean;
  saasScore: number;
  saasSignals: string[];
  keywordMatched: boolean;
  liveStatus: 'verified' | 'blocked' | 'unreachable' | 'unverified';
  dr?: number;
  estimatedTraffic?: number;
  notes?: string;
  status: SiteProspectStatus;
  source: 'ai_search' | 'manual_check';
  discoveredAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
