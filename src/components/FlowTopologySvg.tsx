import type { ActorId, SequenceStep } from '../engine/types';
import { ACTORS } from '../engine/gatewaySimulator';

interface FlowTopologySvgProps {
  steps: SequenceStep[];
  activeStepIndex: number;
  outcome: 'ALLOW' | 'DENY';
}

const NODE_POSITIONS: Record<ActorId, { x: number; y: number; w: number; h: number }> = {
  client: { x: 24, y: 118, w: 148, h: 64 },
  envoy: { x: 224, y: 118, w: 168, h: 64 },
  redis: { x: 454, y: 42, w: 162, h: 58 },
  'spring-sts': { x: 454, y: 120, w: 162, h: 60 },
  'legacy-api': { x: 676, y: 42, w: 160, h: 58 },
  'opa-uds': { x: 454, y: 202, w: 162, h: 58 },
  upstream: { x: 676, y: 152, w: 160, h: 64 },
};

function centerOf(id: ActorId): { x: number; y: number } {
  const n = NODE_POSITIONS[id];
  return { x: n.x + n.w / 2, y: n.y + n.h / 2 };
}

function edgeColor(status: SequenceStep['status'], isActive: boolean): string {
  if (!isActive) return '#CBD5E1';
  if (status === 'error') return '#DC2626';
  if (status === 'warn') return '#D97706';
  return '#1D4ED8';
}

export function FlowTopologySvg({ steps, activeStepIndex, outcome }: FlowTopologySvgProps) {
  const usedActors = new Set<ActorId>();
  for (const s of steps) {
    usedActors.add(s.from);
    usedActors.add(s.to);
  }

  const activeStep = steps[activeStepIndex] ?? steps[steps.length - 1];

  // Collect unique directed edges present in this flow
  const uniqueEdges = new Map<string, { from: ActorId; to: ActorId }>();
  for (const s of steps) {
    if (s.from !== s.to) {
      uniqueEdges.set(`${s.from}->${s.to}`, { from: s.from, to: s.to });
    }
  }

  return (
    <div className="w-full overflow-x-auto bg-white border border-slate-200 rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Split-Plane Request Topology
          </h3>
          <p className="text-xs text-slate-500">
            Active hop: Step {activeStep?.stepNumber ?? 1} · {activeStep?.protocol} ·{' '}
            <span className="font-mono tabular-nums">{activeStep?.latencyMs.toFixed(1)} ms</span>
          </p>
        </div>
        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Edge: C++ Envoy</span>
          <span aria-hidden="true">·</span>
          <span>Identity: Spring Security 7</span>
          <span aria-hidden="true">·</span>
          <span>Policy: OPA UDS</span>
        </div>
      </div>

      <svg
        viewBox="0 0 860 282"
        className="w-full h-auto min-w-[680px]"
        role="img"
        aria-label={`Split-plane architecture topology diagram showing active step ${activeStep?.stepNumber}: ${activeStep?.label}`}
      >
        <defs>
          <marker
            id="arrow-muted"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#94A3B8" />
          </marker>
          <marker
            id="arrow-active"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path
              d="M 0 1.5 L 8.5 5 L 0 8.5 z"
              fill={edgeColor(activeStep?.status ?? 'ok', true)}
            />
          </marker>
        </defs>

        {/* Subtle plane guide bands */}
        <rect x="12" y="8" width="394" height="266" rx="8" fill="#F8FAFC" stroke="#E2E8F0" strokeDasharray="4 4" />
        <text x="24" y="27" fontSize="10" fontWeight="600" fill="#64748B">
          PERIMETER & EDGE PLANE
        </text>

        <rect x="434" y="8" width="204" height="266" rx="8" fill="#F8FAFC" stroke="#E2E8F0" strokeDasharray="4 4" />
        <text x="446" y="27" fontSize="10" fontWeight="600" fill="#64748B">
          IDENTITY · STATE · OPA
        </text>

        <rect x="658" y="8" width="192" height="266" rx="8" fill="#F8FAFC" stroke="#E2E8F0" strokeDasharray="4 4" />
        <text x="670" y="27" fontSize="10" fontWeight="600" fill="#64748B">
          LEGACY & UPSTREAM MESH
        </text>

        {/* Static flow edges */}
        {Array.from(uniqueEdges.values()).map(({ from, to }) => {
          const p1 = centerOf(from);
          const p2 = centerOf(to);
          const isCurrent = activeStep && activeStep.from === from && activeStep.to === to;
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy) || 1;
          // Trim line endpoints slightly toward box boundaries
          const sx = p1.x + (dx / len) * 58;
          const sy = p1.y + (dy / len) * 26;
          const ex = p2.x - (dx / len) * 62;
          const ey = p2.y - (dy / len) * 26;

          return (
            <line
              key={`${from}-${to}`}
              x1={sx}
              y1={sy}
              x2={ex}
              y2={ey}
              stroke={isCurrent ? edgeColor(activeStep.status, true) : '#CBD5E1'}
              strokeWidth={isCurrent ? 2.5 : 1.5}
              strokeDasharray={isCurrent ? undefined : '4 3'}
              markerEnd={isCurrent ? 'url(#arrow-active)' : 'url(#arrow-muted)'}
            />
          );
        })}

        {/* Actor nodes */}
        {(Object.keys(NODE_POSITIONS) as ActorId[]).map((actorId) => {
          const pos = NODE_POSITIONS[actorId];
          const meta = ACTORS[actorId];
          const isParticipating = usedActors.has(actorId);
          const isEndpointOfActive =
            activeStep && (activeStep.from === actorId || activeStep.to === actorId);
          const isSelfActive =
            activeStep && activeStep.from === actorId && activeStep.to === actorId;

          let stroke = '#CBD5E1';
          let fill = isParticipating ? '#FFFFFF' : '#F8FAFC';
          if (isEndpointOfActive) {
            stroke =
              activeStep.status === 'error'
                ? '#DC2626'
                : activeStep.status === 'warn'
                  ? '#D97706'
                  : '#1D4ED8';
            fill =
              activeStep.status === 'error'
                ? '#FEF2F2'
                : activeStep.status === 'warn'
                  ? '#FFFBEB'
                  : '#EFF6FF';
          }

          return (
            <g key={actorId} opacity={isParticipating ? 1 : 0.45}>
              <rect
                x={pos.x}
                y={pos.y}
                width={pos.w}
                height={pos.h}
                rx="6"
                fill={fill}
                stroke={stroke}
                strokeWidth={isEndpointOfActive ? 2 : 1}
              />
              {isSelfActive && (
                <rect
                  x={pos.x - 3}
                  y={pos.y - 3}
                  width={pos.w + 6}
                  height={pos.h + 6}
                  rx="8"
                  fill="none"
                  stroke={stroke}
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                />
              )}
              <text
                x={pos.x + 12}
                y={pos.y + 25}
                fontSize="12"
                fontWeight="600"
                fill="#0F172A"
              >
                {meta.label}
              </text>
              <text
                x={pos.x + 12}
                y={pos.y + 44}
                fontSize="10"
                fill="#475569"
              >
                {meta.sublabel}
              </text>
              {actorId === 'upstream' && outcome === 'DENY' && isParticipating && (
                <text
                  x={pos.x + 12}
                  y={pos.y + 58}
                  fontSize="9"
                  fontWeight="600"
                  fill="#DC2626"
                >
                  NOT REACHED
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
