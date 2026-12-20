import type { FxRatesMap, PublisherSite } from '../types';

export const DEFAULT_FX_RATES: FxRatesMap = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.38,
  AUD: 1.52,
  source: 'fallback',
};

export function normalizeCurrency(curr?: string): 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' {
  const up = String(curr || 'USD').trim().toUpperCase();
  if (up === 'EUR' || up === 'GBP' || up === 'CAD' || up === 'AUD') return up;
  return 'USD';
}

export function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rates: FxRatesMap = DEFAULT_FX_RATES
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const from = normalizeCurrency(fromCurrency);
  const to = normalizeCurrency(toCurrency);
  if (from === to) return Math.round(amount * 100) / 100;
  const fromRate = Number(rates[from]) > 0 ? Number(rates[from]) : DEFAULT_FX_RATES[from];
  const toRate = Number(rates[to]) > 0 ? Number(rates[to]) : DEFAULT_FX_RATES[to];
  const inUsd = amount / fromRate;
  return Math.round(inUsd * toRate * 100) / 100;
}

export interface GuardrailPriceEval {
  vendorCostConverted: number;
  sellPriceGross: number;
  commissionAmount: number;
  netProceeds: number;
  netProfit: number;
  profitPercent: number;
  recommendedMinGross: number;
  belowMinMargin: boolean;
  isLoss: boolean;
  currency: string;
}

export function evaluateMarginGuardrail(params: {
  basePrice: number;
  siteCurrency: string;
  targetCurrency: string;
  markupPercent: number;
  flatMarkup: number;
  commissionPercent: number;
  minProfitPercent: number;
  minFlatProfit: number;
  rates?: FxRatesMap;
}): GuardrailPriceEval {
  const rates = params.rates || DEFAULT_FX_RATES;
  const currency = normalizeCurrency(params.targetCurrency);
  const vendorCostConverted = convertCurrency(params.basePrice, params.siteCurrency, currency, rates);

  if (vendorCostConverted <= 0) {
    return {
      vendorCostConverted: 0,
      sellPriceGross: 0,
      commissionAmount: 0,
      netProceeds: 0,
      netProfit: 0,
      profitPercent: 0,
      recommendedMinGross: 0,
      belowMinMargin: false,
      isLoss: false,
      currency,
    };
  }

  const rawSell = vendorCostConverted * (1 + (params.markupPercent || 0) / 100) + (params.flatMarkup || 0);
  const sellPriceGross = Math.max(0, Math.round(rawSell * 100) / 100);
  const commRate = Math.min(80, Math.max(0, params.commissionPercent || 0)) / 100;
  const commissionAmount = Math.round(sellPriceGross * commRate * 100) / 100;
  const netProceeds = Math.round((sellPriceGross - commissionAmount) * 100) / 100;
  const netProfit = Math.round((netProceeds - vendorCostConverted) * 100) / 100;
  const profitPercent =
    vendorCostConverted > 0 ? Math.round((netProfit / vendorCostConverted) * 1000) / 10 : 0;

  const targetByPercent = vendorCostConverted * (1 + Math.max(0, params.minProfitPercent || 0) / 100);
  const targetByFlat = vendorCostConverted + Math.max(0, params.minFlatProfit || 0);
  const targetNet = Math.max(targetByPercent, targetByFlat);
  const recommendedMinGross = Math.ceil((targetNet / Math.max(0.1, 1 - commRate)) * 100) / 100;

  const isLoss = netProfit < 0;
  const belowMinMargin = netProfit < Math.max(targetNet - vendorCostConverted, 0) - 0.01;

  return {
    vendorCostConverted,
    sellPriceGross,
    commissionAmount,
    netProceeds,
    netProfit,
    profitPercent,
    recommendedMinGross,
    belowMinMargin,
    isLoss,
    currency,
  };
}

export function applyGuardrailFloorToPrice(
  site: PublisherSite,
  priceType: 'gp' | 'li',
  options: {
    targetCurrency: string;
    markupPercent: number;
    flatMarkup: number;
    commissionPercent: number;
    minProfitPercent: number;
    minFlatProfit: number;
    rates?: FxRatesMap;
  }
): { price: number; floored: boolean; eval: GuardrailPriceEval } {
  const base = priceType === 'li' ? site.linkInsertionPrice : site.guestPostPrice;
  const ev = evaluateMarginGuardrail({
    basePrice: base,
    siteCurrency: site.currency,
    ...options,
  });
  if (ev.vendorCostConverted <= 0) return { price: 0, floored: false, eval: ev };
  if (ev.belowMinMargin) {
    return { price: ev.recommendedMinGross, floored: true, eval: ev };
  }
  return { price: ev.sellPriceGross, floored: false, eval: ev };
}
