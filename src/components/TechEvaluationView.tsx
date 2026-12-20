import { useMemo, useState } from 'react';
import {
  ARCHITECTURE_VERDICT,
  GATEWAY_CANDIDATES,
  type GatewayCandidate,
} from '../data/techEvaluation';
import { InlineCodeText } from './InlineCodeText';

type RatingFilter = 'All' | GatewayCandidate['fitRating'];

const RATING_FILTERS: RatingFilter[] = [
  'All',
  'Recommended',
  'Viable Alternative',
  'Baseline',
  'Avoid (Paywall / Risk)',
];

function ratingTextColor(rating: GatewayCandidate['fitRating']): string {
  switch (rating) {
    case 'Recommended':
      return 'text-emerald-700 font-semibold';
    case 'Viable Alternative':
      return 'text-blue-700 font-semibold';
    case 'Baseline':
      return 'text-amber-700 font-semibold';
    case 'Avoid (Paywall / Risk)':
      return 'text-red-700 font-semibold';
  }
}

export function TechEvaluationView() {
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>('All');

  const visibleCandidates = useMemo(() => {
    if (ratingFilter === 'All') return GATEWAY_CANDIDATES;
    return GATEWAY_CANDIDATES.filter((c) => c.fitRating === ratingFilter);
  }, [ratingFilter]);

  return (
    <div className="space-y-6">
      <div className="space-y-1 max-w-3xl">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Technology Selection & Gateway Parity Evaluation
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Architectural estimation derived directly from the <code className="text-xs font-mono">cen-auth-gateway</code>{' '}
          reference analysis—balancing C++ edge throughput, zero commercial paywalls, legacy{' '}
          <code className="text-xs font-mono">access-token</code> mediation, and RFC 8693 / OPA depth.
        </p>
      </div>

      {/* Verdict & Split-Plane Breakdown */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-blue-700">
            Recommended Target Topology · 100% Open-Source Core
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {ARCHITECTURE_VERDICT.headline}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed max-w-4xl">
            <InlineCodeText text={ARCHITECTURE_VERDICT.rationale} />
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          {ARCHITECTURE_VERDICT.layers.map((item) => (
            <div
              key={item.layer}
              className="border border-slate-200 rounded-md p-4 space-y-2"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">{item.layer}</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900">
                <InlineCodeText text={item.choice} subtle />
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                <InlineCodeText text={item.why} />
              </p>
              <p className="text-xs text-slate-700 pt-1.5 border-t border-slate-100 leading-relaxed">
                <strong className="font-semibold text-slate-900">Mitigation:</strong>{' '}
                <InlineCodeText text={item.mitigation} />
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Capability Parity Matrix */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Gateway Capability & Risk Comparison Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare open-source parity across identity, routing, licensing, and latency characteristics.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {RATING_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setRatingFilter(f)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  ratingFilter === f
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4 font-semibold min-w-[190px]">Gateway / Stack</th>
                <th className="py-3 px-4 font-semibold min-w-[140px]">Fit & Licensing</th>
                <th className="py-3 px-4 font-semibold min-w-[170px]">Legacy / Phantom</th>
                <th className="py-3 px-4 font-semibold min-w-[160px]">RFC 8693 & OIDC/BCL</th>
                <th className="py-3 px-4 font-semibold min-w-[160px]">OPA & Performance</th>
                <th className="py-3 px-4 font-semibold min-w-[180px]">Critical Caveat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleCandidates.map((c) => (
                <tr
                  key={c.id}
                  className={
                    c.fitRating === 'Recommended'
                      ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                      : 'hover:bg-slate-50'
                  }
                >
                  <td className="py-3.5 px-4 align-top">
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="text-slate-500 mt-0.5">{c.runtime}</div>
                  </td>
                  <td className="py-3.5 px-4 align-top space-y-1">
                    <div className={ratingTextColor(c.fitRating)}>{c.fitRating}</div>
                    <div className="text-slate-600">{c.licenseRisk}</div>
                  </td>
                  <td className="py-3.5 px-4 align-top text-slate-700 leading-relaxed">
                    <InlineCodeText text={c.legacyAndPhantom} />
                  </td>
                  <td className="py-3.5 px-4 align-top space-y-1 text-slate-700 leading-relaxed">
                    <div>
                      <strong className="text-slate-900">8693:</strong> {c.rfc8693}
                    </div>
                    <div>
                      <strong className="text-slate-900">OIDC:</strong> {c.humanOidcAndBcl}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top space-y-1 text-slate-700 leading-relaxed">
                    <div>{c.opaAndAbac}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {c.performanceProfile} · {c.memoryFootprint}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top text-slate-700 leading-relaxed">
                    {c.keyCaveat}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
