export type AuthStrategyId =
  | 'legacy-access-token'
  | 'm2m-jwt'
  | 'human-oidc-bff'
  | 'phantom-split-token'
  | 'token-exchange-rfc8693'
  | 'opa-abac-uds';

export type LegacyTokenFallbackSource =
  | 'none'
  | 'authorization-bearer'
  | 'header'
  | 'both';

export interface LegacyTokenConfig {
  fieldName: string;
  fallbackSource: LegacyTokenFallbackSource;
}

export type FaultMode =
  | 'nominal'
  | 'header-spoof'
  | 'cache-miss'
  | 'bcl-revoked'
  | 'redis-outage-fail-closed'
  | 'tenant-mismatch';

export type ActorId =
  | 'client'
  | 'envoy'
  | 'redis'
  | 'spring-sts'
  | 'legacy-api'
  | 'opa-uds'
  | 'upstream';

export interface ActorMeta {
  id: ActorId;
  label: string;
  sublabel: string;
  plane: 'edge' | 'data' | 'identity' | 'policy' | 'upstream';
}

export interface SequenceStep {
  id: string;
  stepNumber: number;
  from: ActorId;
  to: ActorId;
  protocol: 'HTTPS' | 'HTTP/2 mTLS' | 'gRPC' | 'gRPC UDS' | 'RESP3 TLS' | 'HTTPS (VT)' | 'Internal';
  label: string;
  detail: string;
  latencyMs: number;
  status: 'ok' | 'warn' | 'error';
  codeHint?: string;
}

export interface FlowSimulationResult {
  strategyId: AuthStrategyId;
  faultMode: FaultMode;
  routeMatched: string;
  policyApplied: string;
  totalLatencyMs: number;
  httpStatus: number;
  outcome: 'ALLOW' | 'DENY';
  summary: string;
  steps: SequenceStep[];
  inboundHeaders: Record<string, string>;
  upstreamHeaders: Record<string, string>;
  strippedHeaders: string[];
  injectedHeaders: string[];
  securityNotes: string[];
}

export interface StrategyDescriptor {
  id: AuthStrategyId;
  shortLabel: string;
  title: string;
  planePath: string;
  summary: string;
  supportedFaults: FaultMode[];
  keyMechanism: string;
  envoyResource: string;
  springComponent: string;
}

export interface RoutingRuleSpec {
  id: string;
  name: string;
  priority: number;
  matchPathPrefix: string;
  matchHeader?: { name: string; value: string };
  envoyFilter: string;
  authMode: string;
  rateLimitKey: string;
  targetService: string;
  isolationNote: string;
}

export interface SandboxRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  accessToken: string;
  legacyCookieHeader?: string;
  authorization: string;
  authVendor: string;
  sessionCookie: string;
  spoofedTenantId: string;
  targetTenantParam: string;
  faultMode: FaultMode;
}

export interface SandboxEvaluation {
  matchedRule: RoutingRuleSpec;
  strategyUsed: AuthStrategyId;
  httpStatus: number;
  outcome: 'ALLOW' | 'DENY';
  totalLatencyMs: number;
  reason: string;
  sanitizedHeaders: Record<string, string>;
  strippedSpoofedHeaders: string[];
  injectedTrustHeaders: Record<string, string>;
  matchedLegacySource?: 'cookie' | 'authorization-bearer' | 'header';
  trace: Array<{
    stage: string;
    component: string;
    result: 'PASS' | 'WARN' | 'BLOCK';
    detail: string;
    latencyMs: number;
  }>;
  upstreamResponse: Record<string, unknown>;
}
