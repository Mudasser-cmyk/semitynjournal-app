import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import JSZip from 'jszip';

export interface BulkRankItem {
  domain: string;
  rank: number | null;
  tier: 'Top 50K' | 'Top 200K' | 'Top 500K' | 'Top 1M' | 'Outside Top 1M';
  collabEstimate: 'Very Likely 5K+' | 'Likely 5K+' | 'Borderline (Verify)' | 'Outside Top 1M';
  similarwebUrl: string;
  inTop1M: boolean;
}

export interface BulkRankResult {
  ok: true;
  source: string;
  listDate: string;
  cached: boolean;
  totalChecked: number;
  rankedCount: number;
  likely5kCount: number;
  elapsedMs: number;
  results: BulkRankItem[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const CACHE_CSV_PATH = path.resolve(DATA_DIR, 'tranco-top-1m.csv');
const CACHE_META_PATH = path.resolve(DATA_DIR, 'tranco-meta.json');
const TRANCO_ZIP_URL = 'https://tranco-list.eu/top-1m.csv.zip';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_DOMAINS_PER_REQUEST = 500;

let downloadInFlight: Promise<{ listDate: string; cached: boolean }> | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function normalizeRankDomain(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0]
    .split(':')[0]
    .replace(/\.$/, '');
  if (!cleaned || !cleaned.includes('.') || !/^[a-z0-9.-]{3,200}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function getParentDomain(domain: string): string {
  const parts = domain.split('.');
  if (parts.length <= 2) return domain;
  const lastTwo = parts.slice(-2).join('.');
  const multiTld = /^(co|com|org|net|gov|edu|ac)\.[a-z]{2}$/i;
  if (parts.length >= 3 && multiTld.test(lastTwo)) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

function readCacheMeta(): { listDate: string; updatedAt: number } | null {
  try {
    if (!fs.existsSync(CACHE_CSV_PATH) || !fs.existsSync(CACHE_META_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(CACHE_META_PATH, 'utf8')) as {
      listDate?: string;
      updatedAt?: number;
    };
    const stat = fs.statSync(CACHE_CSV_PATH);
    if (stat.size < 1_000_000) return null;
    if (!raw.updatedAt || !raw.listDate) return null;
    return { listDate: raw.listDate, updatedAt: raw.updatedAt };
  } catch {
    return null;
  }
}

async function ensureTrancoCache(): Promise<{ listDate: string; cached: boolean }> {
  const existing = readCacheMeta();
  if (existing && Date.now() - existing.updatedAt < CACHE_TTL_MS) {
    return { listDate: existing.listDate, cached: true };
  }

  if (downloadInFlight) {
    return downloadInFlight;
  }

  downloadInFlight = (async () => {
    ensureDataDir();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000);
    let resp: Response;
    try {
      resp = await fetch(TRANCO_ZIP_URL, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'SemitynJournal/1.0 (Global Rank Lookup)',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      // Fallback to stale cache if available
      if (existing) return { listDate: existing.listDate, cached: true };
      throw new Error(`Could not download Tranco Top 1M list (HTTP ${resp.status}).`);
    }

    const arrayBuf = await resp.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuf);
    const csvEntry = Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith('.csv'));
    if (!csvEntry) {
      if (existing) return { listDate: existing.listDate, cached: true };
      throw new Error('Tranco archive did not contain a CSV file.');
    }

    const csvBuffer = await csvEntry.async('nodebuffer');
    const tmpPath = `${CACHE_CSV_PATH}.tmp`;
    if (!path.resolve(tmpPath).startsWith(DATA_DIR + path.sep)) {
      throw new Error('Invalid cache path.');
    }
    fs.writeFileSync(tmpPath, csvBuffer);
    fs.renameSync(tmpPath, CACHE_CSV_PATH);

    const lastModHeader = resp.headers.get('last-modified');
    const parsedDate = lastModHeader ? new Date(lastModHeader) : new Date();
    const listDate = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString().slice(0, 10)
      : parsedDate.toISOString().slice(0, 10);

    fs.writeFileSync(
      CACHE_META_PATH,
      JSON.stringify({ listDate, updatedAt: Date.now() }),
      'utf8'
    );
    return { listDate, cached: false };
  })();

  try {
    return await downloadInFlight;
  } finally {
    downloadInFlight = null;
  }
}

function classifyRank(rank: number | null): Pick<BulkRankItem, 'tier' | 'collabEstimate'> {
  if (rank === null) {
    return { tier: 'Outside Top 1M', collabEstimate: 'Outside Top 1M' };
  }
  if (rank <= 50_000) {
    return { tier: 'Top 50K', collabEstimate: 'Very Likely 5K+' };
  }
  if (rank <= 200_000) {
    return { tier: 'Top 200K', collabEstimate: 'Very Likely 5K+' };
  }
  if (rank <= 500_000) {
    return { tier: 'Top 500K', collabEstimate: 'Likely 5K+' };
  }
  return { tier: 'Top 1M', collabEstimate: 'Borderline (Verify)' };
}

export async function lookupBulkGlobalRanks(rawDomains: string[]): Promise<BulkRankResult> {
  const start = Date.now();
  const uniqueDomains: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawDomains) {
    const dom = normalizeRankDomain(raw);
    if (!dom || seen.has(dom)) continue;
    seen.add(dom);
    uniqueDomains.push(dom);
    if (uniqueDomains.length >= MAX_DOMAINS_PER_REQUEST) break;
  }

  if (uniqueDomains.length === 0) {
    throw new Error('Provide at least one valid domain.');
  }

  const { listDate, cached } = await ensureTrancoCache();

  // Also check root/parent domains if user passed subdomains (e.g. blog.example.com)
  const targetMap = new Map<string, number>();
  const lookupKeys = new Set<string>();
  const parentFallback = new Map<string, string>();
  for (const dom of uniqueDomains) {
    lookupKeys.add(dom);
    const parent = getParentDomain(dom);
    if (parent !== dom) {
      lookupKeys.add(parent);
      parentFallback.set(dom, parent);
    }
  }

  let foundCount = 0;
  const totalTargets = lookupKeys.size;
  const stream = fs.createReadStream(CACHE_CSV_PATH, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  try {
    for await (const line of rl) {
      const comma = line.indexOf(',');
      if (comma === -1) continue;
      const dom = line.slice(comma + 1).trim().toLowerCase();
      if (lookupKeys.has(dom) && !targetMap.has(dom)) {
        const rankNum = Number(line.slice(0, comma).trim());
        if (Number.isInteger(rankNum) && rankNum > 0) {
          targetMap.set(dom, rankNum);
          foundCount += 1;
          if (foundCount >= totalTargets) break;
        }
      }
    }
  } finally {
    rl.close();
    stream.destroy();
  }

  const results: BulkRankItem[] = uniqueDomains.map((dom) => {
    const exactRank = targetMap.get(dom);
    const parentKey = parentFallback.get(dom);
    const rank =
      exactRank !== undefined
        ? exactRank
        : parentKey && targetMap.get(parentKey) !== undefined
          ? targetMap.get(parentKey)!
          : null;
    const { tier, collabEstimate } = classifyRank(rank);
    return {
      domain: dom,
      rank,
      tier,
      collabEstimate,
      similarwebUrl: `https://www.similarweb.com/website/${encodeURIComponent(dom)}/`,
      inTop1M: rank !== null,
    };
  });

  // Sort ranked domains ascending (best rank first), unranked at bottom
  results.sort((a, b) => {
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
    if (a.rank !== null) return -1;
    if (b.rank !== null) return 1;
    return a.domain.localeCompare(b.domain);
  });

  const rankedCount = results.filter((r) => r.rank !== null).length;
  const likely5kCount = results.filter(
    (r) => r.collabEstimate === 'Very Likely 5K+' || r.collabEstimate === 'Likely 5K+'
  ).length;

  return {
    ok: true,
    source: 'Tranco Top 1M (CrUX + Cloudflare Radar + Majestic + Umbrella)',
    listDate,
    cached,
    totalChecked: results.length,
    rankedCount,
    likely5kCount,
    elapsedMs: Date.now() - start,
    results,
  };
}
