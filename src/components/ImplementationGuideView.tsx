import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { IMPLEMENTATION_PHASES, PILOT_CHECKLIST } from '../data/implementationGuide';
import { InlineCodeText } from './InlineCodeText';

const STORAGE_KEY = 'cen_auth_gateway_pilot_checks_v1';

export function ImplementationGuideView() {
  const [checkedIds, setCheckedIds] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return ['chk-inventory'];
  });

  const [copiedPhaseId, setCopiedPhaseId] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(checkedIds));
    } catch {
      // ignore storage errors
    }
  }, [checkedIds]);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const copyCommand = async (phaseId: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
    } catch {
      // ignore clipboard errors in restricted environments
    }
    setCopiedPhaseId(phaseId);
    window.setTimeout(() => setCopiedPhaseId(null), 1600);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1 max-w-3xl">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Step-by-Step Implementation Roadmap & Pilot Checklist
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Six incremental build phases taking <code className="text-xs font-mono">cen-auth-gateway</code>{' '}
          from legacy <code className="text-xs font-mono">access-token</code> inventory to production
          Envoy Gateway + Spring Security 7 STS + OPA UDS cutover.
        </p>
      </div>

      {/* 6 Implementation Phases */}
      <section className="space-y-4">
        {IMPLEMENTATION_PHASES.map((phase) => (
          <article
            key={phase.id}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {phase.phaseNumber}. <InlineCodeText text={phase.title} subtle />
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                Estimated: {phase.duration}
              </span>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              <InlineCodeText text={phase.goal} />
            </p>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-slate-100">
              <div className="lg:col-span-7 space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">Key Deliverables</h3>
                <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
                  {phase.deliverables.map((item) => (
                    <li key={item}>
                      · <InlineCodeText text={item} />
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-5 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Verification Command
                    </span>
                    <button
                      type="button"
                      onClick={() => copyCommand(phase.id, phase.commandSnippet)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      {copiedPhaseId === phase.id ? (
                        <>
                          <Check className="w-3 h-3" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="text-xs font-mono bg-slate-950 text-slate-100 rounded-md p-3 overflow-x-auto">
                    {phase.commandSnippet}
                  </pre>
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs text-amber-950 leading-relaxed">
                  <strong className="font-semibold">Production Pitfall Guard:</strong>{' '}
                  <InlineCodeText text={phase.pitfallGuard} />
                </div>
              </div>
            </div>
          </article>
        ))}
      </section>

      {/* Interactive Pilot Validation Checklist */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Reversibility & Pilot Validation Checklist
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track sign-off gates before routing production tenants through the split-plane gateway.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums font-semibold text-slate-900">
            {checkedIds.length} / {PILOT_CHECKLIST.length} gates verified
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {PILOT_CHECKLIST.map((item) => {
            const isChecked = checkedIds.includes(item.id);
            return (
              <label
                key={item.id}
                className="flex items-start gap-3 py-3.5 cursor-pointer hover:bg-slate-50 px-2 rounded-md transition-colors"
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleCheck(item.id)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <div className="space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        isChecked ? 'line-through text-slate-400' : 'text-slate-900'
                      }`}
                    >
                      <InlineCodeText text={item.title} subtle />
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500 font-medium">{item.category}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    <InlineCodeText text={item.detail} />
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Acceptance: <InlineCodeText text={item.acceptanceCriteria} />
                  </p>
                </div>
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
}
