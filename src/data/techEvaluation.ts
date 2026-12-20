export interface GatewayCandidate {
  id: string;
  name: string;
  runtime: string;
  fitRating: 'Recommended' | 'Viable Alternative' | 'Baseline' | 'Avoid (Paywall / Risk)';
  licenseRisk: string;
  versionRouting: string;
  multiTenancy: string;
  legacyAndPhantom: string;
  rfc8693: string;
  humanOidcAndBcl: string;
  opaAndAbac: string;
  performanceProfile: string;
  memoryFootprint: string;
  keyCaveat: string;
}

export const ARCHITECTURE_VERDICT = {
  headline: 'Split-Plane Architecture: Envoy Gateway + Spring Security 7 STS + Pod-Local OPA (UDS)',
  rationale:
    'No single off-the-shelf gateway combines C++ edge throughput, Kubernetes Gateway API isolation, legacy `access-token` protocol mediation, RFC 8693 Token Exchange, Redis-backed Back-Channel Logout, and Phantom/Split Token caching without Enterprise paywalls. Splitting L7 edge traffic from identity orchestration gives each layer its native strength.',
  layers: [
    {
      layer: 'Edge Data Plane',
      choice: 'Envoy Gateway (CNCF, Apache-2.0)',
      why: 'Full Kubernetes Gateway API conformance, native C++ local JWKS + CEL for M2M fast paths, Redis global rate limiting, mTLS, and zero-downtime shutdown draining.',
      mitigation:
        'Bypass Envoy’s cookie-only OIDC filter (no Back-Channel Logout) by routing `/bff/*` and legacy `/api/v1/*` to Spring ext_authz.',
    },
    {
      layer: 'Identity & Legacy Adapter Plane',
      choice: 'Spring Boot 3.4 / 4 + Spring Security 7 (Java 21 Virtual Threads)',
      why: 'Native RFC 8693 Token Exchange (`OAuth2TokenExchangeAuthenticationProvider`), pluggable `List<AuthStrategy>` for `access-token` JWT normalization, Redis OIDC sessions + Back-Channel Logout blocklists, and Phantom/Split Token caching.',
      mitigation:
        'Never expose Spring as the public L7 edge proxy; keep Netty gRPC non-blocking and isolate legacy remote HTTP calls on Virtual Threads.',
    },
    {
      layer: 'Policy Decision Plane',
      choice: 'Pod-Local OPA Sidecar (`opa-envoy-plugin` over UDS)',
      why: 'Sub-millisecond RBAC/ABAC/PBAC tenant isolation over `unix:///run/opa/opa.sock` without TCP serialization hops or remote PDP network latency.',
      mitigation:
        'Gateway PEP enforces coarse tenant isolation and strips client headers; downstream A/B services still verify record-level ownership.',
    },
    {
      layer: 'Turnkey Single-Gateway Fallback',
      choice: 'Apache APISIX (Apache-2.0) + Standalone Spring STS',
      why: 'Best choice if your team wants one gateway runtime with native Redis OIDC sessions and OPA plugin—while delegating RFC 8693 Token Exchange to Spring Authorization Server.',
      mitigation:
        'APISIX explicitly closed Issue #11513 ("not planned") for RFC 8693 & Phantom Token core support and requires operating etcd (or v3.19+ standalone mode).',
    },
  ],
};

export const GATEWAY_CANDIDATES: GatewayCandidate[] = [
  {
    id: 'envoy-split',
    name: 'Envoy Gateway + Spring STS (Split Plane)',
    runtime: 'C++ Edge + Java 21 VT Sidecar/STS',
    fitRating: 'Recommended',
    licenseRisk: '100% OSS (Apache-2.0 CNCF)',
    versionRouting: 'Native HTTPRoute header/path/method matching + zero-hop M2M isolation',
    multiTenancy: 'Strict namespace isolation (ReferenceGrant) + dynamic Redis/STS tenant resolution',
    legacyAndPhantom: 'Spring ext_authz handles `access-token`, Phantom (RFC 7662), & Split Token',
    rfc8693: 'Native via Spring Security 7 OAuth2TokenExchangeAuthenticationProvider',
    humanOidcAndBcl: 'Redis session tickets + instant Back-Channel Logout sid/sub+iat blocklist',
    opaAndAbac: 'Envoy CEL + pod-local OPA sidecar over Unix Domain Socket (~0.4 ms)',
    performanceProfile: 'Sub-ms C++ M2M fast path; ~1–2 ms cached ext_authz + UDS OPA',
    memoryFootprint: 'Low C++ edge (~30x better K8s route CPU than NGINX) + lean STS pods',
    keyCaveat: 'Must monitor Envoy CVEs (e.g., v1.37.6+) and keep M2M/Human on separate HTTPRoutes.',
  },
  {
    id: 'apisix',
    name: 'Apache APISIX (OSS)',
    runtime: 'C (NGINX) + LuaJIT + etcd',
    fitRating: 'Viable Alternative',
    licenseRisk: '100% OSS core (Apache-2.0); API7 Enterprise for GUI/RBAC',
    versionRouting: 'Native Radixtree matching on headers, vars, and host',
    multiTenancy: 'Dynamic via etcd / Admin API per route or consumer',
    legacyAndPhantom: 'Community Lua phantom plugin or Java plugin runner (UDS + FlatBuffers)',
    rfc8693: 'Explicitly excluded from core (Issue #11513); requires standalone STS',
    humanOidcAndBcl: 'Strong native openid-connect plugin with Redis session storage',
    opaAndAbac: 'Built-in opa, authz-keycloak, and authz-casbin plugins',
    performanceProfile: '~18k QPS/core vendor claim; LuaJIT fastest, Java runner adds UDS hop',
    memoryFootprint: 'Lightweight NGINX worker footprint + etcd quorum ops',
    keyCaveat: 'Partial Kubernetes Gateway API support; defaults to HTTP 500 on Redis outage unless allow_degradation is set.',
  },
  {
    id: 'scg',
    name: 'Spring Cloud Gateway (WebFlux + Security 7)',
    runtime: 'JVM (Netty / Reactor or WebMVC VT)',
    fitRating: 'Baseline',
    licenseRisk: '100% OSS (Apache-2.0)',
    versionRouting: 'Native RoutePredicateFactory (headers, path, Java DSL)',
    multiTenancy: 'Native JwtIssuerReactiveAuthenticationManagerResolver dynamic Map',
    legacyAndPhantom: 'Custom GatewayFilterFactory + Redis cache (in-process Java)',
    rfc8693: 'Native via consolidated Spring Authorization Server in Security 7',
    humanOidcAndBcl: 'Native oauth2Login + Spring Session Redis + Back-Channel Logout',
    opaAndAbac: 'Spring Security AuthorizationManager + OPA Spring integration',
    performanceProfile: 'Tuned up to ~40k RPS (blog); blocks catastrophically if WebFlux calls blocking SDK',
    memoryFootprint: '>1 GB RAM at idle; slow HPA cold starts during B2B bursts',
    keyCaveat: 'Lacks K8s Gateway API GatewayClass (extra L7 hop); Security 7.0 OSS EOL Dec 31, 2026.',
  },
  {
    id: 'kgateway',
    name: 'kgateway (CNCF / ex-Gloo)',
    runtime: 'C++ Envoy + Go Control Plane + Rust',
    fitRating: 'Viable Alternative',
    licenseRisk: 'OSS CNCF core + commercial Solo Gloo downstream',
    versionRouting: 'Native HTTPRoute + Rust rustformation MiniJinja mutations',
    multiTenancy: 'CRD-driven GatewayExtension + TrafficPolicy isolation',
    legacyAndPhantom: 'Custom ext_authz / GatewayExtension',
    rfc8693: 'Outsourced to external STS via ext_authz',
    humanOidcAndBcl: 'Native M2M JWT + OIDC via GatewayExtension (cookie caveats apply)',
    opaAndAbac: 'Native JWT claim rules + OPA / ext_authz',
    performanceProfile: 'C++ Envoy data plane with fast Rust transformation engine',
    memoryFootprint: 'Low C++ Envoy baseline',
    keyCaveat: 'Fixed filter order runs JWT validation before ext_authz—blocks rewriting proprietary legacy headers first.',
  },
  {
    id: 'kong',
    name: 'Kong Gateway (OSS vs. Enterprise)',
    runtime: 'C (NGINX / OpenResty) + LuaJIT',
    fitRating: 'Avoid (Paywall / Risk)',
    licenseRisk: 'High — OIDC, Hybrid CP/DP, Phantom Token, RBAC paywalled ($30k–$50k+/yr)',
    versionRouting: 'Native route matching and priorities in OSS',
    multiTenancy: 'DB or DB-less snapshot; Hybrid CP/DP is Enterprise-only',
    legacyAndPhantom: 'Curity Phantom Token is Ent-only; OSS requires custom Lua or gRPC server',
    rfc8693: 'Actor token exchange in Ent openid-connect; absent in OSS',
    humanOidcAndBcl: 'Human OIDC SSO is Enterprise-only',
    opaAndAbac: 'RBAC & audit logs paywalled; custom Lua/gRPC needed for OPA in OSS',
    performanceProfile: 'Conflicting 9k–30k RPS blog reports; gRPC plugins add IPC overhead',
    memoryFootprint: '~500 MB for 100 routes (blog) + PostgreSQL in DB mode',
    keyCaveat: 'Critical identity features sit behind Enterprise paywalls; Gateway API sync failures noted in KIC v3.5.3.',
  },
  {
    id: 'krakend',
    name: 'KrakenD (CE vs. Enterprise)',
    runtime: 'Stateless Go Binary',
    fitRating: 'Avoid (Paywall / Risk)',
    licenseRisk: 'High — 71 Enterprise-only feature matrix rows',
    versionRouting: 'Static JSON endpoints; no runtime hot-reload (redeploy required)',
    multiTenancy: 'Full redeploy required per tenant or route update',
    legacyAndPhantom: 'Not native; explicitly warns against per-request external auth API calls',
    rfc8693: 'Not supported natively (stateless verifier only)',
    humanOidcAndBcl: 'No browser OIDC login orchestration; no JWE support',
    opaAndAbac: 'Security Policies Engine (RBAC/ABAC) is Enterprise-only',
    performanceProfile: 'Up to 50k req/s unauthenticated (blog); halves with external auth calls',
    memoryFootprint: '~100 MB for 100 routes',
    keyCaveat: 'Unsuitable for dynamic multi-tenant auth mediation and browser SSO.',
  },
  {
    id: 'traefik',
    name: 'Traefik Proxy (OSS vs. Hub)',
    runtime: 'Go Compiled Binary',
    fitRating: 'Avoid (Paywall / Risk)',
    licenseRisk: 'Medium-High — native OIDC, WAF, distributed rate limit require Traefik Hub',
    versionRouting: 'IngressRoute / Gateway API (2s+ minimum propagation floor)',
    multiTenancy: 'Shared instance breaks K8s Gateway namespace isolation (hijack risk)',
    legacyAndPhantom: 'External ForwardAuth HTTP round-trip per request',
    rfc8693: 'Not supported natively',
    humanOidcAndBcl: 'OSS requires external oauth2-proxy; native OIDC in Hub',
    opaAndAbac: 'OPA via ForwardAuth HTTP hop (OSS) or Hub native plugin',
    performanceProfile: '~11k–12k req/s (blog); degraded at high connections in gateway-api-bench',
    memoryFootprint: '~150 MB for 100 routes',
    keyCaveat: 'Structural Gateway API namespace-isolation defect and rollout traffic drops.',
  },
];
