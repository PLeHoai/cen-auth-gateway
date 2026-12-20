import { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import {
  DEFERRED_STRATEGIES,
  IMPLEMENTED_STRATEGIES_SUMMARY,
  type BacklogStatus,
  type TargetPlane,
} from '../data/deferredStrategies';
import { InlineCodeText } from './InlineCodeText';

interface AuthBacklogVisualizerProps {
  onOpenScopeDoc: () => void;
}

type PlaneFilter = 'All' | TargetPlane;

const PLANE_FILTERS: PlaneFilter[] = [
  'All',
  'Envoy Edge',
  'Spring STS',
  'Policy / PDP',
  'Deprecated',
];

function statusTextClass(status: BacklogStatus): string {
  switch (status) {
    case 'Deferred':
      return 'text-amber-700 font-semibold';
    case 'Simulated Only':
      return 'text-blue-700 font-semibold';
    case 'Excluded':
      return 'text-red-700 font-semibold';
  }
}

export function AuthBacklogVisualizer({ onOpenScopeDoc }: AuthBacklogVisualizerProps) {
  const [planeFilter, setPlaneFilter] = useState<PlaneFilter>('All');

  const visibleBacklog = useMemo(() => {
    if (planeFilter === 'All') return DEFERRED_STRATEGIES;
    return DEFERRED_STRATEGIES.filter((item) => item.targetPlane === planeFilter);
  }, [planeFilter]);

  const counts = useMemo(() => {
    const deferred = DEFERRED_STRATEGIES.filter((s) => s.status === 'Deferred').length;
    const simulatedOnly = DEFERRED_STRATEGIES.filter((s) => s.status === 'Simulated Only').length;
    const excluded = DEFERRED_STRATEGIES.filter((s) => s.status === 'Excluded').length;
    return {
      implemented: IMPLEMENTED_STRATEGIES_SUMMARY.length,
      deferred,
      simulatedOnly,
      excluded,
    };
  }, []);

  const lanes: Array<{
    plane: 'Envoy Edge' | 'Spring STS' | 'Policy / PDP';
    subtitle: string;
  }> = [
    { plane: 'Envoy Edge', subtitle: 'C++ Gateway API Perimeter' },
    { plane: 'Spring STS', subtitle: 'ext_authz gRPC & Security 7' },
    { plane: 'Policy / PDP', subtitle: 'Sidecar & Authorization Engine' },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">
            Reference Auth Strategy Coverage & Not-Included Backlog
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {counts.implemented} Implemented in baseline · {counts.deferred} Deferred to backlog ·{' '}
            {counts.simulatedOnly} Simulated only · {counts.excluded} Intentionally excluded
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenScopeDoc}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5" />
          Open docs/auth-strategies-scope-and-backlog.md
        </button>
      </div>

      {/* Visual Split-Plane Coverage Map */}
      <div className="p-5 border-b border-slate-200 bg-slate-50/60">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {lanes.map((lane) => {
            const implementedInLane = IMPLEMENTED_STRATEGIES_SUMMARY.filter(
              (s) => s.plane === lane.plane
            );
            const backlogInLane = DEFERRED_STRATEGIES.filter(
              (s) => s.targetPlane === lane.plane
            );
            return (
              <div
                key={lane.plane}
                className="bg-white border border-slate-200 rounded-md p-4 space-y-3"
              >
                <div className="pb-2 border-b border-slate-100">
                  <div className="text-xs font-semibold text-slate-900">{lane.plane}</div>
                  <div className="text-[11px] text-slate-500">{lane.subtitle}</div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-emerald-700">
                    Included ({implementedInLane.length})
                  </div>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {implementedInLane.map((item) => (
                      <li key={item.name} className="leading-snug">
                        · <InlineCodeText text={item.name} />
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-amber-700">
                    Not Included Yet ({backlogInLane.length})
                  </div>
                  <ul className="space-y-1 text-xs text-slate-600">
                    {backlogInLane.map((item) => (
                      <li key={item.id} className="leading-snug">
                        · {item.name}{' '}
                        <span className="text-[11px] text-slate-400">
                          ({item.status})
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filter Bar + Detailed Backlog Notes Table */}
      <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold text-slate-700">
          Not-Included Strategies Documentation ({visibleBacklog.length})
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {PLANE_FILTERS.map((plane) => (
            <button
              key={plane}
              type="button"
              onClick={() => setPlaneFilter(plane)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                planeFilter === plane
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              {plane}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <th className="py-2.5 px-4 font-semibold min-w-[200px]">Strategy & Spec</th>
              <th className="py-2.5 px-4 font-semibold min-w-[120px]">Status · Plane</th>
              <th className="py-2.5 px-4 font-semibold min-w-[220px]">Why Not Included Yet</th>
              <th className="py-2.5 px-4 font-semibold min-w-[220px]">Future Extension Hook</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleBacklog.map((item) => (
              <tr key={item.id} className="hover:bg-slate-50">
                <td className="py-3 px-4 align-top">
                  <div className="font-semibold text-slate-900">{item.name}</div>
                  <div className="text-slate-500 mt-0.5">
                    <InlineCodeText text={item.rfcOrStandard} />
                  </div>
                </td>
                <td className="py-3 px-4 align-top space-y-0.5">
                  <div className={statusTextClass(item.status)}>{item.status}</div>
                  <div className="text-slate-500">{item.targetPlane}</div>
                </td>
                <td className="py-3 px-4 align-top text-slate-700 leading-relaxed">
                  <InlineCodeText text={item.reasonNotIncluded} />
                </td>
                <td className="py-3 px-4 align-top text-slate-700 leading-relaxed">
                  <InlineCodeText text={item.futureExtensionPoint} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
