import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import {
  ACTORS,
  FAULT_LABELS,
  getStrategies,
  simulateStrategyFlow,
} from '../engine/gatewaySimulator';
import type {
  ActorId,
  AuthStrategyId,
  FaultMode,
  LegacyTokenConfig,
} from '../engine/types';
import { FlowTopologySvg } from './FlowTopologySvg';
import { InlineCodeText } from './InlineCodeText';
import { LegacyConfigBar } from './LegacyConfigBar';

interface SequenceDiagramViewProps {
  legacyConfig: LegacyTokenConfig;
  onChangeLegacyConfig: (next: LegacyTokenConfig) => void;
}

export function SequenceDiagramView({
  legacyConfig,
  onChangeLegacyConfig,
}: SequenceDiagramViewProps) {
  const [strategyId, setStrategyId] = useState<AuthStrategyId>('legacy-access-token');
  const [faultMode, setFaultMode] = useState<FaultMode>('nominal');
  const [activeStepIndex, setActiveStepIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const strategies = useMemo(() => getStrategies(legacyConfig), [legacyConfig]);

  const strategy = useMemo(
    () => strategies.find((s) => s.id === strategyId) ?? strategies[0],
    [strategies, strategyId]
  );

  // Ensure faultMode stays valid when switching strategies
  const effectiveFault: FaultMode = strategy.supportedFaults.includes(faultMode)
    ? faultMode
    : 'nominal';

  const simulation = useMemo(
    () => simulateStrategyFlow(strategyId, effectiveFault, legacyConfig),
    [strategyId, effectiveFault, legacyConfig]
  );

  const safeStepIndex = Math.min(activeStepIndex, simulation.steps.length - 1);
  const activeStep = simulation.steps[safeStepIndex];

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setActiveStepIndex((prev) => {
        if (prev >= simulation.steps.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1100);
    return () => window.clearInterval(timer);
  }, [isPlaying, simulation.steps.length]);

  const handleSelectStrategy = (id: AuthStrategyId) => {
    setStrategyId(id);
    setFaultMode('nominal');
    setActiveStepIndex(0);
    setIsPlaying(false);
  };

  const handleSelectFault = (mode: FaultMode) => {
    setFaultMode(mode);
    setActiveStepIndex(0);
    setIsPlaying(false);
  };

  const handlePlayToggle = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (safeStepIndex >= simulation.steps.length - 1) {
      setActiveStepIndex(0);
    }
    setIsPlaying(true);
  };

  // Ordered participating actors for clean sequence lifelines
  const participatingActors = useMemo(() => {
    const order: ActorId[] = [
      'client',
      'envoy',
      'spring-sts',
      'redis',
      'legacy-api',
      'opa-uds',
      'upstream',
    ];
    const used = new Set<ActorId>();
    for (const s of simulation.steps) {
      used.add(s.from);
      used.add(s.to);
    }
    return order.filter((a) => used.has(a));
  }, [simulation.steps]);

  const colSpacing = 172;
  const svgWidth = Math.max(760, participatingActors.length * colSpacing + 40);
  const rowHeight = 64;
  const topOffset = 68;
  const svgHeight = topOffset + simulation.steps.length * rowHeight + 36;

  const xForActor = (actor: ActorId) => {
    const idx = participatingActors.indexOf(actor);
    return 96 + Math.max(0, idx) * colSpacing;
  };

  return (
    <div className="space-y-6">
      {/* Header & Strategy Switcher */}
      <section className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              <InlineCodeText text={strategy.title} subtle />
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              <InlineCodeText text={strategy.summary} />
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0 tabular-nums">
            <span>
              Decision:{' '}
              <strong
                className={
                  simulation.outcome === 'ALLOW' ? 'text-emerald-700' : 'text-red-700'
                }
              >
                {simulation.httpStatus} {simulation.outcome}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Total Latency:{' '}
              <strong className="font-mono text-slate-900">
                {simulation.totalLatencyMs.toFixed(1)} ms
              </strong>
            </span>
          </div>
        </div>

        {/* Strategy Tabs */}
        <div
          role="tablist"
          aria-label="Authentication strategies"
          className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 border border-slate-200 rounded-lg"
        >
          {strategies.map((item) => {
            const active = item.id === strategyId;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectStrategy(item.id)}
                className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Scenario / Fault Controls + Playback Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">Scenario:</span>
            {strategy.supportedFaults.map((mode) => {
              const active = effectiveFault === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleSelectFault(mode)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {FAULT_LABELS[mode].label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePlayToggle}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause Flow' : 'Play Sequence'}
            </button>
            <button
              type="button"
              aria-label="Previous step"
              disabled={safeStepIndex === 0}
              onClick={() => {
                setIsPlaying(false);
                setActiveStepIndex((prev) => Math.max(0, prev - 1));
              }}
              className="p-1.5 text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono tabular-nums text-slate-600 px-1 whitespace-nowrap">
              {safeStepIndex + 1} / {simulation.steps.length}
            </span>
            <button
              type="button"
              aria-label="Next step"
              disabled={safeStepIndex >= simulation.steps.length - 1}
              onClick={() => {
                setIsPlaying(false);
                setActiveStepIndex((prev) => Math.min(simulation.steps.length - 1, prev + 1));
              }}
              className="p-1.5 text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Reset sequence to step 1"
              onClick={() => {
                setIsPlaying(false);
                setActiveStepIndex(0);
              }}
              className="p-1.5 text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(strategyId === 'legacy-access-token' || strategyId === 'opa-abac-uds') && (
          <LegacyConfigBar
            config={legacyConfig}
            onChange={onChangeLegacyConfig}
            compact
          />
        )}
      </section>

      {/* Split-Plane Topology Map */}
      <FlowTopologySvg
        steps={simulation.steps}
        activeStepIndex={safeStepIndex}
        outcome={simulation.outcome}
      />

      {/* Interactive SVG Sequence Diagram + Active Step Detail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg p-4 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Interactive Sequence Diagram
              </h2>
              <p className="text-xs text-slate-500">
                Click any message arrow to inspect headers, protocol hop, and failure handling.
              </p>
            </div>
            <div className="text-xs text-slate-500 font-mono">
              {simulation.routeMatched}
            </div>
          </div>

          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto min-w-[680px]"
            role="img"
            aria-label={`Sequence diagram for ${strategy.shortLabel} under ${FAULT_LABELS[effectiveFault].label}`}
          >
            <defs>
              <marker
                id="seq-arrow-blue"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#1D4ED8" />
              </marker>
              <marker
                id="seq-arrow-red"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#DC2626" />
              </marker>
              <marker
                id="seq-arrow-amber"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#D97706" />
              </marker>
              <marker
                id="seq-arrow-slate"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#64748B" />
              </marker>
            </defs>

            {/* Lifelines */}
            {participatingActors.map((actorId) => {
              const x = xForActor(actorId);
              const meta = ACTORS[actorId];
              return (
                <g key={actorId}>
                  <rect
                    x={x - 74}
                    y={10}
                    width={148}
                    height={42}
                    rx="6"
                    fill="#F8FAFC"
                    stroke="#CBD5E1"
                  />
                  <text
                    x={x}
                    y={28}
                    textAnchor="middle"
                    fontSize="11.5"
                    fontWeight="600"
                    fill="#0F172A"
                  >
                    {meta.label}
                  </text>
                  <text
                    x={x}
                    y={43}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill="#64748B"
                  >
                    {meta.sublabel.split('·')[0].trim()}
                  </text>
                  <line
                    x1={x}
                    y1={52}
                    x2={x}
                    y2={svgHeight - 14}
                    stroke="#E2E8F0"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                </g>
              );
            })}

            {/* Sequence steps */}
            {simulation.steps.map((step, idx) => {
              const y = topOffset + idx * rowHeight + 28;
              const x1 = xForActor(step.from);
              const x2 = xForActor(step.to);
              const isSelected = idx === safeStepIndex;
              const isSelf = step.from === step.to;

              const strokeColor =
                step.status === 'error'
                  ? '#DC2626'
                  : step.status === 'warn'
                    ? '#D97706'
                    : isSelected
                      ? '#1D4ED8'
                      : '#64748B';

              const markerId =
                step.status === 'error'
                  ? 'url(#seq-arrow-red)'
                  : step.status === 'warn'
                    ? 'url(#seq-arrow-amber)'
                    : isSelected
                      ? 'url(#seq-arrow-blue)'
                      : 'url(#seq-arrow-slate)';

              const midX = isSelf ? x1 + 64 : (x1 + x2) / 2;

              return (
                <g
                  key={step.id}
                  onClick={() => {
                    setIsPlaying(false);
                    setActiveStepIndex(idx);
                  }}
                  className="cursor-pointer"
                >
                  {isSelected && (
                    <rect
                      x={12}
                      y={y - 26}
                      width={svgWidth - 24}
                      height={54}
                      rx="6"
                      fill={
                        step.status === 'error'
                          ? '#FEF2F2'
                          : step.status === 'warn'
                            ? '#FFFBEB'
                            : '#EFF6FF'
                      }
                    />
                  )}

                  {isSelf ? (
                    <path
                      d={`M ${x1} ${y - 6} L ${x1 + 52} ${y - 6} L ${x1 + 52} ${y + 14} L ${x1 + 6} ${y + 14}`}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isSelected ? 2.2 : 1.5}
                      markerEnd={markerId}
                    />
                  ) : (
                    <line
                      x1={x1}
                      y1={y + 4}
                      x2={x2 > x1 ? x2 - 6 : x2 + 6}
                      y2={y + 4}
                      stroke={strokeColor}
                      strokeWidth={isSelected ? 2.2 : 1.5}
                      markerEnd={markerId}
                    />
                  )}

                  <text
                    x={isSelf ? x1 + 62 : midX}
                    y={y - 6}
                    textAnchor={isSelf ? 'start' : 'middle'}
                    fontSize="11"
                    fontWeight={isSelected ? '600' : '500'}
                    fill={step.status === 'error' ? '#991B1B' : '#0F172A'}
                  >
                    {step.stepNumber}. {step.label}
                  </text>
                  <text
                    x={isSelf ? x1 + 62 : midX}
                    y={y + 20}
                    textAnchor={isSelf ? 'start' : 'middle'}
                    fontSize="9.5"
                    fill="#64748B"
                  >
                    {step.protocol} · {step.latencyMs.toFixed(1)} ms
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right Inspector Column */}
        <div className="xl:col-span-4 space-y-4">
          {/* Active Step Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Step {activeStep.stepNumber} of {simulation.steps.length} · {activeStep.protocol}
              </span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {activeStep.latencyMs.toFixed(1)} ms
              </span>
            </div>
            <h3 className="text-base font-semibold text-slate-900">
              <InlineCodeText text={activeStep.label} subtle />
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              <InlineCodeText text={activeStep.detail} />
            </p>
            {activeStep.codeHint && (
              <pre className="text-xs font-mono bg-slate-900 text-slate-100 rounded-md p-3 whitespace-pre-wrap break-words">
                {activeStep.codeHint}
              </pre>
            )}
            <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
              <div>
                <span className="font-medium text-slate-700">Envoy CRD:</span>{' '}
                {strategy.envoyResource}
              </div>
              <div>
                <span className="font-medium text-slate-700">Spring Adapter:</span>{' '}
                {strategy.springComponent}
              </div>
            </div>
          </div>

          {/* Outcome Summary */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Flow Outcome</h3>
              <span
                className={`text-xs font-mono font-semibold ${
                  simulation.outcome === 'ALLOW' ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                HTTP {simulation.httpStatus} · {simulation.outcome}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              <InlineCodeText text={simulation.summary} />
            </p>
            <ul className="space-y-1.5 pt-2 border-t border-slate-100 text-xs text-slate-600">
              {simulation.securityNotes.map((note) => (
                <li key={note} className="leading-relaxed">
                  · <InlineCodeText text={note} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Header Transformation Diff */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Edge Header Normalization & Anti-Spoofing Diff
          </h2>
          <span className="text-xs text-slate-500">
            Policy: {simulation.policyApplied}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Inbound */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              1. Inbound Client Headers
            </h3>
            <dl className="divide-y divide-slate-100 border border-slate-200 rounded-md text-xs font-mono">
              {Object.entries(simulation.inboundHeaders).map(([k, v]) => (
                <div key={k} className="p-2.5 space-y-0.5">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-slate-900 break-all">{v}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Stripped / Injected */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              2. Envoy / ext_authz Mutation
            </h3>
            <div className="border border-slate-200 rounded-md p-3 space-y-3 text-xs">
              <div>
                <div className="font-medium text-red-700 mb-1">Stripped at Perimeter</div>
                {simulation.strippedHeaders.length > 0 ? (
                  <ul className="font-mono text-slate-700 space-y-1">
                    {simulation.strippedHeaders.map((h) => (
                      <li key={h}>- {h}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">No headers stripped on this path.</p>
                )}
              </div>
              <div className="pt-2 border-t border-slate-100">
                <div className="font-medium text-emerald-700 mb-1">Injected Trusted Claims</div>
                {simulation.injectedHeaders.length > 0 ? (
                  <ul className="font-mono text-slate-700 space-y-1">
                    {simulation.injectedHeaders.map((h) => (
                      <li key={h}>+ {h}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">Request aborted before upstream injection.</p>
                )}
              </div>
            </div>
          </div>

          {/* Upstream */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              3. Verified Upstream Headers (mTLS)
            </h3>
            {Object.keys(simulation.upstreamHeaders).length > 0 ? (
              <dl className="divide-y divide-slate-100 border border-slate-200 rounded-md text-xs font-mono">
                {Object.entries(simulation.upstreamHeaders).map(([k, v]) => (
                  <div key={k} className="p-2.5 space-y-0.5">
                    <dt className="text-emerald-700">{k}</dt>
                    <dd className="text-slate-900 break-all">{v}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <div className="border border-red-200 bg-red-50 rounded-md p-3 text-xs text-red-800">
                Blocked at edge ({simulation.httpStatus}). Upstream microservice was never contacted.
              </div>
            )}
          </div>
        </div>

        {(strategyId === 'legacy-access-token' || strategyId === 'opa-abac-uds') && (
          <LegacyConfigBar
            config={legacyConfig}
            onChange={onChangeLegacyConfig}
            compact
          />
        )}
      </section>
    </div>
  );
}
