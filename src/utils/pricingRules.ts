import type {
  GlobalPricingRule,
  PlatformConfig,
  PlatformCustomPricingRule,
  PricingBracket,
} from '../types';

export const DEFAULT_PRICING_BRACKETS: PricingBracket[] = [
  { id: 'b_0_20', minCost: 0, maxCost: 20, targetPrice: 70 },
  { id: 'b_20_30', minCost: 20, maxCost: 30, targetPrice: 80 },
  { id: 'b_30_40', minCost: 30, maxCost: 40, targetPrice: 90 },
  { id: 'b_40_50', minCost: 40, maxCost: 50, targetPrice: 120 },
  { id: 'b_50_60', minCost: 50, maxCost: 60, targetPrice: 130 },
  { id: 'b_60_70', minCost: 60, maxCost: 70, targetPrice: 155 },
  { id: 'b_70_90', minCost: 70, maxCost: 90, targetPrice: 180 },
  { id: 'b_90_110', minCost: 90, maxCost: 110, targetPrice: 230 },
  { id: 'b_110_150', minCost: 110, maxCost: 150, targetPrice: 250 },
  { id: 'b_150_180', minCost: 150, maxCost: 180, targetPrice: 280 },
  { id: 'b_180_250', minCost: 180, maxCost: 250, targetPrice: 420 },
  { id: 'b_250_300', minCost: 250, maxCost: 300, targetPrice: 530 },
  { id: 'b_300_400', minCost: 300, maxCost: 400, targetPrice: 680 },
];

export function createDefaultGlobalPricingRule(): GlobalPricingRule {
  return {
    mode: 'tiered',
    marginPercent: 90,
    flatMarkup: 0,
    taxPercent: 0,
    applyTaxToCustomPlatforms: false,
    aboveMaxMultiplier: 1.7,
    roundToWhole: true,
    brackets: DEFAULT_PRICING_BRACKETS.map((b) => ({ ...b })),
  };
}

export function createDefaultCustomPricingRule(
  globalRule?: GlobalPricingRule | null
): PlatformCustomPricingRule {
  const base = sanitizePricingRule(globalRule);
  return {
    enabled: false,
    mode: 'margin',
    marginPercent: base.marginPercent || 90,
    flatMarkup: 0,
    aboveMaxMultiplier: base.aboveMaxMultiplier || 1.7,
    brackets: base.brackets.map((b) => ({ ...b })),
  };
}

function sanitizeBrackets(rawBrackets: unknown, fallback: PricingBracket[]): PricingBracket[] {
  const list = Array.isArray(rawBrackets) ? rawBrackets : fallback;
  const clean: PricingBracket[] = list
    .slice(0, 40)
    .map((b: any, idx: number) => ({
      id: String(b?.id || `b_${idx + 1}`).slice(0, 48).replace(/[^a-zA-Z0-9_-]/g, '_'),
      minCost: Math.max(0, Math.min(1000000, Number(b?.minCost) || 0)),
      maxCost: Math.max(0, Math.min(1000000, Number(b?.maxCost) || 0)),
      targetPrice: Math.max(1, Math.min(10000000, Number(b?.targetPrice) || 1)),
    }))
    .filter((b) => b.maxCost >= b.minCost)
    .sort((a, b) => a.minCost - b.minCost || a.maxCost - b.maxCost);
  return clean.length > 0 ? clean : fallback.map((b) => ({ ...b }));
}

export function sanitizePricingRule(input?: Partial<GlobalPricingRule> | null): GlobalPricingRule {
  const def = createDefaultGlobalPricingRule();
  if (!input || typeof input !== 'object') return def;

  return {
    mode: input.mode === 'margin' ? 'margin' : 'tiered',
    marginPercent: Math.max(-90, Math.min(1000, Number(input.marginPercent ?? def.marginPercent) || 0)),
    flatMarkup: Math.max(-10000, Math.min(100000, Number(input.flatMarkup ?? def.flatMarkup) || 0)),
    taxPercent: Math.max(0, Math.min(100, Number(input.taxPercent ?? def.taxPercent) || 0)),
    applyTaxToCustomPlatforms: Boolean(input.applyTaxToCustomPlatforms),
    aboveMaxMultiplier: Math.max(
      1,
      Math.min(10, Number(input.aboveMaxMultiplier ?? def.aboveMaxMultiplier) || 1.7)
    ),
    roundToWhole: input.roundToWhole !== false,
    brackets: sanitizeBrackets(input.brackets, def.brackets),
  };
}

export function sanitizeCustomPricingRule(
  input?: Partial<PlatformCustomPricingRule> | null,
  fallbackGlobal?: GlobalPricingRule | null
): PlatformCustomPricingRule {
  const def = createDefaultCustomPricingRule(fallbackGlobal);
  if (!input || typeof input !== 'object') return def;

  return {
    enabled: Boolean(input.enabled),
    mode: input.mode === 'tiered' ? 'tiered' : 'margin',
    marginPercent: Math.max(-90, Math.min(1000, Number(input.marginPercent ?? def.marginPercent) || 0)),
    flatMarkup: Math.max(-10000, Math.min(100000, Number(input.flatMarkup ?? def.flatMarkup) || 0)),
    aboveMaxMultiplier: Math.max(
      1,
      Math.min(10, Number(input.aboveMaxMultiplier ?? def.aboveMaxMultiplier ?? 1.7) || 1.7)
    ),
    brackets: sanitizeBrackets(input.brackets, def.brackets || DEFAULT_PRICING_BRACKETS),
  };
}

export interface PriceBreakdown {
  baseCost: number;
  baseSellPrice: number;
  taxPercent: number;
  taxAmount: number;
  finalPrice: number;
  sourceLabel: string;
  usedGlobal: boolean;
  taxSource: 'platform' | 'global' | 'none';
}

function roundPrice(value: number, whole: boolean): number {
  if (value <= 0) return 0;
  return whole ? Math.max(1, Math.round(value)) : Math.max(1, Math.round(value * 100) / 100);
}

/**
 * Evaluates a cost against sorted tiered slabs.
 * Above the highest slab maxCost, scales cleanly using aboveMaxMultiplier (rounded to nearest $10).
 */
export function lookupTieredPrice(
  baseCost: number,
  rule: Pick<GlobalPricingRule, 'brackets' | 'aboveMaxMultiplier' | 'roundToWhole'>
): { price: number; label: string } {
  const cost = Number(baseCost) || 0;
  if (cost <= 0) return { price: 0, label: 'No base cost' };

  const sorted = [...(rule.brackets || DEFAULT_PRICING_BRACKETS)].sort(
    (a, b) => a.minCost - b.minCost || a.maxCost - b.maxCost
  );

  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i];
    const isFirst = i === 0;
    const matchesLower = isFirst ? cost >= b.minCost : cost > b.minCost;
    if (matchesLower && cost <= b.maxCost) {
      return {
        price: b.targetPrice,
        label: `Slab $${b.minCost}–$${b.maxCost} → $${b.targetPrice}`,
      };
    }
  }

  const last = sorted[sorted.length - 1];
  if (last && cost > last.maxCost) {
    const mult = rule.aboveMaxMultiplier >= 1 ? rule.aboveMaxMultiplier : 1.7;
    const scaledRaw = Math.max(cost * mult, last.targetPrice);
    const scaled = rule.roundToWhole
      ? Math.ceil(scaledRaw / 10) * 10
      : Math.round(scaledRaw * 100) / 100;
    return {
      price: scaled,
      label: `Above $${last.maxCost} (${mult}× scaling)`,
    };
  }

  const first = sorted[0];
  if (first && cost < first.minCost) {
    return {
      price: first.targetPrice,
      label: `Below $${first.minCost} → $${first.targetPrice}`,
    };
  }

  return { price: roundPrice(cost, rule.roundToWhole), label: 'Base price' };
}

/**
 * Resolves the effective Tax % for a platform:
 * - If the platform has its own numeric taxPercent set (including 0), that value wins.
 * - Otherwise, falls back to the general Pricing Rules taxPercent.
 */
export function resolvePlatformTaxPercent(
  platform?: Pick<PlatformConfig, 'taxPercent'> | null,
  globalRule?: GlobalPricingRule | null
): { taxPercent: number; taxSource: 'platform' | 'global' | 'none' } {
  if (typeof platform?.taxPercent === 'number' && Number.isFinite(platform.taxPercent)) {
    const clamped = Math.max(0, Math.min(100, platform.taxPercent));
    return { taxPercent: clamped, taxSource: clamped > 0 ? 'platform' : 'none' };
  }
  const gTax = Math.max(0, Math.min(100, Number(globalRule?.taxPercent) || 0));
  return { taxPercent: gTax, taxSource: gTax > 0 ? 'global' : 'none' };
}

export function hasCustomAssignedRule(
  platform?: Pick<PlatformConfig, 'customPricingRule'> | null
): boolean {
  return Boolean(platform?.customPricingRule?.enabled);
}

/**
 * Unified Pricing Engine:
 * - By DEFAULT, EVERY platform follows the General Pricing Rules (same Value Slabs or Global Margin %).
 * - ONLY when a custom rule is explicitly assigned via "Assign Rule to Platform" popup
 *   (customPricingRule.enabled === true) does that platform use its custom rule.
 * - Each platform applies its own Tax % on top (or falls back to the global default Tax % if blank).
 */
export function computePriceBreakdown(
  baseCost: number,
  platform?: Pick<
    PlatformConfig,
    'pricingSource' | 'taxPercent' | 'customPricingRule' | 'priceMarkupPercent' | 'priceFlatMarkup'
  > | null,
  globalRule?: GlobalPricingRule | null
): PriceBreakdown {
  const cost = Number(baseCost) || 0;
  if (cost <= 0) {
    return {
      baseCost: 0,
      baseSellPrice: 0,
      taxPercent: 0,
      taxAmount: 0,
      finalPrice: 0,
      sourceLabel: '—',
      usedGlobal: true,
      taxSource: 'none',
    };
  }

  const rule = sanitizePricingRule(globalRule);
  const { taxPercent, taxSource } = resolvePlatformTaxPercent(platform, rule);

  const custom = platform?.customPricingRule;
  if (custom?.enabled) {
    const cleanCustom = sanitizeCustomPricingRule(custom, rule);
    let baseSellPrice = 0;
    let sourceLabel = '';
    if (cleanCustom.mode === 'tiered') {
      const hit = lookupTieredPrice(cost, {
        brackets: cleanCustom.brackets || rule.brackets,
        aboveMaxMultiplier: cleanCustom.aboveMaxMultiplier || rule.aboveMaxMultiplier,
        roundToWhole: rule.roundToWhole,
      });
      baseSellPrice = hit.price;
      sourceLabel = `Custom ${hit.label}`;
    } else {
      const raw = cost * (1 + cleanCustom.marginPercent / 100) + cleanCustom.flatMarkup;
      baseSellPrice = Math.max(1, raw);
      sourceLabel =
        cleanCustom.flatMarkup !== 0
          ? `Custom +${cleanCustom.marginPercent}% / +$${cleanCustom.flatMarkup}`
          : `Custom +${cleanCustom.marginPercent}%`;
    }
    const taxAmount = baseSellPrice * (taxPercent / 100);
    const finalPrice = roundPrice(baseSellPrice + taxAmount, rule.roundToWhole);
    return {
      baseCost: cost,
      baseSellPrice: roundPrice(baseSellPrice, rule.roundToWhole),
      taxPercent,
      taxAmount: Math.round(taxAmount * 100) / 100,
      finalPrice,
      sourceLabel: taxPercent > 0 ? `${sourceLabel} + ${taxPercent}% tax` : sourceLabel,
      usedGlobal: false,
      taxSource,
    };
  }

  // Default for ALL platforms without an explicit custom rule assignment:
  let baseSellPrice = 0;
  let sourceLabel = '';
  if (rule.mode === 'tiered') {
    const hit = lookupTieredPrice(cost, rule);
    baseSellPrice = hit.price;
    sourceLabel = hit.label;
  } else {
    const raw = cost * (1 + rule.marginPercent / 100) + rule.flatMarkup;
    baseSellPrice = Math.max(1, raw);
    sourceLabel =
      rule.flatMarkup !== 0
        ? `General +${rule.marginPercent}% + $${rule.flatMarkup}`
        : `General +${rule.marginPercent}%`;
  }
  const taxAmount = baseSellPrice * (taxPercent / 100);
  const finalPrice = roundPrice(baseSellPrice + taxAmount, rule.roundToWhole);

  return {
    baseCost: cost,
    baseSellPrice: roundPrice(baseSellPrice, rule.roundToWhole),
    taxPercent,
    taxAmount: Math.round(taxAmount * 100) / 100,
    finalPrice,
    sourceLabel: taxPercent > 0 ? `${sourceLabel} + ${taxPercent}% tax` : sourceLabel,
    usedGlobal: true,
    taxSource,
  };
}

export function computeEffectivePrice(
  baseCost: number,
  platform?: Pick<
    PlatformConfig,
    'pricingSource' | 'taxPercent' | 'customPricingRule' | 'priceMarkupPercent' | 'priceFlatMarkup'
  > | null,
  globalRule?: GlobalPricingRule | null
): number {
  return computePriceBreakdown(baseCost, platform, globalRule).finalPrice;
}

export function isLinkavistaPlatform(slugOrName?: string): boolean {
  return String(slugOrName || '').toLowerCase().includes('linkavista');
}

export function isSemjuicePlatform(slugOrName?: string): boolean {
  return String(slugOrName || '').toLowerCase().includes('semjuice');
}
