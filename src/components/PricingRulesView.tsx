import {
  BadgeDollarSign,
  Calculator,
  CheckCircle2,
  Percent,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { GlobalPricingRule, PlatformConfig, PricingBracket, WorkspaceSettings } from '../types';
import {
  computePriceBreakdown,
  createDefaultGlobalPricingRule,
  DEFAULT_PRICING_BRACKETS,
  sanitizePricingRule,
} from '../utils/pricingRules';

interface PricingRulesViewProps {
  settings: WorkspaceSettings;
  platforms: PlatformConfig[];
  onSaveSettings: (next: Omit<WorkspaceSettings, 'ownerId' | 'updatedAt'>) => Promise<void>;
  onTogglePlatformPricingSource: (platformId: string, source: 'global' | 'platform') => Promise<void>;
}

const SAMPLE_COSTS = [15, 25, 35, 45, 55, 65, 80, 100, 130, 165, 220, 275, 350, 500, 750];

export function PricingRulesView({
  settings,
  platforms,
  onSaveSettings,
  onTogglePlatformPricingSource,
}: PricingRulesViewProps) {
  const [rule, setRule] = useState<GlobalPricingRule>(() =>
    sanitizePricingRule(settings.pricingRule)
  );
  const [testCost, setTestCost] = useState<string>('45');
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [bulkApplying, setBulkApplying] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setRule(sanitizePricingRule(settings.pricingRule));
  }, [settings.pricingRule]);

  const eurRate = settings.fxRates?.EUR && settings.fxRates.EUR > 0 ? settings.fxRates.EUR : 0.92;

  const previewBreakdown = useMemo(() => {
    const costNum = Math.max(0, Number(testCost) || 0);
    return computePriceBreakdown(
      costNum,
      { pricingSource: 'global', priceMarkupPercent: 0, priceFlatMarkup: 0 },
      rule
    );
  }, [testCost, rule]);

  function updateBracket(id: string, field: keyof Omit<PricingBracket, 'id'>, rawVal: string) {
    const val = Math.max(0, Number(rawVal) || 0);
    setRule((prev) => ({
      ...prev,
      brackets: prev.brackets.map((b) => (b.id === id ? { ...b, [field]: val } : b)),
    }));
  }

  function addBracket() {
    setRule((prev) => {
      const sorted = [...prev.brackets].sort((a, b) => a.maxCost - b.maxCost);
      const last = sorted[sorted.length - 1];
      const nextMin = last ? last.maxCost : 0;
      const nextMax = nextMin + 100;
      const nextTarget = Math.ceil((nextMax * (prev.aboveMaxMultiplier || 1.7)) / 10) * 10;
      return {
        ...prev,
        brackets: [
          ...prev.brackets,
          {
            id: `b_${Date.now().toString(36)}`,
            minCost: nextMin,
            maxCost: nextMax,
            targetPrice: nextTarget,
          },
        ],
      };
    });
  }

  function removeBracket(id: string) {
    setRule((prev) => {
      if (prev.brackets.length <= 1) return prev;
      return {
        ...prev,
        brackets: prev.brackets.filter((b) => b.id !== id),
      };
    });
  }

  function resetToDefaultSlabs() {
    setRule((prev) => ({
      ...prev,
      mode: 'tiered',
      aboveMaxMultiplier: 1.7,
      brackets: DEFAULT_PRICING_BRACKETS.map((b) => ({ ...b })),
    }));
    setNotice('Default value slabs loaded. Click "Save Pricing Rules" to apply.');
  }

  async function handleSaveRule() {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const cleanRule = sanitizePricingRule(rule);
      await onSaveSettings({
        defaultCurrency: settings.defaultCurrency,
        minProfitPercent: settings.minProfitPercent,
        minFlatProfit: settings.minFlatProfit,
        platformCommissions: settings.platformCommissions,
        fxRates: settings.fxRates,
        pricingRule: cleanRule,
        telegramChatId: settings.telegramChatId,
        alertsEnabled: settings.alertsEnabled,
        alertOnOrder: settings.alertOnOrder,
        alertOnUploadFail: settings.alertOnUploadFail,
        alertOnSyncIssue: settings.alertOnSyncIssue,
        brandName: settings.brandName,
        brandTagline: settings.brandTagline,
        contactEmail: settings.contactEmail,
      });
      setRule(cleanRule);
      setNotice('Global Pricing Rules & Tax % saved for all linked platforms.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save pricing rules.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePlatform(p: PlatformConfig) {
    const nextSource: 'global' | 'platform' =
      p.pricingSource === 'global' ? 'platform' : 'global';
    setTogglingId(p.id);
    setError('');
    try {
      await onTogglePlatformPricingSource(p.id, nextSource);
      setNotice(
        `${p.name} switched to ${
          nextSource === 'global' ? 'Global Pricing Rules + Tax' : 'its own custom platform margin'
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update platform pricing source.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleApplyGlobalToAll(includeLinkio: boolean) {
    setBulkApplying(true);
    setError('');
    setNotice('');
    try {
      let updated = 0;
      for (const p of platforms) {
        const isLinkio =
          p.slug.toLowerCase().includes('linkio') || p.name.toLowerCase().includes('linkio');
        if (!includeLinkio && isLinkio) continue;
        if (p.pricingSource !== 'global') {
          await onTogglePlatformPricingSource(p.id, 'global');
          updated += 1;
        }
      }
      setNotice(
        updated > 0
          ? `Applied Global Rules to ${updated} platform(s)${
              !includeLinkio ? ' (Linkio kept untouched on its custom rule).' : '.'
            }`
          : 'All eligible platforms are already using Global Rules.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk update failed.');
    } finally {
      setBulkApplying(false);
    }
  }

  const globalCount = platforms.filter((p) => p.pricingSource === 'global').length;

  return (
    <div className="space-y-6">
      {/* Header & Save Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <BadgeDollarSign className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Global Pricing Rules &amp; Tax %
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
              Set one universal rule for all websites using either <strong>Value-Based Price Slabs</strong> (e.g. $10–$20 → $70, $30–$40 → $90) or <strong>% Margin</strong>, plus optional <strong>Tax %</strong>. Existing platforms like <strong>Linkio</strong> and <strong>GuestPostNow</strong> stay safe on their own custom rules unless you switch them below.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleSaveRule()}
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Pricing Rules'}
        </button>
      </div>

      {notice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Mode Switch + Tax % + Rounding */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              Pricing Calculation Mode
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setRule((prev) => ({ ...prev, mode: 'tiered' }))}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  rule.mode === 'tiered'
                    ? 'border-blue-600 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <BadgeDollarSign className="w-4 h-4 text-blue-700" />
                  Tiered Value Slabs
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Fixed selling price by vendor cost range ($10–$20 → $70, $30–$40 → $90, ..., $300–$400 → $680).
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRule((prev) => ({ ...prev, mode: 'margin' }))}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  rule.mode === 'margin'
                    ? 'border-blue-600 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Percent className="w-4 h-4 text-blue-700" />
                  Global Percentage Margin
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Standard percentage markup + optional flat fee across all global-enabled platforms.
                </p>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Tax % (Added on top)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={rule.taxPercent}
                onChange={(e) =>
                  setRule((prev) => ({
                    ...prev,
                    taxPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
              />
              <span className="text-[11px] text-slate-400">Example: 21 for 21% VAT/tax</span>
            </label>

            {rule.mode === 'margin' ? (
              <>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Markup %</span>
                  <input
                    type="number"
                    min={-90}
                    max={1000}
                    value={rule.marginPercent}
                    onChange={(e) =>
                      setRule((prev) => ({
                        ...prev,
                        marginPercent: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Flat Fee ($)</span>
                  <input
                    type="number"
                    min={-10000}
                    max={100000}
                    value={rule.flatMarkup}
                    onChange={(e) =>
                      setRule((prev) => ({
                        ...prev,
                        flatMarkup: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
                  />
                </label>
              </>
            ) : (
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-slate-700">
                  Above Highest Slab Multiplier (e.g. above $400)
                </span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  step="0.05"
                  value={rule.aboveMaxMultiplier}
                  onChange={(e) =>
                    setRule((prev) => ({
                      ...prev,
                      aboveMaxMultiplier: Math.max(1, Math.min(10, Number(e.target.value) || 1.7)),
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm tabular-nums"
                />
                <span className="text-[11px] text-slate-400">
                  1.7× matches $400 → $680. Example: $500 cost → ${Math.ceil((500 * (rule.aboveMaxMultiplier || 1.7)) / 10) * 10} before tax.
                </span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap gap-5 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={rule.roundToWhole}
                onChange={(e) => setRule((prev) => ({ ...prev, roundToWhole: e.target.checked }))}
                className="rounded border-slate-300"
              />
              Round final prices to whole dollars ($70, $90, $120)
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={rule.applyTaxToCustomPlatforms}
                onChange={(e) =>
                  setRule((prev) => ({
                    ...prev,
                    applyTaxToCustomPlatforms: e.target.checked,
                  }))
                }
                className="rounded border-slate-300"
              />
              Also add Tax % to custom-rule platforms (keep OFF to leave Linkio unchanged)
            </label>
          </div>
        </div>

        {/* Live Price Preview Calculator */}
        <div className="bg-slate-900 text-white rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Calculator className="w-4 h-4 text-emerald-400" />
              Live Price Calculator
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">Enter Website Cost ($)</span>
              <input
                type="number"
                min={0}
                step="1"
                value={testCost}
                onChange={(e) => setTestCost(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-semibold text-white tabular-nums"
              />
            </label>
          </div>

          <div className="space-y-2 text-xs border-t border-slate-800 pt-3">
            <div className="flex justify-between text-slate-300">
              <span>Rule Match</span>
              <span className="font-medium text-white text-right">{previewBreakdown.sourceLabel}</span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Price Before Tax</span>
              <span className="font-semibold text-white tabular-nums">
                ${previewBreakdown.baseSellPrice}
              </span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Tax ({rule.taxPercent}%)</span>
              <span className="font-semibold text-emerald-300 tabular-nums">
                +${previewBreakdown.taxAmount.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-800">
              <span className="text-sm font-semibold">Final Selling Price</span>
              <span className="text-2xl font-bold text-emerald-400 tabular-nums">
                ${previewBreakdown.finalPrice}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 text-right tabular-nums">
              ≈ €{Math.round(previewBreakdown.finalPrice * eurRate)} EUR (for Linkavista / Prensalink)
            </div>
          </div>
        </div>
      </div>

      {/* Editable Tiered Slabs Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Value-Based Price Slabs ({rule.brackets.length})
            </h3>
            <p className="text-xs text-slate-500">
              Every cost between Min and Max gets the exact Target Selling Price (then Tax % is added on top).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetToDefaultSlabs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default Slabs
            </button>
            <button
              type="button"
              onClick={addBracket}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Slab
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">Min Cost ($)</th>
                <th className="px-4 py-2.5">Max Cost ($)</th>
                <th className="px-4 py-2.5">Sell Price Before Tax ($)</th>
                <th className="px-4 py-2.5">Final With {rule.taxPercent}% Tax ($)</th>
                <th className="px-4 py-2.5">≈ EUR</th>
                <th className="px-4 py-2.5 w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rule.brackets.map((b) => {
                const withTax = rule.roundToWhole
                  ? Math.round(b.targetPrice * (1 + (rule.taxPercent || 0) / 100))
                  : Math.round(b.targetPrice * (1 + (rule.taxPercent || 0) / 100) * 100) / 100;
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0}
                        value={b.minCost}
                        onChange={(e) => updateBracket(b.id, 'minCost', e.target.value)}
                        className="w-24 px-2.5 py-1.5 border border-slate-200 rounded text-xs tabular-nums"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0}
                        value={b.maxCost}
                        onChange={(e) => updateBracket(b.id, 'maxCost', e.target.value)}
                        className="w-24 px-2.5 py-1.5 border border-slate-200 rounded text-xs tabular-nums"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={1}
                        value={b.targetPrice}
                        onChange={(e) => updateBracket(b.id, 'targetPrice', e.target.value)}
                        className="w-28 px-2.5 py-1.5 border border-slate-200 rounded text-xs font-semibold tabular-nums"
                      />
                    </td>
                    <td className="px-4 py-2 font-semibold text-emerald-700 tabular-nums">
                      ${withTax}
                    </td>
                    <td className="px-4 py-2 text-slate-500 tabular-nums">
                      €{Math.round(withTax * eurRate)}
                    </td>
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        onClick={() => removeBracket(b.id)}
                        disabled={rule.brackets.length <= 1}
                        aria-label="Delete slab"
                        className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Quick Reference Row */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap gap-2 items-center">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Quick Check:</span>
          {SAMPLE_COSTS.slice(0, 10).map((c) => {
            const p = computePriceBreakdown(
              c,
              { pricingSource: 'global', priceMarkupPercent: 0, priceFlatMarkup: 0 },
              rule
            );
            return (
              <span
                key={c}
                className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] text-slate-700 tabular-nums"
              >
                ${c} → <strong>${p.finalPrice}</strong>
              </span>
            );
          })}
        </div>
      </div>

      {/* Platform Assignment Table (Protects Linkio & Existing Rules!) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Which Platforms Use Global Rules ({globalCount}/{platforms.length})
              </h3>
              <p className="text-xs text-slate-500">
                Platforms set to <strong>Custom Platform Rule</strong> keep their exact existing margin (Linkio &amp; GuestPostNow remain untouched unless you switch them).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleApplyGlobalToAll(false)}
              disabled={bulkApplying || platforms.length === 0}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
            >
              Apply Global to All (Keep Linkio Safe)
            </button>
            <button
              type="button"
              onClick={() => {
                const def = createDefaultGlobalPricingRule();
                setRule(def);
              }}
              className="hidden"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-5 py-2.5">Platform</th>
                <th className="px-5 py-2.5">Active Rule</th>
                <th className="px-5 py-2.5">Custom Margin Backup</th>
                <th className="px-5 py-2.5">Sample $45 Cost</th>
                <th className="px-5 py-2.5 text-right">Switch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {platforms.map((p) => {
                const isGlobal = p.pricingSource === 'global';
                const sample = computePriceBreakdown(45, p, rule);
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-semibold text-slate-900">{p.name}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded font-medium text-[11px] ${
                          isGlobal
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {isGlobal
                          ? rule.mode === 'tiered'
                            ? 'Global Slabs'
                            : `Global +${rule.marginPercent}%`
                          : 'Custom Platform Rule'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-500 tabular-nums">
                      +{p.priceMarkupPercent}%{p.priceFlatMarkup ? ` / +$${p.priceFlatMarkup}` : ''}
                    </td>
                    <td className="px-5 py-3 font-semibold text-emerald-700 tabular-nums">
                      ${sample.finalPrice}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        disabled={togglingId === p.id}
                        onClick={() => void handleTogglePlatform(p)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${
                          isGlobal
                            ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            : 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                        }`}
                      >
                        {togglingId === p.id
                          ? 'Updating...'
                          : isGlobal
                            ? 'Keep Custom'
                            : 'Use Global Rules'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
