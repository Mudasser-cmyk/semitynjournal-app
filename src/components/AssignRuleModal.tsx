import {
  BadgeDollarSign,
  Calculator,
  CheckCircle2,
  Percent,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  GlobalPricingRule,
  PlatformConfig,
  PlatformCustomPricingRule,
  PricingBracket,
} from '../types';
import {
  computePriceBreakdown,
  createDefaultCustomPricingRule,
  sanitizeCustomPricingRule,
  sanitizePricingRule,
} from '../utils/pricingRules';

interface AssignRuleModalProps {
  open: boolean;
  platforms: PlatformConfig[];
  initialPlatformId?: string;
  globalRule?: GlobalPricingRule;
  eurRate?: number;
  onClose: () => void;
  onSaveAssignment: (
    platformId: string,
    assignment: {
      taxPercent?: number;
      customPricingRule?: PlatformCustomPricingRule;
    }
  ) => Promise<void>;
}

export function AssignRuleModal({
  open,
  platforms,
  initialPlatformId,
  globalRule,
  eurRate = 0.92,
  onClose,
  onSaveAssignment,
}: AssignRuleModalProps) {
  const safeGlobal = useMemo(() => sanitizePricingRule(globalRule), [globalRule]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [taxInput, setTaxInput] = useState<string>('');
  const [useCustom, setUseCustom] = useState<boolean>(false);
  const [customRule, setCustomRule] = useState<PlatformCustomPricingRule>(() =>
    createDefaultCustomPricingRule(safeGlobal)
  );
  const [previewCost, setPreviewCost] = useState<string>('45');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedPlatform = useMemo(
    () => platforms.find((p) => p.id === selectedId) || null,
    [platforms, selectedId]
  );

  function hydrateFromPlatform(plat: PlatformConfig | null) {
    if (!plat) return;
    setTaxInput(typeof plat.taxPercent === 'number' ? String(plat.taxPercent) : '');
    const existingCustom = plat.customPricingRule;
    setUseCustom(Boolean(existingCustom?.enabled));
    setCustomRule(
      existingCustom
        ? sanitizeCustomPricingRule(existingCustom, safeGlobal)
        : createDefaultCustomPricingRule(safeGlobal)
    );
    setError('');
  }

  useEffect(() => {
    if (!open) return;
    const targetId =
      (initialPlatformId && platforms.some((p) => p.id === initialPlatformId)
        ? initialPlatformId
        : platforms[0]?.id) || '';
    setSelectedId(targetId);
    hydrateFromPlatform(platforms.find((p) => p.id === targetId) || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPlatformId]);

  function handlePlatformChange(nextId: string) {
    setSelectedId(nextId);
    hydrateFromPlatform(platforms.find((p) => p.id === nextId) || null);
  }

  const parsedTax =
    taxInput.trim() === '' ? undefined : Math.max(0, Math.min(100, Number(taxInput) || 0));

  const preview = useMemo(() => {
    const costNum = Math.max(0, Number(previewCost) || 0);
    return computePriceBreakdown(
      costNum,
      {
        taxPercent: parsedTax,
        customPricingRule: { ...customRule, enabled: useCustom },
        priceMarkupPercent: 0,
        priceFlatMarkup: 0,
      },
      safeGlobal
    );
  }, [previewCost, parsedTax, customRule, useCustom, safeGlobal]);

  function updateBracket(id: string, field: keyof Omit<PricingBracket, 'id'>, rawVal: string) {
    const val = Math.max(0, Number(rawVal) || 0);
    setCustomRule((prev) => ({
      ...prev,
      brackets: (prev.brackets || []).map((b) => (b.id === id ? { ...b, [field]: val } : b)),
    }));
  }

  function addBracket() {
    setCustomRule((prev) => {
      const current = prev.brackets || [];
      const sorted = [...current].sort((a, b) => a.maxCost - b.maxCost);
      const last = sorted[sorted.length - 1];
      const nextMin = last ? last.maxCost : 0;
      const nextMax = nextMin + 100;
      const nextTarget =
        Math.ceil((nextMax * (prev.aboveMaxMultiplier || safeGlobal.aboveMaxMultiplier || 1.7)) / 10) *
        10;
      return {
        ...prev,
        brackets: [
          ...current,
          {
            id: `cb_${Date.now().toString(36)}`,
            minCost: nextMin,
            maxCost: nextMax,
            targetPrice: nextTarget,
          },
        ],
      };
    });
  }

  function removeBracket(id: string) {
    setCustomRule((prev) => {
      const current = prev.brackets || [];
      if (current.length <= 1) return prev;
      return { ...prev, brackets: current.filter((b) => b.id !== id) };
    });
  }

  async function handleSave() {
    if (!selectedPlatform) return;
    setSaving(true);
    setError('');
    try {
      await onSaveAssignment(selectedPlatform.id, {
        taxPercent: parsedTax,
        customPricingRule: {
          ...sanitizeCustomPricingRule(customRule, safeGlobal),
          enabled: useCustom,
        },
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save platform rule assignment.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetToGeneral() {
    if (!selectedPlatform) return;
    setSaving(true);
    setError('');
    try {
      await onSaveAssignment(selectedPlatform.id, {
        taxPercent: parsedTax,
        customPricingRule: {
          ...sanitizeCustomPricingRule(customRule, safeGlobal),
          enabled: false,
        },
      });
      setUseCustom(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset platform rule.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Assign Rule to Platform</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              By default, all platforms follow <strong>General Pricing Rules</strong>. Set each platform&apos;s own <strong>Tax %</strong> or assign a custom rule only if needed.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Platform Picker + Tax % */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Select Platform</span>
              <select
                value={selectedId}
                onChange={(e) => handlePlatformChange(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white font-medium"
              >
                {platforms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.customPricingRule?.enabled ? ' (Custom Rule Assigned)' : ' (General Rules)'}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Platform Tax / Fee (%)
              </span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={taxInput}
                onChange={(e) => setTaxInput(e.target.value)}
                placeholder={`Blank = General (${safeGlobal.taxPercent}%)`}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
              />
              <span className="text-[11px] text-slate-500">
                Leave blank to follow General Tax ({safeGlobal.taxPercent}%), or enter e.g. 0, 10, 21.
              </span>
            </label>
          </div>

          {/* General vs Custom Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setUseCustom(false)}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                !useCustom
                  ? 'border-blue-600 bg-blue-50/70'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <CheckCircle2
                  className={`w-4 h-4 ${!useCustom ? 'text-blue-700' : 'text-slate-300'}`}
                />
                Use General Pricing Rules (Default)
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                {safeGlobal.mode === 'tiered'
                  ? 'Follows General Value Slabs + this platform Tax %.'
                  : `Follows General +${safeGlobal.marginPercent}% margin + this platform Tax %.`}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setUseCustom(true)}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                useCustom
                  ? 'border-amber-600 bg-amber-50/70'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <BadgeDollarSign
                  className={`w-4 h-4 ${useCustom ? 'text-amber-700' : 'text-slate-300'}`}
                />
                Assign Custom Rule (This Platform Only)
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Override General Pricing Rules for {selectedPlatform?.name || 'this platform'} only.
              </p>
            </button>
          </div>

          {/* Custom Rule Details */}
          {useCustom && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCustomRule((prev) => ({ ...prev, mode: 'margin' }))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    customRule.mode === 'margin'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  <Percent className="w-3.5 h-3.5" />
                  Custom Margin %
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCustomRule((prev) => ({
                      ...prev,
                      mode: 'tiered',
                      brackets:
                        prev.brackets && prev.brackets.length > 0
                          ? prev.brackets
                          : safeGlobal.brackets.map((b) => ({ ...b })),
                    }))
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    customRule.mode === 'tiered'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  <BadgeDollarSign className="w-3.5 h-3.5" />
                  Custom Value Slabs
                </button>
              </div>

              {customRule.mode === 'margin' ? (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs font-medium text-slate-700">
                    <span>Custom Markup (%)</span>
                    <input
                      type="number"
                      min={-90}
                      max={1000}
                      value={customRule.marginPercent}
                      onChange={(e) =>
                        setCustomRule((prev) => ({
                          ...prev,
                          marginPercent: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-slate-700">
                    <span>Flat Fee (+$)</span>
                    <input
                      type="number"
                      min={-10000}
                      max={100000}
                      value={customRule.flatMarkup}
                      onChange={(e) =>
                        setCustomRule((prev) => ({
                          ...prev,
                          flatMarkup: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-mono tabular-nums"
                    />
                  </label>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700">
                      Custom Cost-to-Price Slabs ({(customRule.brackets || []).length})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCustomRule((prev) => ({
                            ...prev,
                            aboveMaxMultiplier: safeGlobal.aboveMaxMultiplier,
                            brackets: safeGlobal.brackets.map((b) => ({ ...b })),
                          }))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Copy General Slabs
                      </button>
                      <button
                        type="button"
                        onClick={addBracket}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
                      >
                        <Plus className="w-3 h-3" />
                        Add Slab
                      </button>
                    </div>
                  </div>
                  <div className="max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-3 py-1.5">Min ($)</th>
                          <th className="px-3 py-1.5">Max ($)</th>
                          <th className="px-3 py-1.5">Sell Price ($)</th>
                          <th className="px-3 py-1.5 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(customRule.brackets || []).map((b) => (
                          <tr key={b.id}>
                            <td className="px-3 py-1.5">
                              <input
                                type="number"
                                min={0}
                                value={b.minCost}
                                onChange={(e) => updateBracket(b.id, 'minCost', e.target.value)}
                                className="w-20 px-2 py-1 border border-slate-200 rounded text-xs tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-1.5">
                              <input
                                type="number"
                                min={0}
                                value={b.maxCost}
                                onChange={(e) => updateBracket(b.id, 'maxCost', e.target.value)}
                                className="w-20 px-2 py-1 border border-slate-200 rounded text-xs tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-1.5">
                              <input
                                type="number"
                                min={1}
                                value={b.targetPrice}
                                onChange={(e) => updateBracket(b.id, 'targetPrice', e.target.value)}
                                className="w-24 px-2 py-1 border border-slate-200 rounded text-xs font-semibold tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-1.5">
                              <button
                                type="button"
                                onClick={() => removeBracket(b.id)}
                                disabled={(customRule.brackets || []).length <= 1}
                                className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                                aria-label="Remove slab"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Live Price Preview */}
          <div className="bg-slate-900 text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Calculator className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-300">Test Site Cost ($)</div>
                <input
                  type="number"
                  min={0}
                  value={previewCost}
                  onChange={(e) => setPreviewCost(e.target.value)}
                  className="mt-1 w-24 px-2.5 py-1 bg-slate-800 border border-slate-700 rounded text-sm font-semibold tabular-nums text-white"
                />
              </div>
            </div>
            <div className="text-right space-y-0.5 text-xs">
              <div className="text-slate-300">
                Base: <strong className="text-white tabular-nums">${preview.baseSellPrice}</strong>{' '}
                · Tax ({preview.taxPercent}%):{' '}
                <strong className="text-emerald-300 tabular-nums">
                  +${preview.taxAmount.toFixed(2)}
                </strong>
              </div>
              <div className="text-lg font-bold text-emerald-400 tabular-nums">
                Final: ${preview.finalPrice}{' '}
                <span className="text-xs font-normal text-slate-400">
                  (≈ €{Math.round(preview.finalPrice * eurRate)})
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          {selectedPlatform?.customPricingRule?.enabled ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleResetToGeneral()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to General Rules
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">
              Currently following General Pricing Rules.
            </span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || !selectedPlatform}
              onClick={() => void handleSave()}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Assignment'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
