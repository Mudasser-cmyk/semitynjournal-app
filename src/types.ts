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

export interface UserProfile {
  uid: string;
  displayName: string;
  syncToken: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserIntegrationSecrets {
  ownerId: string;
  growwerApiKey: string;
  linkioApiKey: string;
  collaboratorApiKey: string;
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
