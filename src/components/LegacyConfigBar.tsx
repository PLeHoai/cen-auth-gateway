import { RotateCcw } from 'lucide-react';
import {
  DEFAULT_LEGACY_TOKEN_CONFIG,
  FALLBACK_SOURCE_META,
  isValidLegacyTokenFieldName,
} from '../engine/gatewaySimulator';
import type { LegacyTokenConfig, LegacyTokenFallbackSource } from '../engine/types';

interface LegacyConfigBarProps {
  config: LegacyTokenConfig;
  onChange: (next: LegacyTokenConfig) => void;
  compact?: boolean;
}

const FALLBACK_OPTIONS: LegacyTokenFallbackSource[] = [
  'both',
  'authorization-bearer',
  'header',
  'none',
];

export function LegacyConfigBar({
  config,
  onChange,
  compact = false,
}: LegacyConfigBarProps) {
  const isFieldValid = isValidLegacyTokenFieldName(config.fieldName);
  const isModified =
    config.fieldName !== DEFAULT_LEGACY_TOKEN_CONFIG.fieldName ||
    config.fallbackSource !== DEFAULT_LEGACY_TOKEN_CONFIG.fallbackSource;
  const fallbackMeta = FALLBACK_SOURCE_META[config.fallbackSource];

  return (
    <section
      aria-label="Legacy token environment configuration"
      className={`bg-white border border-slate-200 rounded-lg ${compact ? 'p-4' : 'p-4 lg:p-5'} space-y-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h2 className="text-xs font-semibold text-slate-900">
            Legacy Token Environment Configuration
          </h2>
          <p className="text-[11px] text-slate-500">
            Cookie primary · Fallback precedence: <span className="text-slate-700 font-medium">{fallbackMeta.description}</span>
          </p>
        </div>
        {isModified && (
          <button
            type="button"
            onClick={() => onChange(DEFAULT_LEGACY_TOKEN_CONFIG)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Defaults
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label
            htmlFor={compact ? 'legacy-field-name-compact' : 'legacy-field-name'}
            className="block text-[11px] font-mono font-medium text-slate-700"
          >
            LEGACY_ACCESS_TOKEN_FIELD_NAME
          </label>
          <input
            id={compact ? 'legacy-field-name-compact' : 'legacy-field-name'}
            type="text"
            value={config.fieldName}
            onChange={(e) => onChange({ ...config, fieldName: e.target.value })}
            placeholder="access-token"
            aria-invalid={!isFieldValid}
            className={`w-full px-3 py-2 text-xs font-mono bg-white border rounded-md focus:outline-none focus:ring-2 ${
              isFieldValid
                ? 'border-slate-300 focus:ring-blue-600'
                : 'border-red-400 focus:ring-red-500'
            }`}
          />
          {!isFieldValid && (
            <p className="text-[11px] text-red-700">
              Use valid cookie/header token characters (letters, digits, <code className="font-mono">-</code>, <code className="font-mono">_</code>, <code className="font-mono">.</code>). Defaulting simulations to <code className="font-mono">access-token</code> until valid.
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label
            htmlFor={compact ? 'legacy-fallback-compact' : 'legacy-fallback-source'}
            className="block text-[11px] font-mono font-medium text-slate-700"
          >
            LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE
          </label>
          <select
            id={compact ? 'legacy-fallback-compact' : 'legacy-fallback-source'}
            value={config.fallbackSource}
            onChange={(e) =>
              onChange({
                ...config,
                fallbackSource: e.target.value as LegacyTokenFallbackSource,
              })
            }
            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {FALLBACK_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {FALLBACK_SOURCE_META[option].envValue} — {FALLBACK_SOURCE_META[option].label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
