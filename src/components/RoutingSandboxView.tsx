import { useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import {
  evaluateSandboxRequest,
  FALLBACK_SOURCE_META,
  getEffectiveLegacyConfig,
  getRoutingRules,
} from '../engine/gatewaySimulator';
import type { FaultMode, LegacyTokenConfig, SandboxRequest } from '../engine/types';
import { InlineCodeText } from './InlineCodeText';
import { LegacyConfigBar } from './LegacyConfigBar';

const SAMPLE_LEGACY_JWT =
  'eyJhbGciOiJSUzI1NiIsImtpZCI6ImxlZ2FjeS1rMSJ9.eyJzdWIiOiJ1c3JfODQyMSIsInRlbmFudCI6ImFjbWUifQ.sig9f2a';

function buildPresets(
  fieldName: string
): Array<{ id: string; label: string; request: SandboxRequest }> {
  return [
    {
      id: 'legacy-cookie-spoof',
      label: `Legacy Cookie (${fieldName}) + Spoof`,
      request: {
        method: 'GET',
        path: '/api/v1/orders/2026',
        legacyCookieHeader: `${fieldName}=${SAMPLE_LEGACY_JWT}; theme=light`,
        accessToken: '',
        authorization: '',
        authVendor: 'legacy-v1',
        sessionCookie: '',
        spoofedTenantId: 'tenant-admin-spoofed',
        targetTenantParam: 'acme',
        faultMode: 'nominal',
      },
    },
    {
      id: 'legacy-bearer-fallback',
      label: 'Legacy Bearer Fallback (v1)',
      request: {
        method: 'GET',
        path: '/api/v1/orders/2026',
        legacyCookieHeader: 'theme=light',
        accessToken: '',
        authorization: `Bearer ${SAMPLE_LEGACY_JWT}`,
        authVendor: 'legacy-v1',
        sessionCookie: '',
        spoofedTenantId: '',
        targetTenantParam: 'acme',
        faultMode: 'nominal',
      },
    },
    {
      id: 'legacy-header-fallback',
      label: `Legacy Header Fallback (${fieldName})`,
      request: {
        method: 'GET',
        path: '/api/v1/orders/2026',
        legacyCookieHeader: 'theme=light',
        accessToken: SAMPLE_LEGACY_JWT,
        authorization: '',
        authVendor: 'legacy-v1',
        sessionCookie: '',
        spoofedTenantId: '',
        targetTenantParam: 'acme',
        faultMode: 'nominal',
      },
    },
    {
      id: 'm2m-fast',
      label: 'M2M Ingestion (Zero-Hop JWKS)',
      request: {
        method: 'POST',
        path: '/api/v2/ingest/events',
        legacyCookieHeader: '',
        accessToken: '',
        authorization:
          'Bearer eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJwYXJ0bmVyLWJvdC03IiwidGVuYW50X2lkIjoiYWNtZSIsInNjb3BlIjoid3JpdGU6cGFydG5lcl9kYXRhIn0.es256sig',
        authVendor: '',
        sessionCookie: '',
        spoofedTenantId: '',
        targetTenantParam: 'acme',
        faultMode: 'nominal',
      },
    },
    {
      id: 'human-bcl',
      label: 'Human BFF (Back-Channel Logout)',
      request: {
        method: 'GET',
        path: '/bff/dashboard/summary',
        legacyCookieHeader: '',
        accessToken: '',
        authorization: '',
        authVendor: '',
        sessionCookie: '__Host-cen_sid=tkt_77a1f8c3.hmac992e',
        spoofedTenantId: '',
        targetTenantParam: 'acme',
        faultMode: 'bcl-revoked',
      },
    },
    {
      id: 'phantom-miss',
      label: 'Phantom Opaque Token (Introspect)',
      request: {
        method: 'GET',
        path: '/api/v2/partner/accounts',
        legacyCookieHeader: '',
        accessToken: '',
        authorization: 'Bearer opa_ref_9b3e11f7c80d4a2291e0',
        authVendor: '',
        sessionCookie: '',
        spoofedTenantId: '',
        targetTenantParam: 'acme',
        faultMode: 'cache-miss',
      },
    },
    {
      id: 'abac-violation',
      label: 'Cross-Tenant OPA Violation',
      request: {
        method: 'DELETE',
        path: '/api/v1/orders/42',
        legacyCookieHeader: `${fieldName}=${SAMPLE_LEGACY_JWT}`,
        accessToken: '',
        authorization: '',
        authVendor: 'legacy-v1',
        sessionCookie: '',
        spoofedTenantId: '',
        targetTenantParam: 'globex',
        faultMode: 'tenant-mismatch',
      },
    },
  ];
}

interface RoutingSandboxViewProps {
  legacyConfig: LegacyTokenConfig;
  onChangeLegacyConfig: (next: LegacyTokenConfig) => void;
}

export function RoutingSandboxView({
  legacyConfig,
  onChangeLegacyConfig,
}: RoutingSandboxViewProps) {
  const effectiveLegacy = useMemo(
    () => getEffectiveLegacyConfig(legacyConfig),
    [legacyConfig]
  );
  const routingRules = useMemo(
    () => getRoutingRules(effectiveLegacy),
    [effectiveLegacy]
  );
  const presets = useMemo(
    () => buildPresets(effectiveLegacy.fieldName),
    [effectiveLegacy.fieldName]
  );

  const [form, setForm] = useState<SandboxRequest>(() => presets[0].request);
  const [evaluatedRequest, setEvaluatedRequest] = useState<SandboxRequest>(
    () => presets[0].request
  );

  const evaluation = useMemo(
    () => evaluateSandboxRequest(evaluatedRequest, effectiveLegacy),
    [evaluatedRequest, effectiveLegacy]
  );

  const fallbackMeta = FALLBACK_SOURCE_META[effectiveLegacy.fallbackSource];

  const applyPreset = (presetReq: SandboxRequest) => {
    setForm(presetReq);
    setEvaluatedRequest(presetReq);
  };

  const handleEvaluate = (e: React.FormEvent) => {
    e.preventDefault();
    setEvaluatedRequest({ ...form });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1 max-w-3xl">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          API Routing Rules & Live Request Sandbox
        </h1>
        <p className="text-sm text-slate-600">
          Inspect Envoy Gateway <code className="text-xs">HTTPRoute</code> isolation rules and test how legacy{' '}
          <code className="text-xs">Cookie[{effectiveLegacy.fieldName}]</code> primary ({fallbackMeta.envValue} fallback), M2M Bearer JWTs, spoofed tenant headers, and OPA policies evaluate.
        </p>
      </div>

      <LegacyConfigBar
        config={legacyConfig}
        onChange={onChangeLegacyConfig}
        compact
      />

      {/* Envoy Routing Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Configured Envoy Gateway HTTPRoute Table
          </h2>
          <span className="text-xs text-slate-500">
            5 isolated routes · ReferenceGrant namespace-scoped
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4 font-semibold">Route & Match</th>
                <th className="py-2.5 px-4 font-semibold">Auth Mode</th>
                <th className="py-2.5 px-4 font-semibold">Envoy Filter Chain</th>
                <th className="py-2.5 px-4 font-semibold">Rate-Limit Partition</th>
                <th className="py-2.5 px-4 font-semibold">Upstream (mTLS)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {routingRules.map((rule) => {
                const isMatched = evaluation.matchedRule.id === rule.id;
                return (
                  <tr
                    key={rule.id}
                    className={isMatched ? 'bg-blue-50/70' : 'hover:bg-slate-50'}
                  >
                    <td className="py-3 px-4 align-top">
                      <div className="font-mono font-semibold text-slate-900">
                        {rule.name}
                        {isMatched && (
                          <span className="ml-2 text-blue-700 font-sans font-semibold">
                            · Matched
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-slate-500 mt-0.5">
                        PathPrefix: {rule.matchPathPrefix}
                        {rule.matchHeader
                          ? ` · ${rule.matchHeader.name}=${rule.matchHeader.value}`
                          : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 align-top text-slate-700">
                      <InlineCodeText text={rule.authMode} />
                    </td>
                    <td className="py-3 px-4 align-top text-slate-600">{rule.envoyFilter}</td>
                    <td className="py-3 px-4 align-top font-mono text-slate-600">
                      {rule.rateLimitKey}
                    </td>
                    <td className="py-3 px-4 align-top font-mono text-slate-900">
                      {rule.targetService}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Request Tester */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleEvaluate}
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Test Request Builder</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose a preset or customize headers to verify route matching and anti-spoofing.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.request)}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="sandbox-method"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Method
              </label>
              <select
                id="sandbox-method"
                value={form.method}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    method: e.target.value as SandboxRequest['method'],
                  }))
                }
                className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="DELETE">DELETE</option>
              </select>
            </div>
            <div className="col-span-2">
              <label
                htmlFor="sandbox-path"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Request Path
              </label>
              <input
                id="sandbox-path"
                type="text"
                value={form.path}
                onChange={(e) => setForm((prev) => ({ ...prev, path: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="sandbox-legacy-cookie"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Legacy <code className="font-mono">Cookie</code> Header (Primary:{' '}
              <code className="font-mono">{effectiveLegacy.fieldName}</code>)
            </label>
            <input
              id="sandbox-legacy-cookie"
              type="text"
              value={form.legacyCookieHeader ?? ''}
              placeholder={`${effectiveLegacy.fieldName}=eyJhbGciOiJSUzI1NiJ9...; theme=light`}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, legacyCookieHeader: e.target.value }))
              }
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="sandbox-access-token"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Fallback Custom Header: <code className="font-mono">{effectiveLegacy.fieldName}</code> (JWT)
            </label>
            <input
              id="sandbox-access-token"
              type="text"
              value={form.accessToken}
              placeholder="eyJhbGciOiJSUzI1NiJ9..."
              onChange={(e) => setForm((prev) => ({ ...prev, accessToken: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="sandbox-authorization"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              <code className="font-mono">Authorization</code> Header (Bearer JWT / Opaque)
            </label>
            <input
              id="sandbox-authorization"
              type="text"
              value={form.authorization}
              placeholder="Bearer eyJ... or Bearer opa_ref_..."
              onChange={(e) => setForm((prev) => ({ ...prev, authorization: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="sandbox-vendor"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                X-Auth-Vendor
              </label>
              <input
                id="sandbox-vendor"
                type="text"
                value={form.authVendor}
                placeholder="legacy-v1"
                onChange={(e) => setForm((prev) => ({ ...prev, authVendor: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="sandbox-cookie"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                BFF Session Cookie
              </label>
              <input
                id="sandbox-cookie"
                type="text"
                value={form.sessionCookie}
                placeholder="__Host-cen_sid=..."
                onChange={(e) => setForm((prev) => ({ ...prev, sessionCookie: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="sandbox-spoof"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Spoofed X-Tenant-Id
              </label>
              <input
                id="sandbox-spoof"
                type="text"
                value={form.spoofedTenantId}
                placeholder="tenant-admin-spoofed"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, spoofedTenantId: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="sandbox-target-tenant"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Target Resource Tenant
              </label>
              <input
                id="sandbox-target-tenant"
                type="text"
                value={form.targetTenantParam}
                placeholder="acme"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, targetTenantParam: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="sandbox-fault"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Injected Condition / Fault
            </label>
            <select
              id="sandbox-fault"
              value={form.faultMode}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, faultMode: e.target.value as FaultMode }))
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="nominal">Nominal (Cache Hit & Healthy)</option>
              <option value="cache-miss">Cold Cache (Remote Verify / Introspect)</option>
              <option value="bcl-revoked">Back-Channel Logout Revoked</option>
              <option value="redis-outage-fail-closed">Redis Outage (Fail-Closed 503)</option>
              <option value="tenant-mismatch">Cross-Tenant ABAC Violation</option>
            </select>
          </div>

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            Evaluate Request Through Gateway
          </button>
        </form>

        {/* Evaluation Output */}
        <div className="xl:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Gateway Evaluation Result
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{evaluation.reason}</p>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div
                  className={`text-sm font-bold ${
                    evaluation.outcome === 'ALLOW' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  HTTP {evaluation.httpStatus} · {evaluation.outcome}
                </div>
                <div className="text-xs text-slate-500">
                  {evaluation.totalLatencyMs.toFixed(1)} ms total
                </div>
              </div>
            </div>

            {/* Stage-by-stage trace */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-700">Pipeline Execution Trace</h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {evaluation.trace.map((item) => (
                  <div
                    key={item.stage}
                    className="p-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900">
                        {item.stage}{' '}
                        <span className="font-normal text-slate-500">· {item.component}</span>
                      </div>
                      <p className="text-slate-600">
                        <InlineCodeText text={item.detail} />
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      <span
                        className={
                          item.result === 'PASS'
                            ? 'text-emerald-700 font-semibold'
                            : item.result === 'WARN'
                              ? 'text-amber-700 font-semibold'
                              : 'text-red-700 font-semibold'
                        }
                      >
                        {item.result}
                      </span>
                      <span className="text-slate-500">{item.latencyMs.toFixed(1)} ms</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Upstream payload & trust headers */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-700">
                    Injected Upstream Headers
                  </h3>
                  {Object.keys(evaluation.injectedTrustHeaders).length > 0 ? (
                    <pre className="text-xs font-mono bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto text-slate-800">
                      {Object.entries(evaluation.sanitizedHeaders)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join('\n')}
                    </pre>
                  ) : (
                    <div className="text-xs bg-red-50 border border-red-200 text-red-800 rounded-md p-3">
                      No headers injected — request terminated at gateway.
                    </div>
                  )}
                </div>

                {evaluation.strippedSpoofedHeaders.length > 0 && (
                  <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                    <span className="font-semibold text-red-700">Scrubbed before upstream:</span>{' '}
                    <span className="font-mono">
                      {evaluation.strippedSpoofedHeaders.join(', ')}
                    </span>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-700">
                  Gateway / Upstream Response JSON
                </h3>
                <pre className="text-xs font-mono bg-slate-900 text-slate-100 rounded-md p-3 overflow-x-auto">
                  {JSON.stringify(evaluation.upstreamResponse, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
