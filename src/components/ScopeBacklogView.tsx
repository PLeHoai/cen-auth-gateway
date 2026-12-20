import { AuthBacklogVisualizer } from './AuthBacklogVisualizer';
import { DEFERRED_STRATEGIES, IMPLEMENTED_STRATEGIES_SUMMARY } from '../data/deferredStrategies';

interface ScopeBacklogViewProps {
  onOpenRepoDoc: () => void;
}

export function ScopeBacklogView({ onOpenRepoDoc }: ScopeBacklogViewProps) {
  const deferredCount = DEFERRED_STRATEGIES.filter((s) => s.status === 'Deferred').length;
  const simulatedOnlyCount = DEFERRED_STRATEGIES.filter(
    (s) => s.status === 'Simulated Only'
  ).length;
  const excludedCount = DEFERRED_STRATEGIES.filter((s) => s.status === 'Excluded').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Auth Strategy Scope & Not-Included Backlog
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Documentation and plane-level visualization of authentication and authorization
            strategies mentioned in the architecture reference that are intentionally deferred,
            simulated only, or excluded from the Phase 1 implementation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums shrink-0">
          <span>
            <strong className="text-emerald-700">{IMPLEMENTED_STRATEGIES_SUMMARY.length}</strong>{' '}
            Included
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-amber-700">{deferredCount}</strong> Deferred
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-blue-700">{simulatedOnlyCount}</strong> Simulated Only
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-red-700">{excludedCount}</strong> Excluded
          </span>
        </div>
      </div>

      <AuthBacklogVisualizer onOpenScopeDoc={onOpenRepoDoc} />
    </div>
  );
}
