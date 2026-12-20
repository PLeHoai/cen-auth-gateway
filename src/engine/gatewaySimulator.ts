import type {
  ActorMeta,
  AuthStrategyId,
  FaultMode,
  FlowSimulationResult,
  LegacyTokenConfig,
  LegacyTokenFallbackSource,
  RoutingRuleSpec,
  SandboxEvaluation,
  SandboxRequest,
  SequenceStep,
  StrategyDescriptor,
} from './types';

export const DEFAULT_LEGACY_TOKEN_CONFIG: LegacyTokenConfig = {
  fieldName: 'access-token',
  fallbackSource: 'both',
};

export const LEGACY_TOKEN_FIELD_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export const FALLBACK_SOURCE_META: Record<
  LegacyTokenFallbackSource,
  { envValue: string; label: string; shortLabel: string; description: string }
> = {
  none: {
    envValue: 'NONE',
    label: 'None (Cookie only)',
    shortLabel: 'Cookie only',
    description: 'Strict mode — extracts only from the configured Cookie key.',
  },
  'authorization-bearer': {
    envValue: 'AUTHORIZATION_BEARER',
    label: 'Authorization: Bearer',
    shortLabel: 'Bearer fallback',
    description: 'Cookie primary, then Authorization: Bearer <jwt> on legacy routes.',
  },
  header: {
    envValue: 'CUSTOM_HEADER',
    label: 'Custom HTTP Header',
    shortLabel: 'Header fallback',
    description: 'Cookie primary, then custom HTTP header matching the configured field name.',
  },
  both: {
    envValue: 'BOTH',
    label: 'Both (Bearer, then Header)',
    shortLabel: 'Bearer + Header',
    description:
      'Cookie primary, then Authorization: Bearer <jwt> (legacy-scoped), then custom HTTP header.',
  },
};

export function isValidLegacyTokenFieldName(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= 64 && LEGACY_TOKEN_FIELD_REGEX.test(trimmed);
}

export function getEffectiveLegacyConfig(
  config?: Partial<LegacyTokenConfig>
): LegacyTokenConfig {
  const rawField = (config?.fieldName ?? DEFAULT_LEGACY_TOKEN_CONFIG.fieldName).trim();
  const fieldName = isValidLegacyTokenFieldName(rawField)
    ? rawField
    : DEFAULT_LEGACY_TOKEN_CONFIG.fieldName;
  const fallbackSource: LegacyTokenFallbackSource =
    config?.fallbackSource && config.fallbackSource in FALLBACK_SOURCE_META
      ? config.fallbackSource
      : DEFAULT_LEGACY_TOKEN_CONFIG.fallbackSource;
  return { fieldName, fallbackSource };
}

export function parseCookieValue(cookieHeader: string, fieldName: string): string | null {
  if (!cookieHeader.trim()) return null;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === fieldName) {
      const value = part.slice(eqIndex + 1).trim();
      return value || null;
    }
  }
  return null;
}

export function stripCookieEntry(cookieHeader: string, fieldName: string): string {
  if (!cookieHeader.trim()) return '';
  return cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      const eqIndex = part.indexOf('=');
      if (eqIndex <= 0) return true;
      return part.slice(0, eqIndex).trim() !== fieldName;
    })
    .join('; ');
}

function isThreeSegmentJwt(token: string): boolean {
  const parts = token.split('.');
  return parts.length === 3 && parts.every((seg) => seg.length > 0);
}

export function legacyHeaderFallbackEnabled(source: LegacyTokenFallbackSource): boolean {
  return source === 'header' || source === 'both';
}

export function legacyBearerFallbackEnabled(source: LegacyTokenFallbackSource): boolean {
  return source === 'authorization-bearer' || source === 'both';
}

interface LegacyExtractionResult {
  source: 'cookie' | 'authorization-bearer' | 'header' | null;
  token: string | null;
  malformedSource?: 'cookie' | 'authorization-bearer' | 'header';
  ignoredHint?: string;
}

export function extractLegacyJwt(
  params: {
    legacyCookieHeader: string;
    customHeaderValue: string;
    authorizationHeader: string;
    isLegacyRoute: boolean;
  },
  config: LegacyTokenConfig
): LegacyExtractionResult {
  const { fieldName, fallbackSource } = config;
  const allowBearer = legacyBearerFallbackEnabled(fallbackSource);
  const allowHeader = legacyHeaderFallbackEnabled(fallbackSource);

  // 1. Primary: configured cookie field
  const cookieToken = parseCookieValue(params.legacyCookieHeader, fieldName);
  if (cookieToken !== null) {
    if (isThreeSegmentJwt(cookieToken)) {
      return { source: 'cookie', token: cookieToken };
    }
    return { source: null, token: null, malformedSource: 'cookie' };
  }

  // 2. Fallback: Authorization: Bearer <3-segment-jwt> (strictly scoped to legacy route)
  const rawAuth = params.authorizationHeader.trim();
  const hasBearerPrefix = rawAuth.toLowerCase().startsWith('bearer ');
  const bearerToken = hasBearerPrefix ? rawAuth.slice(7).trim() : '';

  if (allowBearer && hasBearerPrefix && bearerToken) {
    if (params.isLegacyRoute && isThreeSegmentJwt(bearerToken)) {
      return { source: 'authorization-bearer', token: bearerToken };
    }
    if (params.isLegacyRoute && !bearerToken.startsWith('opa_ref_')) {
      return { source: null, token: null, malformedSource: 'authorization-bearer' };
    }
  }

  // 3. Fallback: custom HTTP header matching configured field name
  const customToken = params.customHeaderValue.trim();
  if (allowHeader && customToken) {
    if (isThreeSegmentJwt(customToken)) {
      return { source: 'header', token: customToken };
    }
    return { source: null, token: null, malformedSource: 'header' };
  }

  // Helpful hint when a caller sent a credential in a disabled fallback source
  if (!allowBearer && hasBearerPrefix && bearerToken) {
    return {
      source: null,
      token: null,
      ignoredHint: `Authorization: Bearer was ignored because LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE=${FALLBACK_SOURCE_META[fallbackSource].envValue}.`,
    };
  }
  if (!allowHeader && customToken) {
    return {
      source: null,
      token: null,
      ignoredHint: `Custom header \`${fieldName}\` was ignored because LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE=${FALLBACK_SOURCE_META[fallbackSource].envValue}.`,
    };
  }

  return { source: null, token: null };
}

export const ACTORS: Record<ActorMeta['id'], ActorMeta> = {
  client: {
    id: 'client',
    label: 'Client / Partner',
    sublabel: 'Browser · App A · M2M',
    plane: 'edge',
  },
  envoy: {
    id: 'envoy',
    label: 'Envoy Gateway',
    sublabel: 'K8s Gateway API · C++ L7',
    plane: 'edge',
  },
  redis: {
    id: 'redis',
    label: 'Redis Cluster',
    sublabel: 'Sessions · Cache · Quotas',
    plane: 'data',
  },
  'spring-sts': {
    id: 'spring-sts',
    label: 'Spring Auth STS',
    sublabel: 'ext_authz gRPC · Security 7',
    plane: 'identity',
  },
  'legacy-api': {
    id: 'legacy-api',
    label: 'Legacy Auth API',
    sublabel: 'App A Remote Verifier',
    plane: 'identity',
  },
  'opa-uds': {
    id: 'opa-uds',
    label: 'OPA Sidecar',
    sublabel: 'Pod-local UDS · Rego PDP',
    plane: 'policy',
  },
  upstream: {
    id: 'upstream',
    label: 'Upstream A / B',
    sublabel: 'mTLS Private Mesh',
    plane: 'upstream',
  },
};

export const FAULT_LABELS: Record<FaultMode, { label: string; description: string }> = {
  nominal: {
    label: 'Nominal Path',
    description: 'Healthy cache, valid credentials, tenant ownership verified.',
  },
  'header-spoof': {
    label: 'Header Spoofing Attempt',
    description: 'Caller injects forged X-Tenant-Id / X-Principal-Id headers.',
  },
  'cache-miss': {
    label: 'Cold Cache / Remote Lookup',
    description: 'Redis misses; Spring STS falls back to Legacy API or RFC 7662 introspection on Virtual Threads.',
  },
  'bcl-revoked': {
    label: 'Back-Channel Logout Revoked',
    description: 'User session sid / sub+iat was invalidated across all replicas via Redis blocklist.',
  },
  'redis-outage-fail-closed': {
    label: 'Redis Outage (Fail-Closed)',
    description: 'Redis is unreachable on a sensitive route; gateway enforces fail-closed 503 protection.',
  },
  'tenant-mismatch': {
    label: 'Cross-Tenant ABAC Violation',
    description: 'Valid token for tenant-acme attempts to mutate a resource owned by tenant-globex.',
  },
};

export function getStrategies(config?: Partial<LegacyTokenConfig>): StrategyDescriptor[] {
  const cfg = getEffectiveLegacyConfig(config);
  const fallbackMeta = FALLBACK_SOURCE_META[cfg.fallbackSource];

  return [
    {
      id: 'legacy-access-token',
      shortLabel: `Legacy ${cfg.fieldName}`,
      title: `Legacy JWT (\`${cfg.fieldName}\`) Strangler Mediation`,
      planePath: 'Envoy Edge -> Spring ext_authz (Java 21 VT) -> Legacy API / Redis -> OPA UDS -> Upstream',
      summary: `Extracts proprietary JWT from \`Cookie: ${cfg.fieldName}\` primary (${fallbackMeta.envValue} fallback: ${fallbackMeta.shortLabel}), strips untrusted client headers, mediates via Application A remote auth API on Virtual Threads, and emits normalized internal claims.`,
      supportedFaults: ['nominal', 'header-spoof', 'cache-miss', 'tenant-mismatch'],
      keyMechanism: 'Env-configured Cookie primary + selectable fallback + ext_authz header normalization',
      envoyResource: 'HTTPRoute (legacy-v1) + SecurityPolicy (extAuth gRPC)',
      springComponent: 'LegacyAuthProperties + LegacyAccessTokenStrategy (Order 10)',
    },
    {
      id: 'm2m-jwt',
      shortLabel: 'M2M Client Credentials',
      title: 'M2M Partner Ingestion (Local JWKS + mTLS)',
      planePath: 'Partner M2M -> Envoy Edge (mTLS + jwt_authn + CEL + Redis RateLimit) -> Upstream',
      summary:
        'High-throughput B2B ingestion isolated on `/api/v2/ingest/*`. Envoy verifies RS256/ES256 JWT signatures locally using cached JWKS and CEL scope rules without invoking Spring ext_authz.',
      supportedFaults: ['nominal', 'header-spoof', 'redis-outage-fail-closed'],
      keyMechanism: 'Zero-hop local Envoy jwt_authn + SecurityPolicy CEL + tenant quota',
      envoyResource: 'HTTPRoute (m2m-ingest) + SecurityPolicy (jwt + authorization CEL)',
      springComponent: 'Bypassed on hot path (Spring Auth Server only mints tokens)',
    },
    {
      id: 'human-oidc-bff',
      shortLabel: 'Human OIDC + BCL',
      title: 'Human Dashboard OIDC/PKCE + Redis Session & Back-Channel Logout',
      planePath: 'Browser -> Envoy Edge -> Spring BFF/ext_authz -> Redis Session & sid Blocklist -> OPA UDS -> Upstream',
      summary:
        'Solves Envoy Gateway’s cookie-only OIDC and missing Back-Channel Logout gaps by storing compact Redis session tickets in Spring STS, checking `sid`/`sub+iat` revocation, and flattening roles into UI capabilities.',
      supportedFaults: ['nominal', 'bcl-revoked', 'redis-outage-fail-closed'],
      keyMechanism: 'Compact Redis ticket cookie + Back-Channel Logout blocklist + capability flattening',
      envoyResource: 'HTTPRoute (human-bff) + SecurityPolicy (extAuth gRPC)',
      springComponent: 'OidcSessionStrategy (Order 20) + BackChannelLogoutController',
    },
    {
      id: 'phantom-split-token',
      shortLabel: 'Phantom & Split Token',
      title: 'Phantom Token (RFC 7662) & Split Token (SHA-256 Reassembly)',
      planePath: 'External Client -> Envoy Edge -> Spring ext_authz -> Redis SHA-256 / Introspection -> Upstream',
      summary:
        'Keeps rich internal JWT claims off external clients. Exchanges opaque reference tokens via RFC 7662 (Phantom) or reassembles signature-only tokens via `SHA-256(sig)` cache with strict `iss`/`alg` allowlist (Split).',
      supportedFaults: ['nominal', 'cache-miss', 'header-spoof'],
      keyMechanism: 'Opaque-to-JWT translation & signature-keyed Split Token cache hardening',
      envoyResource: 'HTTPRoute (partner-edge) + SecurityPolicy (extAuth gRPC)',
      springComponent: 'PhantomTokenStrategy (Order 30) & SplitTokenStrategy (Order 35)',
    },
    {
      id: 'token-exchange-rfc8693',
      shortLabel: 'RFC 8693 Exchange',
      title: 'RFC 8693 On-Behalf-Of Token Exchange & Identity Brokering',
      planePath: 'Service A -> Envoy Edge -> Spring Authorization Server (STS) -> Downscoped JWT -> Service B',
      summary:
        'Keeps token minting and corporate IdP brokering out of the edge proxy. Spring Security 7 `OAuth2TokenExchangeAuthenticationProvider` swaps subject + actor tokens into narrow audience-scoped downstream JWTs.',
      supportedFaults: ['nominal', 'tenant-mismatch'],
      keyMechanism: 'Spring Security 7 OAuth2TokenExchangeAuthenticationProvider (OBO)',
      envoyResource: 'HTTPRoute (sts-token-endpoint) + mTLS BackendTLSPolicy',
      springComponent: 'TokenExchangeConfiguration + OAuth2TokenExchangeAuthenticationProvider',
    },
    {
      id: 'opa-abac-uds',
      shortLabel: 'OPA Sidecar (UDS)',
      title: 'Multi-Tenant RBAC / ABAC / PBAC via Pod-Local OPA Sidecar',
      planePath: 'Client -> Envoy Edge -> Spring ext_authz -> Pod-Local OPA (Unix Domain Socket) -> Upstream',
      summary:
        'Combines gateway PEP tenant boundary checks with sub-millisecond Rego evaluation over `unix:///run/opa/opa.sock` (eliminating TCP hops) before passing verified headers to mTLS-locked downstream services.',
      supportedFaults: ['nominal', 'tenant-mismatch', 'header-spoof'],
      keyMechanism: 'PEP/PDP split over UDS eliminating remote TCP serialization overhead',
      envoyResource: 'EnvoyExtensionPolicy (opa-envoy-plugin UDS) + BackendTLSPolicy',
      springComponent: 'OpaPolicyDecisionClient + CapabilityEnricher',
    },
  ];
}

export const STRATEGIES: StrategyDescriptor[] = getStrategies();

export function getRoutingRules(config?: Partial<LegacyTokenConfig>): RoutingRuleSpec[] {
  const cfg = getEffectiveLegacyConfig(config);
  const fallbackSummary =
    cfg.fallbackSource === 'none'
      ? 'Cookie only'
      : cfg.fallbackSource === 'authorization-bearer'
        ? 'fallback: Bearer JWT'
        : cfg.fallbackSource === 'header'
          ? `fallback: ${cfg.fieldName} header`
          : `fallback: Bearer JWT -> ${cfg.fieldName} header`;

  return [
    {
      id: 'route-m2m-v2',
      name: 'm2m-partner-ingest-v2',
      priority: 1,
      matchPathPrefix: '/api/v2/ingest',
      envoyFilter: 'jwt_authn (local JWKS) + SecurityPolicy CEL + Redis Global RateLimit',
      authMode: 'M2M Client Credentials + mTLS (Zero ext_authz hop)',
      rateLimitKey: 'jwt.claim.tenant_id + jwt.claim.client_id',
      targetService: 'ingestion-service-b:8443 (mTLS)',
      isolationNote: 'Isolated HTTPRoute prevents human OIDC redirect conflicts ("Jwt is missing").',
    },
    {
      id: 'route-sts-exchange',
      name: 'sts-rfc8693-token-exchange',
      priority: 2,
      matchPathPrefix: '/oauth2/token',
      envoyFilter: 'mTLS Client Cert + RateLimit -> Spring Authorization Server',
      authMode: 'RFC 8693 Token Exchange (Spring Security 7 STS)',
      rateLimitKey: 'client_id + grant_type',
      targetService: 'cen-auth-sts:8080',
      isolationNote: 'Token minting stays in Spring STS, never inside the C++ Envoy edge proxy.',
    },
    {
      id: 'route-human-bff',
      name: 'human-dashboard-bff',
      priority: 3,
      matchPathPrefix: '/bff/',
      envoyFilter: 'ext_authz gRPC (Spring OidcSessionStrategy) + Origin CSRF + OPA UDS',
      authMode: 'OIDC PKCE + Redis Session Ticket + Back-Channel Logout',
      rateLimitKey: 'session.tenant_id + session.sub',
      targetService: 'dashboard-api-a:8443 (mTLS)',
      isolationNote: 'Mitigates Envoy cookie-only OIDC limit and enforces instant cross-replica BCL.',
    },
    {
      id: 'route-legacy-v1-header',
      name: 'legacy-access-token-v1',
      priority: 4,
      matchPathPrefix: '/api/v1/',
      matchHeader: { name: 'X-Auth-Vendor', value: 'legacy-v1' },
      envoyFilter: 'Header Strip + ext_authz gRPC (LegacyAccessTokenStrategy) + OPA UDS',
      authMode: `Legacy JWT in \`Cookie[${cfg.fieldName}]\` (${fallbackSummary})`,
      rateLimitKey: 'ext_proc.dynamic_metadata.tenant_id',
      targetService: 'app-a-core:8443 (mTLS)',
      isolationNote:
        'Strangler Fig route: migrates tenants from App A legacy auth while isolating Bearer fallback from v2 routes.',
    },
    {
      id: 'route-partner-phantom',
      name: 'external-phantom-split-v2',
      priority: 5,
      matchPathPrefix: '/api/v2/partner',
      envoyFilter: 'Header Strip + ext_authz gRPC (Phantom / Split Strategy) + OPA UDS',
      authMode: 'Opaque Phantom Token (RFC 7662) or Split Token (SHA-256)',
      rateLimitKey: 'ext_authz.tenant_id + route',
      targetService: 'partner-service-b:8443 (mTLS)',
      isolationNote: 'External callers never inspect internal tenant roles or capability claims.',
    },
  ];
}

export const ROUTING_RULES: RoutingRuleSpec[] = getRoutingRules();

function sumLatency(steps: SequenceStep[]): number {
  return Number(steps.reduce((acc, s) => acc + s.latencyMs, 0).toFixed(1));
}

export function simulateStrategyFlow(
  strategyId: AuthStrategyId,
  faultMode: FaultMode,
  legacyConfig?: Partial<LegacyTokenConfig>
): FlowSimulationResult {
  const cfg = getEffectiveLegacyConfig(legacyConfig);
  const fallbackMeta = FALLBACK_SOURCE_META[cfg.fallbackSource];
  const allowHeader = legacyHeaderFallbackEnabled(cfg.fallbackSource);
  const allowBearer = legacyBearerFallbackEnabled(cfg.fallbackSource);

  const baseSpoofed: Record<string, string> =
    faultMode === 'header-spoof'
      ? {
          'X-Tenant-Id': 'tenant-admin-spoofed',
          'X-Principal-Id': 'root-attacker',
        }
      : {};

  switch (strategyId) {
    case 'legacy-access-token': {
      const sampleJwt =
        'eyJhbGciOiJSUzI1NiIsImtpZCI6ImxlZ2FjeS1rMSJ9.eyJzdWIiOiJ1c3JfODQyMSIsInRlbmFudCI6ImFjbWUiLCJyb2xlIjoiQURNSU4ifQ.sig9f2a';
      const inboundHeaders: Record<string, string> = {
        Host: 'api.cen-gateway.internal',
        Cookie: `${cfg.fieldName}=${sampleJwt}; theme=light`,
        'X-Auth-Vendor': 'legacy-v1',
        'X-Request-Id': 'req-9941a',
        ...baseSpoofed,
      };
      const strippedHeaders = [
        'X-Tenant-Id',
        'X-Principal-Id',
        'X-Capabilities',
        `Cookie[${cfg.fieldName}]`,
      ];
      if (allowBearer) {
        strippedHeaders.push('Authorization');
      }
      if (allowHeader) {
        strippedHeaders.push(cfg.fieldName);
      }
      const fallbackCheckDesc =
        cfg.fallbackSource === 'none'
          ? `strict Cookie[\`${cfg.fieldName}\`] only (FALLBACK_SOURCE=NONE)`
          : cfg.fallbackSource === 'authorization-bearer'
            ? `Cookie[\`${cfg.fieldName}\`] primary -> \`Authorization: Bearer\` fallback (legacy route scoped)`
            : cfg.fallbackSource === 'header'
              ? `Cookie[\`${cfg.fieldName}\`] primary -> header \`${cfg.fieldName}\` fallback`
              : `Cookie[\`${cfg.fieldName}\`] primary -> \`Authorization: Bearer\` (legacy route scoped) -> header \`${cfg.fieldName}\``;

      const steps: SequenceStep[] = [
        {
          id: 'leg-1',
          stepNumber: 1,
          from: 'client',
          to: 'envoy',
          protocol: 'HTTPS',
          label: `GET /api/v1/orders (Cookie: ${cfg.fieldName}=eyJ...)`,
          detail:
            faultMode === 'header-spoof'
              ? `Legacy client sends JWT in \`Cookie: ${cfg.fieldName}=eyJ...\` along with forged \`X-Tenant-Id: tenant-admin-spoofed\`.`
              : `Legacy App A client sends proprietary JWT in \`Cookie: ${cfg.fieldName}=eyJ...\` with \`X-Auth-Vendor: legacy-v1\`.`,
          latencyMs: 0.4,
          status: faultMode === 'header-spoof' ? 'warn' : 'ok',
        },
        {
          id: 'leg-2',
          stepNumber: 2,
          from: 'envoy',
          to: 'envoy',
          protocol: 'Internal',
          label: 'Route match + Sanitize untrusted identity headers',
          detail:
            'Envoy matches `HTTPRoute/legacy-access-token-v1`, forwards `cookie`, `authorization`, and configured custom fallback header to `ext_authz`, and unconditionally strips incoming `X-Tenant-Id`, `X-Principal-Id`, and `X-Capabilities`.',
          latencyMs: 0.2,
          status: 'ok',
          codeHint: allowHeader
            ? `headersToExtAuth: [cookie, authorization, ${cfg.fieldName}, x-auth-vendor]`
            : 'headersToExtAuth: [cookie, authorization, x-auth-vendor]',
        },
        {
          id: 'leg-3',
          stepNumber: 3,
          from: 'envoy',
          to: 'spring-sts',
          protocol: 'gRPC',
          label: `ext_authz Check(Cookie[${cfg.fieldName}] · ${fallbackMeta.shortLabel})`,
          detail: `Envoy invokes \`EnvoyExtAuthzService\` over HTTP/2 gRPC; Spring \`LegacyAccessTokenStrategy\` reads \`LegacyAuthProperties\` (${fallbackCheckDesc}).`,
          latencyMs: 1.1,
          status: 'ok',
          codeHint: `LEGACY_ACCESS_TOKEN_FIELD_NAME=${cfg.fieldName}\nLEGACY_ACCESS_TOKEN_FALLBACK_SOURCE=${fallbackMeta.envValue}`,
        },
      ];

      if (faultMode === 'cache-miss') {
        steps.push(
          {
            id: 'leg-4a',
            stepNumber: 4,
            from: 'spring-sts',
            to: 'redis',
            protocol: 'RESP3 TLS',
            label: 'GET auth:legacy:sha256(token) -> MISS',
            detail:
              'Token digest is not cached in Redis. Spring dispatches remote verification to a Java 21 Virtual Thread so gRPC Netty workers never block.',
            latencyMs: 0.9,
            status: 'warn',
          },
          {
            id: 'leg-4b',
            stepNumber: 5,
            from: 'spring-sts',
            to: 'legacy-api',
            protocol: 'HTTPS (VT)',
            label: 'POST /legacy/auth/verify (Virtual Thread)',
            detail:
              'Application A remote auth API validates the legacy JWT signature & session status, returning `{ userId: "usr_8421", tenant: "acme", legacyRole: "ADMIN" }`.',
            latencyMs: 18.4,
            status: 'ok',
          },
          {
            id: 'leg-4c',
            stepNumber: 6,
            from: 'spring-sts',
            to: 'redis',
            protocol: 'RESP3 TLS',
            label: 'SETEX auth:legacy:sha256(token) 120s',
            detail:
              'Normalized principal cached in Redis for remaining TTL (capped at 120s) under sanitized SHA-256 key.',
            latencyMs: 0.8,
            status: 'ok',
          }
        );
      } else {
        steps.push({
          id: 'leg-4',
          stepNumber: 4,
          from: 'spring-sts',
          to: 'redis',
          protocol: 'RESP3 TLS',
          label: 'GET auth:legacy:sha256(token) -> HIT',
          detail:
            'Normalized claim set retrieved from Redis in sub-millisecond time; legacy remote API call avoided.',
          latencyMs: 0.7,
          status: 'ok',
        });
      }

      const nextNum = steps.length + 1;
      steps.push({
        id: 'leg-opa',
        stepNumber: nextNum,
        from: 'spring-sts',
        to: 'opa-uds',
        protocol: 'gRPC UDS',
        label: 'Evaluate Rego ABAC policy (unix:///run/opa/opa.sock)',
        detail:
          faultMode === 'tenant-mismatch'
            ? 'OPA compares verified `tenant_id="acme"` against requested path tenant `"globex"` -> DENY (`tenant_isolation_violation`).'
            : 'Pod-local OPA evaluates role-to-capability mapping and tenant isolation over Unix Domain Socket -> ALLOW.',
        latencyMs: 0.5,
        status: faultMode === 'tenant-mismatch' ? 'error' : 'ok',
      });

      if (faultMode === 'tenant-mismatch') {
        steps.push({
          id: 'leg-deny',
          stepNumber: nextNum + 1,
          from: 'envoy',
          to: 'client',
          protocol: 'HTTPS',
          label: '403 Forbidden (Cross-Tenant Access Denied)',
          detail:
            'Envoy aborts upstream dispatch and returns RFC 7807 Problem Details without leaking internal policy internals.',
          latencyMs: 0.2,
          status: 'error',
        });
        return {
          strategyId,
          faultMode,
          routeMatched: 'HTTPRoute/legacy-access-token-v1',
          policyApplied: 'SecurityPolicy/ext-authz-legacy + OPA UDS',
          totalLatencyMs: sumLatency(steps),
          httpStatus: 403,
          outcome: 'DENY',
          summary: `Legacy JWT in \`Cookie[${cfg.fieldName}]\` was valid for \`acme\`, but pod-local OPA blocked cross-tenant access to \`globex\`.`,
          steps,
          inboundHeaders,
          upstreamHeaders: {},
          strippedHeaders,
          injectedHeaders: [],
          securityNotes: [
            `Legacy \`Cookie[${cfg.fieldName}]\` entry and enabled fallback credentials are scrubbed before upstream dispatch.`,
            'OPA sidecar enforces tenant isolation even when the legacy JWT signature is valid.',
          ],
        };
      }

      steps.push({
        id: 'leg-up',
        stepNumber: nextNum + 1,
        from: 'envoy',
        to: 'upstream',
        protocol: 'HTTP/2 mTLS',
        label: 'Forward normalized headers -> app-a-core:8443',
        detail: `Spring \`ext_authz\` strips \`Cookie[${cfg.fieldName}]\` (preserving unrelated \`theme=light\`) and enabled fallback headers, injects \`X-Tenant-Id: acme\`, \`X-Principal-Id: usr_8421\`, \`X-Auth-Strategy: legacy-v1\`, and proxies over mTLS.`,
        latencyMs: 1.2,
        status: 'ok',
      });

      return {
        strategyId,
        faultMode,
        routeMatched: 'HTTPRoute/legacy-access-token-v1',
        policyApplied: 'SecurityPolicy/ext-authz-legacy + OPA UDS',
        totalLatencyMs: sumLatency(steps),
        httpStatus: 200,
        outcome: 'ALLOW',
        summary:
          faultMode === 'header-spoof'
            ? `Spoofed \`X-Tenant-Id\` and \`X-Principal-Id\` were stripped at Envoy before \`ext_authz\` injected trusted claims from \`Cookie[${cfg.fieldName}]\`.`
            : faultMode === 'cache-miss'
              ? 'Cold cache triggered Java 21 Virtual Thread verification against Application A legacy API, cached in Redis, and normalized upstream.'
              : `Legacy \`${cfg.fieldName}\` JWT extracted (${fallbackMeta.envValue}) via Redis-cached \`LegacyAccessTokenStrategy\` and forwarded over mTLS.`,
        steps,
        inboundHeaders,
        upstreamHeaders: {
          Cookie: 'theme=light',
          'X-Tenant-Id': 'acme',
          'X-Principal-Id': 'usr_8421',
          'X-Auth-Strategy': 'legacy-v1',
          'X-Capabilities': 'orders:read,orders:write',
          'X-Request-Id': 'req-9941a',
          traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
        },
        strippedHeaders,
        injectedHeaders: ['X-Tenant-Id', 'X-Principal-Id', 'X-Auth-Strategy', 'X-Capabilities'],
        securityNotes: [
          `Cookie key \`${cfg.fieldName}\` and fallback mode \`${fallbackMeta.envValue}\` bind via Spring \`@ConfigurationProperties\`.`,
          'Authorization: Bearer fallback is strictly scoped to legacy routes so modern v2/M2M JWTs are never intercepted.',
          `Raw legacy credentials (${allowBearer ? 'Bearer, ' : ''}${allowHeader ? `${cfg.fieldName} header, ` : ''}Cookie[${cfg.fieldName}]) are scrubbed before upstream dispatch.`,
        ],
      };
    }

    case 'm2m-jwt': {
      const inboundHeaders: Record<string, string> = {
        Host: 'api.cen-gateway.internal',
        Authorization: 'Bearer eyJhbGciOiJFUzI1NiIsImtpZCI6Im0ybS0yMDI2In0.eyJpc3MiOiJodHRwczovL3N0cy5jZW4uaW8iLCJzdWIiOiJwYXJ0bmVyLWJvdC03IiwidGVuYW50X2lkIjoiYWNtZSIsInNjb3BlIjoid3JpdGU6cGFydG5lcl9kYXRhIn0.es256sig',
        'X-Client-Cert-Thumbprint': 'sha256:9c8f...a12b',
        ...baseSpoofed,
      };
      const steps: SequenceStep[] = [
        {
          id: 'm2m-1',
          stepNumber: 1,
          from: 'client',
          to: 'envoy',
          protocol: 'HTTP/2 mTLS',
          label: 'POST /api/v2/ingest/events (mTLS + Bearer JWT)',
          detail:
            'Partner service presents mTLS client certificate and short-lived Client Credentials JWT on the isolated M2M HTTPRoute.',
          latencyMs: 0.4,
          status: faultMode === 'header-spoof' ? 'warn' : 'ok',
        },
        {
          id: 'm2m-2',
          stepNumber: 2,
          from: 'envoy',
          to: 'envoy',
          protocol: 'Internal',
          label: 'Local jwt_authn (cached JWKS) + CEL scope & cnf check',
          detail:
            'Envoy verifies ES256 signature in-process (C++), checks `scope.contains("write:partner_data")`, validates RFC 8705 mTLS thumbprint, and strips any forged `X-Tenant-Id`.',
          latencyMs: 0.3,
          status: 'ok',
          codeHint: 'jwt.claims.scope.contains("write:partner_data") && jwt.claims.tenant_id != ""',
        },
        {
          id: 'm2m-3',
          stepNumber: 3,
          from: 'envoy',
          to: 'redis',
          protocol: 'RESP3 TLS',
          label:
            faultMode === 'redis-outage-fail-closed'
              ? 'RateLimit check (tenant:acme:partner-bot-7) -> CONNECTION TIMEOUT'
              : 'Global RateLimit check (tenant:acme:partner-bot-7) -> 412 / 5000 RPS',
          detail:
            faultMode === 'redis-outage-fail-closed'
              ? 'Redis cluster unreachable. Sensitive M2M ingestion route enforces `failure_mode_deny: true` (fail-closed) rather than Envoy’s default fail-open.'
              : 'Redis sliding-window quota partitioned by verified `tenant_id` and `client_id` (not NAT IP).',
          latencyMs: faultMode === 'redis-outage-fail-closed' ? 12.0 : 0.6,
          status: faultMode === 'redis-outage-fail-closed' ? 'error' : 'ok',
        },
      ];

      if (faultMode === 'redis-outage-fail-closed') {
        steps.push({
          id: 'm2m-deny',
          stepNumber: 4,
          from: 'envoy',
          to: 'client',
          protocol: 'HTTPS',
          label: '503 Service Unavailable (Fail-Closed Quota Guard)',
          detail:
            'Envoy rejects unthrottled burst traffic during Redis outage to protect downstream ingestion clusters.',
          latencyMs: 0.2,
          status: 'error',
        });
        return {
          strategyId,
          faultMode,
          routeMatched: 'HTTPRoute/m2m-partner-ingest-v2',
          policyApplied: 'SecurityPolicy/m2m-jwt-cel + BackendTrafficPolicy/ratelimit-fail-closed',
          totalLatencyMs: sumLatency(steps),
          httpStatus: 503,
          outcome: 'DENY',
          summary:
            'Redis rate-limit store timed out; fail-closed policy blocked unthrottled ingestion with 503.',
          steps,
          inboundHeaders,
          upstreamHeaders: {},
          strippedHeaders: ['X-Tenant-Id', 'X-Principal-Id'],
          injectedHeaders: [],
          securityNotes: [
            'Envoy defaults to `failure_mode_deny: false`; explicitly set fail-closed or local pod fallback on sensitive M2M routes.',
          ],
        };
      }

      steps.push({
        id: 'm2m-4',
        stepNumber: 4,
        from: 'envoy',
        to: 'upstream',
        protocol: 'HTTP/2 mTLS',
        label: 'Direct proxy -> ingestion-service-b:8443 (Zero ext_authz hop)',
        detail:
          'Envoy maps verified JWT claims directly into `X-Tenant-Id` and `X-Principal-Id` via `claimToHeaders`—bypassing Java entirely for maximum C++ throughput.',
        latencyMs: 0.8,
        status: 'ok',
      });

      return {
        strategyId,
        faultMode,
        routeMatched: 'HTTPRoute/m2m-partner-ingest-v2',
        policyApplied: 'SecurityPolicy/m2m-jwt-cel + BackendTrafficPolicy/tenant-ratelimit',
        totalLatencyMs: sumLatency(steps),
        httpStatus: 200,
        outcome: 'ALLOW',
        summary:
          'M2M partner request validated entirely inside C++ Envoy Gateway in 2.1 ms with zero JVM hop.',
        steps,
        inboundHeaders,
        upstreamHeaders: {
          'X-Tenant-Id': 'acme',
          'X-Principal-Id': 'partner-bot-7',
          'X-Auth-Strategy': 'm2m-jwt-local',
          'X-Scopes': 'write:partner_data',
        },
        strippedHeaders: ['X-Tenant-Id', 'X-Principal-Id'],
        injectedHeaders: ['X-Tenant-Id', 'X-Principal-Id', 'X-Auth-Strategy', 'X-Scopes'],
        securityNotes: [
          'Dedicated M2M HTTPRoute avoids Envoy OIDC redirect conflicts ("Jwt is missing").',
          'Rate limiting is keyed on verified `tenant_id` + `client_id` instead of shared corporate NAT IPs.',
        ],
      };
    }

    case 'human-oidc-bff': {
      const inboundHeaders: Record<string, string> = {
        Host: 'app.cen-gateway.internal',
        Origin: 'https://app.cen-gateway.internal',
        Cookie: '__Host-cen_sid=tkt_77a1f8c3.hmac992e',
      };
      const steps: SequenceStep[] = [
        {
          id: 'hum-1',
          stepNumber: 1,
          from: 'client',
          to: 'envoy',
          protocol: 'HTTPS',
          label: 'GET /bff/dashboard/summary (Compact Session Ticket Cookie)',
          detail:
            'Browser sends lightweight `__Host-cen_sid` ticket cookie (never oversized raw IdP tokens in cookies) plus Origin header.',
          latencyMs: 0.4,
          status: 'ok',
        },
        {
          id: 'hum-2',
          stepNumber: 2,
          from: 'envoy',
          to: 'spring-sts',
          protocol: 'gRPC',
          label: 'Origin CSRF check -> ext_authz Check(Cookie)',
          detail:
            'Envoy validates Origin CSRF rule (v1.9+) and delegates session resolution to Spring STS `OidcSessionStrategy` (order 20).',
          latencyMs: 0.9,
          status: 'ok',
        },
        {
          id: 'hum-3',
          stepNumber: 3,
          from: 'spring-sts',
          to: 'redis',
          protocol: 'RESP3 TLS',
          label:
            faultMode === 'redis-outage-fail-closed'
              ? 'HGETALL oidc:sess:tkt_77a1f8c3 -> REDIS UNREACHABLE'
              : faultMode === 'bcl-revoked'
                ? 'EXISTS bcl:revoked:sid:sid_901 -> TRUE (REVOKED)'
                : 'GET oidc:sess:tkt_77a1f8c3 + Check bcl:revoked:sid -> ACTIVE',
          detail:
            faultMode === 'redis-outage-fail-closed'
              ? 'Redis session store unreachable; BFF fails closed with 503 to avoid accepting unverified sessions.'
              : faultMode === 'bcl-revoked'
                ? 'Corporate IdP previously called `/oidc/backchannel-logout`, writing `sid_901` and `sub+iat` to Redis across all pods.'
                : 'Spring Session Redis returns encrypted user session and confirms `sid` / `sub+iat` is not on the Back-Channel Logout blocklist.',
          latencyMs: faultMode === 'redis-outage-fail-closed' ? 10.0 : 0.8,
          status: faultMode === 'nominal' ? 'ok' : 'error',
        },
      ];

      if (faultMode === 'bcl-revoked' || faultMode === 'redis-outage-fail-closed') {
        const status = faultMode === 'bcl-revoked' ? 401 : 503;
        steps.push({
          id: 'hum-deny',
          stepNumber: 4,
          from: 'envoy',
          to: 'client',
          protocol: 'HTTPS',
          label:
            status === 401
              ? '401 Unauthorized (Session Revoked via Back-Channel Logout)'
              : '503 Service Unavailable (Session Store Unavailable)',
          detail:
            status === 401
              ? 'Spring STS returns `UNAUTHENTICATED` and instructs browser to expire `__Host-cen_sid` and re-initiate OIDC PKCE login.'
              : 'Gateway returns 503 instead of failing open.',
          latencyMs: 0.2,
          status: 'error',
        });
        return {
          strategyId,
          faultMode,
          routeMatched: 'HTTPRoute/human-dashboard-bff',
          policyApplied: 'SecurityPolicy/ext-authz-bff + Origin CSRF',
          totalLatencyMs: sumLatency(steps),
          httpStatus: status,
          outcome: 'DENY',
          summary:
            status === 401
              ? 'Immediate single-sign-out enforced across all replicas via Redis Back-Channel Logout `sid` blocklist.'
              : 'Redis session cluster unavailable; human BFF route failed closed (503).',
          steps,
          inboundHeaders,
          upstreamHeaders: {},
          strippedHeaders: ['Cookie', 'X-Tenant-Id', 'X-Principal-Id'],
          injectedHeaders: [],
          securityNotes: [
            'Solves Envoy Gateway’s native cookie-only OIDC limitation and missing Back-Channel Logout v1.0.',
          ],
        };
      }

      steps.push(
        {
          id: 'hum-4',
          stepNumber: 4,
          from: 'spring-sts',
          to: 'opa-uds',
          protocol: 'gRPC UDS',
          label: 'Flatten corporate roles -> granular UI capabilities',
          detail:
            'Pod-local OPA maps IdP groups (`okta-editors`) into UI capability strings (`edit:article,view:billing`) and verifies tenant membership.',
          latencyMs: 0.5,
          status: 'ok',
        },
        {
          id: 'hum-5',
          stepNumber: 5,
          from: 'envoy',
          to: 'upstream',
          protocol: 'HTTP/2 mTLS',
          label: 'Forward verified identity & capabilities -> dashboard-api-a:8443',
          detail:
            'Browser cookie is stripped; downstream receives clean `X-Principal-Id`, `X-Tenant-Id`, and `X-Capabilities`.',
          latencyMs: 1.0,
          status: 'ok',
        }
      );

      return {
        strategyId,
        faultMode,
        routeMatched: 'HTTPRoute/human-dashboard-bff',
        policyApplied: 'SecurityPolicy/ext-authz-bff + Origin CSRF + OPA UDS',
        totalLatencyMs: sumLatency(steps),
        httpStatus: 200,
        outcome: 'ALLOW',
        summary:
          'Compact Redis session ticket verified with BCL check, flattened into capabilities, and proxied without leaking OIDC tokens to the browser.',
        steps,
        inboundHeaders,
        upstreamHeaders: {
          'X-Tenant-Id': 'acme',
          'X-Principal-Id': 'alice.chen@acme.io',
          'X-Auth-Strategy': 'oidc-redis-bff',
          'X-Capabilities': 'edit:article,view:billing,export:report',
        },
        strippedHeaders: ['Cookie', 'X-Tenant-Id', 'X-Principal-Id'],
        injectedHeaders: ['X-Tenant-Id', 'X-Principal-Id', 'X-Auth-Strategy', 'X-Capabilities'],
        securityNotes: [
          'Cookie stays under 128 bytes regardless of IdP group count.',
          'Back-Channel Logout invalidates `sid` across all horizontally scaled pods immediately.',
        ],
      };
    }

    case 'phantom-split-token': {
      const inboundHeaders: Record<string, string> = {
        Host: 'api.cen-gateway.internal',
        Authorization: 'Bearer opa_ref_9b3e11f7c80d4a2291e0',
        'X-Token-Mode': 'phantom',
        ...baseSpoofed,
      };
      const steps: SequenceStep[] = [
        {
          id: 'ph-1',
          stepNumber: 1,
          from: 'client',
          to: 'envoy',
          protocol: 'HTTPS',
          label: 'GET /api/v2/partner/accounts (Opaque Reference Token)',
          detail:
            'External client holds only an opaque reference token (Phantom) or JWT signature segment (Split) — zero internal claims exposed externally.',
          latencyMs: 0.4,
          status: faultMode === 'header-spoof' ? 'warn' : 'ok',
        },
        {
          id: 'ph-2',
          stepNumber: 2,
          from: 'envoy',
          to: 'spring-sts',
          protocol: 'gRPC',
          label: 'Sanitize headers -> ext_authz Check(Bearer opaque)',
          detail:
            'Envoy scrubs `Host`/`X-User-*`/`X-Tenant-Id` before cache key derivation to prevent cache-poisoning substitution attacks.',
          latencyMs: 0.8,
          status: 'ok',
        },
      ];

      if (faultMode === 'cache-miss') {
        steps.push(
          {
            id: 'ph-3a',
            stepNumber: 3,
            from: 'spring-sts',
            to: 'redis',
            protocol: 'RESP3 TLS',
            label: 'GET phantom:sha256(token) -> MISS',
            detail: 'No cached internal JWT for opaque token hash.',
            latencyMs: 0.7,
            status: 'warn',
          },
          {
            id: 'ph-3b',
            stepNumber: 4,
            from: 'spring-sts',
            to: 'legacy-api',
            protocol: 'HTTPS (VT)',
            label: 'POST /oauth2/introspect (RFC 7662) -> Signed Internal JWT',
            detail:
              'Authorization Server introspects opaque reference token, returns active internal JWT + `max-age=60`, validated against `iss`/`alg` allowlist.',
            latencyMs: 9.2,
            status: 'ok',
          },
          {
            id: 'ph-3c',
            stepNumber: 5,
            from: 'spring-sts',
            to: 'redis',
            protocol: 'RESP3 TLS',
            label: 'SETEX phantom:sha256(token) 60s <internal-jwt>',
            detail:
              'Caches translated JWT (or `header.payload` fragment for Split Token) keyed strictly by SHA-256 digest.',
            latencyMs: 0.7,
            status: 'ok',
          }
        );
      } else {
        steps.push({
          id: 'ph-3',
          stepNumber: 3,
          from: 'spring-sts',
          to: 'redis',
          protocol: 'RESP3 TLS',
          label: 'GET phantom:sha256(token) -> HIT (iss/alg allowlist OK)',
          detail:
            'Spring retrieves cached internal JWT (or reassembles Split Token `header.payload` + client `.signature`) and verifies `alg=ES256` and allowlisted `iss`.',
          latencyMs: 0.7,
          status: 'ok',
        });
      }

      steps.push({
        id: 'ph-up',
        stepNumber: steps.length + 1,
        from: 'envoy',
        to: 'upstream',
        protocol: 'HTTP/2 mTLS',
        label: 'Swap Authorization -> Signed Internal JWT -> partner-service-b:8443',
        detail:
          'Envoy replaces the external opaque token with the internal signed JWT and verified tenant headers for upstream consumption.',
        latencyMs: 1.0,
        status: 'ok',
      });

      return {
        strategyId,
        faultMode,
        routeMatched: 'HTTPRoute/external-phantom-split-v2',
        policyApplied: 'SecurityPolicy/ext-authz-phantom-split',
        totalLatencyMs: sumLatency(steps),
        httpStatus: 200,
        outcome: 'ALLOW',
        summary:
          faultMode === 'cache-miss'
            ? 'Opaque Phantom Token introspected via RFC 7662, validated against `iss`/`alg` allowlist, cached in Redis, and swapped for internal JWT.'
            : 'Opaque external token resolved from Redis SHA-256 cache and swapped for signed internal JWT upstream.',
        steps,
        inboundHeaders,
        upstreamHeaders: {
          Authorization: 'Bearer eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJwYXJ0bmVyXzQiLCJ0ZW5hbnRfaWQiOiJhY21lIiwic2NvcGUiOiJhY2NvdW50czpyZWFkIn0.internalSig',
          'X-Tenant-Id': 'acme',
          'X-Principal-Id': 'partner_4',
          'X-Auth-Strategy': 'phantom-token',
        },
        strippedHeaders: ['X-Tenant-Id', 'X-Principal-Id', 'X-Token-Mode'],
        injectedHeaders: ['Authorization (Internal JWT)', 'X-Tenant-Id', 'X-Principal-Id'],
        securityNotes: [
          'External clients never see internal roles, tenant metadata, or capability claims.',
          'Split Token mode enforces strict `iss` and `alg` allowlisting to stop cache-poisoning substitution attacks.',
        ],
      };
    }

    case 'token-exchange-rfc8693': {
      const inboundHeaders: Record<string, string> = {
        Host: 'sts.cen-gateway.internal',
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Client-Cert-CN': 'service-a.mesh.internal',
      };
      const steps: SequenceStep[] = [
        {
          id: 'te-1',
          stepNumber: 1,
          from: 'client',
          to: 'envoy',
          protocol: 'HTTP/2 mTLS',
          label: 'POST /oauth2/token (grant_type=token-exchange)',
          detail:
            'Service A sends `subject_token` (user JWT), `actor_token` (Service A mTLS identity), and requested `audience=service-b` + `scope=ledger:read`.',
          latencyMs: 0.5,
          status: 'ok',
        },
        {
          id: 'te-2',
          stepNumber: 2,
          from: 'envoy',
          to: 'spring-sts',
          protocol: 'HTTP/2 mTLS',
          label: 'Proxy to Spring Authorization Server (Security 7)',
          detail:
            'Envoy does NOT mint tokens; it validates Service A’s mTLS client cert and forwards to Spring Security 7 `OAuth2TokenExchangeAuthenticationProvider`.',
          latencyMs: 1.0,
          status: 'ok',
        },
        {
          id: 'te-3',
          stepNumber: 3,
          from: 'spring-sts',
          to: 'opa-uds',
          protocol: 'gRPC UDS',
          label: 'Verify delegation policy (Service A acting for sub -> Service B)',
          detail:
            faultMode === 'tenant-mismatch'
              ? 'OPA rejects delegation: requested audience tenant `globex` does not match subject token tenant `acme`.'
              : 'OPA approves On-Behalf-Of delegation and confirms requested scope `ledger:read` is a strict subset of subject scopes.',
          latencyMs: 0.6,
          status: faultMode === 'tenant-mismatch' ? 'error' : 'ok',
        },
      ];

      if (faultMode === 'tenant-mismatch') {
        steps.push({
          id: 'te-deny',
          stepNumber: 4,
          from: 'spring-sts',
          to: 'client',
          protocol: 'HTTPS',
          label: '403 invalid_target (Cross-Tenant Delegation Denied)',
          detail: 'RFC 8693 token exchange aborted; no downstream JWT minted.',
          latencyMs: 0.3,
          status: 'error',
        });
        return {
          strategyId,
          faultMode,
          routeMatched: 'HTTPRoute/sts-rfc8693-token-exchange',
          policyApplied: 'BackendTLSPolicy (mTLS) + Spring OAuth2TokenExchangeAuthenticationProvider',
          totalLatencyMs: sumLatency(steps),
          httpStatus: 403,
          outcome: 'DENY',
          summary: 'RFC 8693 token exchange denied because target tenant did not match subject tenant.',
          steps,
          inboundHeaders,
          upstreamHeaders: {},
          strippedHeaders: [],
          injectedHeaders: [],
          securityNotes: [
            'Avoids Keycloak cross-realm client_credentials brokering pitfall by centralizing RFC 8693 in Spring Security 7 STS.',
          ],
        };
      }

      steps.push(
        {
          id: 'te-4',
          stepNumber: 4,
          from: 'spring-sts',
          to: 'client',
          protocol: 'HTTP/2 mTLS',
          label: '200 OK { access_token: <OBO JWT>, issued_token_type: access_token }',
          detail:
            'Spring STS mints short-lived (180s) ES256 JWT with `aud: "service-b"`, `sub: "usr_8421"`, and `act: { sub: "service-a" }`.',
          latencyMs: 2.1,
          status: 'ok',
        },
        {
          id: 'te-5',
          stepNumber: 5,
          from: 'client',
          to: 'upstream',
          protocol: 'HTTP/2 mTLS',
          label: 'Call Service B with narrow OBO JWT (act + sub preserved)',
          detail:
            'Service B verifies `aud="service-b"` and records full audit lineage (`usr_8421` via `service-a`).',
          latencyMs: 1.1,
          status: 'ok',
        }
      );

      return {
        strategyId,
        faultMode,
        routeMatched: 'HTTPRoute/sts-rfc8693-token-exchange',
        policyApplied: 'BackendTLSPolicy (mTLS) + Spring Security 7 Token Exchange',
        totalLatencyMs: sumLatency(steps),
        httpStatus: 200,
        outcome: 'ALLOW',
        summary:
          'Spring Security 7 STS minted an audience-bound RFC 8693 On-Behalf-Of JWT preserving both `sub` and `act` claims.',
        steps,
        inboundHeaders,
        upstreamHeaders: {
          Authorization: 'Bearer <OBO-JWT aud=service-b sub=usr_8421 act=service-a>',
          'X-Tenant-Id': 'acme',
          'X-Auth-Strategy': 'rfc8693-obo',
        },
        strippedHeaders: [],
        injectedHeaders: ['act (nested actor claim)', 'aud (service-b)', 'scope (downscoped)'],
        securityNotes: [
          'Token minting stays cleanly in Spring Authorization Server (folded into Spring Security 7), never bloated into Envoy.',
        ],
      };
    }

    case 'opa-abac-uds': {
      const inboundHeaders: Record<string, string> = {
        Host: 'api.cen-gateway.internal',
        Cookie: `${cfg.fieldName}=eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c3JfODQyMSIsInRlbmFudCI6ImFjbWUiLCJyb2xlIjoiRURJVE9SIn0.sig`,
        'X-Resource-Tenant': faultMode === 'tenant-mismatch' ? 'globex' : 'acme',
        ...baseSpoofed,
      };
      const opaStripped = ['X-Tenant-Id', 'X-Principal-Id', `Cookie[${cfg.fieldName}]`];
      if (allowBearer) opaStripped.push('Authorization');
      if (allowHeader) opaStripped.push(cfg.fieldName);
      const steps: SequenceStep[] = [
        {
          id: 'opa-1',
          stepNumber: 1,
          from: 'client',
          to: 'envoy',
          protocol: 'HTTPS',
          label:
            faultMode === 'tenant-mismatch'
              ? 'DELETE /api/v1/tenants/globex/records/42'
              : 'PUT /api/v1/tenants/acme/records/42',
          detail: 'Request enters Envoy Gateway PEP where client identity headers are sanitized.',
          latencyMs: 0.4,
          status: faultMode === 'header-spoof' ? 'warn' : 'ok',
        },
        {
          id: 'opa-2',
          stepNumber: 2,
          from: 'envoy',
          to: 'spring-sts',
          protocol: 'gRPC',
          label: `Authenticate \`${cfg.fieldName}\` (${fallbackMeta.shortLabel}) -> Verified AuthPrincipal`,
          detail:
            'Spring STS authenticates the caller (`sub=usr_8421`, `tenant=acme`, `roles=[EDITOR]`) and forwards normalized attributes.',
          latencyMs: 1.0,
          status: 'ok',
        },
        {
          id: 'opa-3',
          stepNumber: 3,
          from: 'envoy',
          to: 'opa-uds',
          protocol: 'gRPC UDS',
          label: 'opa-envoy-plugin Check over unix:///run/opa/opa.sock',
          detail:
            faultMode === 'tenant-mismatch'
              ? 'Rego ABAC rule `input.principal.tenant == input.resource.tenant` evaluates FALSE (`acme != globex`) -> DENY.'
              : 'Pod-local OPA evaluates RBAC + ABAC (tenant match, action=PUT, business hours) in 0.4 ms with zero TCP stack traversal -> ALLOW.',
          latencyMs: 0.4,
          status: faultMode === 'tenant-mismatch' ? 'error' : 'ok',
          codeHint: 'allow if { principal.tenant == resource_tenant; "records:write" in capabilities }',
        },
      ];

      if (faultMode === 'tenant-mismatch') {
        steps.push({
          id: 'opa-deny',
          stepNumber: 4,
          from: 'envoy',
          to: 'client',
          protocol: 'HTTPS',
          label: '403 Forbidden (OPA ABAC Policy Denied)',
          detail: 'Pod-local OPA rejected cross-tenant mutation before upstream Service B was ever touched.',
          latencyMs: 0.2,
          status: 'error',
        });
        return {
          strategyId,
          faultMode,
          routeMatched: 'HTTPRoute/legacy-access-token-v1',
          policyApplied: 'EnvoyExtensionPolicy/opa-uds-pdp',
          totalLatencyMs: sumLatency(steps),
          httpStatus: 403,
          outcome: 'DENY',
          summary:
            'Pod-local OPA UDS sidecar caught cross-tenant access (`acme` -> `globex`) in 0.4 ms and returned 403.',
          steps,
          inboundHeaders,
          upstreamHeaders: {},
          strippedHeaders: opaStripped,
          injectedHeaders: [],
          securityNotes: [
            'Pod-local Unix Domain Socket eliminates remote TCP serialization latency.',
            'Downstream Service B only accepts mTLS connections from Envoy Gateway to prevent gateway bypass.',
          ],
        };
      }

      steps.push({
        id: 'opa-4',
        stepNumber: 4,
        from: 'envoy',
        to: 'upstream',
        protocol: 'HTTP/2 mTLS',
        label: 'Proxy to Service B (mTLS + Record-Level Ownership Check)',
        detail:
          'Upstream Service B trusts Envoy mTLS peer cert, reads `X-Tenant-Id: acme` & `X-Principal-Id: usr_8421`, and verifies record-level ownership.',
        latencyMs: 1.1,
        status: 'ok',
      });

      return {
        strategyId,
        faultMode,
        routeMatched: 'HTTPRoute/legacy-access-token-v1',
        policyApplied: 'EnvoyExtensionPolicy/opa-uds-pdp + BackendTLSPolicy',
        totalLatencyMs: sumLatency(steps),
        httpStatus: 200,
        outcome: 'ALLOW',
        summary:
          'Co-located OPA sidecar evaluated RBAC + ABAC over Unix Domain Socket in 0.4 ms and forwarded verified context over mTLS.',
        steps,
        inboundHeaders,
        upstreamHeaders: {
          'X-Tenant-Id': 'acme',
          'X-Principal-Id': 'usr_8421',
          'X-OPA-Decision-Id': 'dec-7781c',
          'X-Capabilities': 'records:read,records:write',
        },
        strippedHeaders: opaStripped,
        injectedHeaders: ['X-Tenant-Id', 'X-Principal-Id', 'X-OPA-Decision-Id', 'X-Capabilities'],
        securityNotes: [
          'Gateway PEP enforces tenant boundaries; downstream services still verify record-level ownership.',
          'Direct calls bypassing Envoy Gateway are dropped at the mTLS listener.',
        ],
      };
    }
  }
}

export function evaluateSandboxRequest(
  req: SandboxRequest,
  legacyConfig?: Partial<LegacyTokenConfig>
): SandboxEvaluation {
  const cfg = getEffectiveLegacyConfig(legacyConfig);
  const rules = getRoutingRules(cfg);
  const fallbackMeta = FALLBACK_SOURCE_META[cfg.fallbackSource];
  const allowHeader = legacyHeaderFallbackEnabled(cfg.fallbackSource);
  const allowBearer = legacyBearerFallbackEnabled(cfg.fallbackSource);

  const normalizedPath = req.path.trim() || '/api/v1/orders';
  const legacyCookieHeader = req.legacyCookieHeader ?? '';
  const isLegacyRoute =
    normalizedPath.startsWith('/api/v1/') || req.authVendor.trim().toLowerCase() === 'legacy-v1';

  const trace: SandboxEvaluation['trace'] = [];
  const strippedSpoofedHeaders: string[] = [];

  // 1. Match Envoy HTTPRoute (modern routes take precedence so legacy Bearer never intercepts v2/M2M)
  let matchedRule = rules[3]; // default legacy-v1
  let strategyUsed: AuthStrategyId = 'legacy-access-token';

  if (normalizedPath.startsWith('/api/v2/ingest')) {
    matchedRule = rules[0];
    strategyUsed = 'm2m-jwt';
  } else if (normalizedPath.startsWith('/oauth2/token')) {
    matchedRule = rules[1];
    strategyUsed = 'token-exchange-rfc8693';
  } else if (normalizedPath.startsWith('/bff/')) {
    matchedRule = rules[2];
    strategyUsed = 'human-oidc-bff';
  } else if (normalizedPath.startsWith('/api/v2/partner')) {
    matchedRule = rules[4];
    strategyUsed = 'phantom-split-token';
  } else if (
    isLegacyRoute ||
    parseCookieValue(legacyCookieHeader, cfg.fieldName) !== null ||
    req.accessToken.trim().length > 0
  ) {
    matchedRule = rules[3];
    strategyUsed = 'legacy-access-token';
  }

  trace.push({
    stage: '1. Route Dispatch',
    component: 'Envoy Gateway HTTPRoute',
    result: 'PASS',
    detail: `Matched ${matchedRule.name} (prefix ${matchedRule.matchPathPrefix}) -> ${matchedRule.targetService}`,
    latencyMs: 0.3,
  });

  // 2. Strip spoofable headers unconditionally
  if (req.spoofedTenantId.trim()) {
    strippedSpoofedHeaders.push('X-Tenant-Id', 'X-Principal-Id');
    trace.push({
      stage: '2. Header Sanitization',
      component: 'Envoy RequestHeaderModifier',
      result: 'WARN',
      detail: `Stripped untrusted client-supplied X-Tenant-Id="${req.spoofedTenantId.trim()}" to prevent tenant spoofing.`,
      latencyMs: 0.1,
    });
  } else {
    trace.push({
      stage: '2. Header Sanitization',
      component: 'Envoy RequestHeaderModifier',
      result: 'PASS',
      detail: 'Enforced removal of untrusted X-Tenant-Id, X-Principal-Id, and X-Capabilities headers.',
      latencyMs: 0.1,
    });
  }

  // 3. Redis outage fail-closed check
  if (req.faultMode === 'redis-outage-fail-closed') {
    trace.push({
      stage: '3. Distributed State',
      component: 'Redis Cluster (RateLimit / Session)',
      result: 'BLOCK',
      detail: 'Redis connection timed out; sensitive route configured with failure_mode_deny: true.',
      latencyMs: 10.0,
    });
    return {
      matchedRule,
      strategyUsed,
      httpStatus: 503,
      outcome: 'DENY',
      totalLatencyMs: 10.4,
      reason: 'Redis dependency unreachable; fail-closed guard aborted request (503 Service Unavailable).',
      sanitizedHeaders: {},
      strippedSpoofedHeaders,
      injectedTrustHeaders: {},
      trace,
      upstreamResponse: {
        type: 'https://cen-gateway.internal/errors/dependency-unavailable',
        title: 'Service Unavailable',
        status: 503,
        detail: 'Distributed security state unavailable (fail-closed policy active).',
      },
    };
  }

  // 4. Strategy-specific credential validation
  let verifiedTenant = 'acme';
  let verifiedPrincipal = 'usr_8421';
  let capabilities = 'orders:read,orders:write';
  let matchedLegacySource: SandboxEvaluation['matchedLegacySource'];
  let preservedCookieHeader = '';

  if (strategyUsed === 'legacy-access-token') {
    const extraction = extractLegacyJwt(
      {
        legacyCookieHeader,
        customHeaderValue: req.accessToken,
        authorizationHeader: req.authorization,
        isLegacyRoute,
      },
      cfg
    );

    if (!extraction.token || !extraction.source) {
      const detailMsg = extraction.malformedSource
        ? `Malformed JWT in ${
            extraction.malformedSource === 'cookie'
              ? `Cookie[\`${cfg.fieldName}\`]`
              : extraction.malformedSource === 'authorization-bearer'
                ? '`Authorization: Bearer`'
                : `header \`${cfg.fieldName}\``
          } (expected 3 dot-separated JWT segments).`
        : extraction.ignoredHint
          ? `No JWT found in Cookie[\`${cfg.fieldName}\`]. ${extraction.ignoredHint}`
          : `Missing JWT in Cookie[\`${cfg.fieldName}\`] (fallback mode: ${fallbackMeta.envValue}).`;

      trace.push({
        stage: '3. Legacy Token Verification',
        component: 'Spring LegacyAccessTokenStrategy',
        result: 'BLOCK',
        detail: detailMsg,
        latencyMs: 0.8,
      });
      return {
        matchedRule,
        strategyUsed,
        httpStatus: 401,
        outcome: 'DENY',
        totalLatencyMs: 1.2,
        reason: detailMsg.replace(/`/g, ''),
        sanitizedHeaders: {},
        strippedSpoofedHeaders,
        injectedTrustHeaders: {},
        trace,
        upstreamResponse: {
          status: 401,
          error: extraction.malformedSource ? 'malformed_legacy_jwt' : 'missing_legacy_token',
          fieldName: cfg.fieldName,
          fallbackSource: fallbackMeta.envValue,
          detail: detailMsg.replace(/`/g, ''),
        },
      };
    }

    matchedLegacySource = extraction.source;

    // Scrub matched legacy credentials before upstream dispatch
    if (parseCookieValue(legacyCookieHeader, cfg.fieldName) !== null) {
      strippedSpoofedHeaders.push(`Cookie[${cfg.fieldName}]`);
      preservedCookieHeader = stripCookieEntry(legacyCookieHeader, cfg.fieldName);
    }
    if (extraction.source === 'authorization-bearer' || (allowBearer && req.authorization.trim().toLowerCase().startsWith('bearer '))) {
      strippedSpoofedHeaders.push('Authorization');
    }
    if (extraction.source === 'header' || (allowHeader && req.accessToken.trim().length > 0)) {
      strippedSpoofedHeaders.push(cfg.fieldName);
    }

    const sourceLabel =
      extraction.source === 'cookie'
        ? `Cookie[\`${cfg.fieldName}\`] (primary)`
        : extraction.source === 'authorization-bearer'
          ? '`Authorization: Bearer` fallback (legacy route scoped)'
          : `header \`${cfg.fieldName}\` fallback`;

    const remoteMs = req.faultMode === 'cache-miss' ? 18.2 : 0.7;
    trace.push({
      stage: '3. Legacy Token Verification',
      component:
        req.faultMode === 'cache-miss'
          ? 'Spring LegacyAccessTokenStrategy -> App A API (VT)'
          : 'Spring LegacyAccessTokenStrategy (Redis HIT)',
      result: req.faultMode === 'cache-miss' ? 'WARN' : 'PASS',
      detail:
        req.faultMode === 'cache-miss'
          ? `Extracted via ${sourceLabel}; Redis miss triggered Java 21 Virtual Thread verification against App A API & cached claims.`
          : `Extracted via ${sourceLabel}; verified via Redis SHA-256 cache and scrubbed raw legacy credential.`,
      latencyMs: remoteMs,
    });
  } else if (strategyUsed === 'm2m-jwt') {
    const auth = req.authorization.trim();
    if (!auth.startsWith('Bearer ') || auth.slice(7).split('.').length !== 3) {
      trace.push({
        stage: '3. Local JWT Verification',
        component: 'Envoy jwt_authn + CEL',
        result: 'BLOCK',
        detail: 'Missing or invalid M2M Bearer JWT on `/api/v2/ingest` route.',
        latencyMs: 0.2,
      });
      return {
        matchedRule,
        strategyUsed,
        httpStatus: 401,
        outcome: 'DENY',
        totalLatencyMs: 0.6,
        reason: 'M2M route requires valid Bearer JWT signed by an allowlisted JWKS issuer.',
        sanitizedHeaders: {},
        strippedSpoofedHeaders,
        injectedTrustHeaders: {},
        trace,
        upstreamResponse: {
          status: 401,
          error: 'jwt_missing_or_invalid',
        },
      };
    }
    verifiedPrincipal = 'partner-bot-7';
    capabilities = 'write:partner_data';
    trace.push({
      stage: '3. Local JWT Verification',
      component: 'Envoy jwt_authn (C++ Local JWKS)',
      result: 'PASS',
      detail: 'Verified ES256 signature & `write:partner_data` CEL rule locally; Spring ext_authz bypassed.',
      latencyMs: 0.4,
    });
  } else if (strategyUsed === 'human-oidc-bff') {
    if (!req.sessionCookie.trim()) {
      trace.push({
        stage: '3. OIDC Session Lookup',
        component: 'Spring OidcSessionStrategy',
        result: 'BLOCK',
        detail: 'No `__Host-cen_sid` session ticket cookie present; redirecting browser to OIDC PKCE flow.',
        latencyMs: 0.6,
      });
      return {
        matchedRule,
        strategyUsed,
        httpStatus: 401,
        outcome: 'DENY',
        totalLatencyMs: 1.0,
        reason: 'Missing BFF session ticket cookie.',
        sanitizedHeaders: {},
        strippedSpoofedHeaders,
        injectedTrustHeaders: {},
        trace,
        upstreamResponse: {
          status: 401,
          error: 'session_required',
          loginUrl: '/oauth2/authorization/corp-idp',
        },
      };
    }
    if (req.faultMode === 'bcl-revoked') {
      trace.push({
        stage: '3. Back-Channel Logout Check',
        component: 'Redis sid / sub+iat Blocklist',
        result: 'BLOCK',
        detail: 'Session ticket `sid` matched Back-Channel Logout revocation entry in Redis.',
        latencyMs: 0.8,
      });
      return {
        matchedRule,
        strategyUsed,
        httpStatus: 401,
        outcome: 'DENY',
        totalLatencyMs: 1.2,
        reason: 'Session was terminated via OIDC Back-Channel Logout.',
        sanitizedHeaders: {},
        strippedSpoofedHeaders,
        injectedTrustHeaders: {},
        trace,
        upstreamResponse: {
          status: 401,
          error: 'session_revoked_bcl',
        },
      };
    }
    verifiedPrincipal = 'alice.chen@acme.io';
    capabilities = 'edit:article,view:billing';
    trace.push({
      stage: '3. OIDC Session Lookup',
      component: 'Spring OidcSessionStrategy + Redis',
      result: 'PASS',
      detail: 'Resolved Redis session ticket and verified Back-Channel Logout blocklist is clear.',
      latencyMs: 0.9,
    });
  } else if (strategyUsed === 'phantom-split-token') {
    const auth = req.authorization.trim();
    if (!auth.startsWith('Bearer ') || auth.length < 16) {
      trace.push({
        stage: '3. Phantom / Split Translation',
        component: 'Spring PhantomTokenStrategy',
        result: 'BLOCK',
        detail: 'Missing opaque reference token or split signature in Authorization header.',
        latencyMs: 0.5,
      });
      return {
        matchedRule,
        strategyUsed,
        httpStatus: 401,
        outcome: 'DENY',
        totalLatencyMs: 0.9,
        reason: 'Opaque Phantom or Split Token is required.',
        sanitizedHeaders: {},
        strippedSpoofedHeaders,
        injectedTrustHeaders: {},
        trace,
        upstreamResponse: { status: 401, error: 'invalid_opaque_token' },
      };
    }
    verifiedPrincipal = 'partner_4';
    capabilities = 'accounts:read';
    trace.push({
      stage: '3. Phantom / Split Translation',
      component: 'Spring PhantomTokenStrategy + Redis SHA-256',
      result: req.faultMode === 'cache-miss' ? 'WARN' : 'PASS',
      detail:
        req.faultMode === 'cache-miss'
          ? 'Introspected opaque token via RFC 7662, checked `iss`/`alg` allowlist, and swapped for internal JWT.'
          : 'Reassembled/loaded internal JWT from Redis SHA-256 cache with `iss`/`alg` allowlist verified.',
      latencyMs: req.faultMode === 'cache-miss' ? 9.1 : 0.8,
    });
  } else {
    verifiedPrincipal = 'service-a->usr_8421';
    capabilities = 'ledger:read';
    trace.push({
      stage: '3. RFC 8693 Token Exchange',
      component: 'Spring Security 7 STS',
      result: 'PASS',
      detail: 'Exchanged subject_token + actor_token into audience-restricted OBO JWT.',
      latencyMs: 2.1,
    });
  }

  // 5. OPA UDS ABAC tenant isolation check
  const requestedTenant = req.targetTenantParam.trim() || verifiedTenant;
  if (req.faultMode === 'tenant-mismatch' || requestedTenant !== verifiedTenant) {
    trace.push({
      stage: '4. OPA Policy Decision (UDS)',
      component: 'opa-envoy-plugin (unix:///run/opa/opa.sock)',
      result: 'BLOCK',
      detail: `ABAC violation: verified principal tenant "${verifiedTenant}" != requested resource tenant "${requestedTenant}".`,
      latencyMs: 0.4,
    });
    const totalLatencyMs = Number(trace.reduce((acc, t) => acc + t.latencyMs, 0).toFixed(1));
    return {
      matchedRule,
      strategyUsed,
      httpStatus: 403,
      outcome: 'DENY',
      totalLatencyMs,
      reason: `OPA UDS denied cross-tenant request (principal="${verifiedTenant}", target="${requestedTenant}").`,
      sanitizedHeaders: {},
      strippedSpoofedHeaders,
      injectedTrustHeaders: {},
      trace,
      upstreamResponse: {
        status: 403,
        error: 'abac_tenant_mismatch',
        principalTenant: verifiedTenant,
        targetTenant: requestedTenant,
      },
    };
  }

  trace.push({
    stage: '4. OPA Policy Decision (UDS)',
    component: 'opa-envoy-plugin (unix:///run/opa/opa.sock)',
    result: 'PASS',
    detail: `Tenant "${verifiedTenant}" matched and capabilities [${capabilities}] permitted ${req.method} ${normalizedPath}.`,
    latencyMs: 0.4,
  });

  const injectedTrustHeaders: Record<string, string> = {
    'X-Tenant-Id': verifiedTenant,
    'X-Principal-Id': verifiedPrincipal,
    'X-Auth-Strategy': strategyUsed,
    'X-Capabilities': capabilities,
  };

  if (strategyUsed === 'phantom-split-token') {
    injectedTrustHeaders.Authorization = 'Bearer <internal-signed-jwt-es256>';
  }

  const totalLatencyMs = Number(trace.reduce((acc, t) => acc + t.latencyMs, 0).toFixed(1));

  const sanitizedHeaders: Record<string, string> = {
    Host: matchedRule.targetService,
    ...injectedTrustHeaders,
  };
  if (preservedCookieHeader) {
    sanitizedHeaders.Cookie = preservedCookieHeader;
  }

  return {
    matchedRule,
    strategyUsed,
    httpStatus: 200,
    outcome: 'ALLOW',
    totalLatencyMs,
    reason: matchedLegacySource
      ? `Authorized via ${strategyUsed} (${matchedLegacySource}) and routed over mTLS to ${matchedRule.targetService}.`
      : `Authorized via ${strategyUsed} and routed over mTLS to ${matchedRule.targetService}.`,
    sanitizedHeaders,
    strippedSpoofedHeaders,
    injectedTrustHeaders,
    matchedLegacySource,
    trace,
    upstreamResponse: {
      status: 200,
      routedTo: matchedRule.targetService,
      authenticatedPrincipal: verifiedPrincipal,
      tenantId: verifiedTenant,
      strategy: strategyUsed,
      ...(matchedLegacySource ? { legacyCredentialSource: matchedLegacySource } : {}),
      capabilities: capabilities.split(','),
    },
  };
}
