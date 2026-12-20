export interface ImplementationPhase {
  id: string;
  phaseNumber: string;
  title: string;
  goal: string;
  duration: string;
  deliverables: string[];
  commandSnippet: string;
  pitfallGuard: string;
}

export interface PilotCheckItem {
  id: string;
  title: string;
  category: 'Contract' | 'Isolation' | 'Resilience' | 'Security' | 'Draining';
  detail: string;
  acceptanceCriteria: string;
}

export const IMPLEMENTATION_PHASES: ImplementationPhase[] = [
  {
    id: 'phase-1',
    phaseNumber: '01',
    title: 'Inventory Legacy `access-token` & Future Auth Contracts',
    goal: 'Catalog every Application A legacy remote auth endpoint, `access-token` JWT signing key/claim schema, M2M partner scope, and corporate IdP before writing CRDs.',
    duration: 'Days 1–2',
    deliverables: [
      'Document exact claim mapping from `access-token` JWT (`sub`, `tenant`, `role`) -> normalized `X-Tenant-Id`, `X-Principal-Id`, `X-Capabilities`.',
      'Identify which clients send `access-token` in HTTP headers vs. legacy cookies and lock down header-stripping allowlists.',
      'Freeze the pure Java 21 `modules/auth-core` contract (`AuthStrategy`, `AuthContext`, `AuthDecision`) with zero Spring/Envoy dependencies.',
    ],
    commandSnippet: `./gradlew :modules:auth-core:test --info`,
    pitfallGuard:
      'Never import Spring Security, Envoy protobuf stubs, or Redis clients inside `auth-core`—keeping it pure Java 21 ensures future strategy modules stay tiny and testable.',
  },
  {
    id: 'phase-2',
    phaseNumber: '02',
    title: 'Stand Up Envoy Gateway Perimeter & Isolated HTTPRoutes',
    goal: 'Deploy Envoy Gateway (v1.9+ / Envoy v1.37.6+) with separate Kubernetes Gateway API `HTTPRoute` definitions for M2M, Legacy v1, Human BFF, and STS.',
    duration: 'Days 3–4',
    deliverables: [
      'Configure `HTTPRoute/m2m-partner-ingest-v2` with local `jwt_authn` + CEL scope rule (`write:partner_data`) so M2M never hits Spring `ext_authz`.',
      'Configure `HTTPRoute/legacy-access-token-v1` matching `/api/v1` and `X-Auth-Vendor: legacy-v1` with unconditional `RequestHeaderModifier` stripping of `X-Tenant-Id` and `X-Principal-Id`.',
      'Configure `BackendTrafficPolicy` global Redis rate limiting keyed by verified `X-Tenant-Id` + `X-Principal-Id` (never corporate NAT IPs).',
    ],
    commandSnippet: `kubectl apply -f infra/envoy-gateway/httproutes-and-policies.yaml
kubectl apply -f infra/envoy-gateway/backendtrafficpolicy-ratelimit.yaml`,
    pitfallGuard:
      'Never combine Human OIDC routes and direct M2M Bearer JWT routes on the same Envoy `HTTPRoute`, or Envoy will trigger "Jwt is missing" conflicts.',
  },
  {
    id: 'phase-3',
    phaseNumber: '03',
    title: 'Build Spring Boot / Security 7 `ext_authz` Dispatcher & Legacy Adapter',
    goal: 'Implement `EnvoyExtAuthzGrpcService` auto-discovering ordered `List<AuthStrategy>` beans and wire `LegacyAccessTokenStrategy` on Java 21 Virtual Threads.',
    duration: 'Days 5–7',
    deliverables: [
      'Enable `spring.threads.virtual.enabled=true` and run with `-Djdk.tracePinnedThreads=short` so blocking calls to Application A legacy auth API never pin carrier threads.',
      'Hash raw `access-token` JWTs with SHA-256 before caching normalized `AuthPrincipal` records in Redis (TTL <= 120s).',
      'Verify Envoy `extAuth.failOpen: false` so unreachable `ext_authz` fails closed rather than letting unauthenticated traffic through.',
    ],
    commandSnippet: `./gradlew :modules:auth-strategy-legacy:test :modules:auth-sts-server:bootRun`,
    pitfallGuard:
      'Replace any `synchronized` I/O blocks in legacy HTTP clients with `ReentrantLock` and avoid `ThreadLocal` leaks across Virtual Threads.',
  },
  {
    id: 'phase-4',
    phaseNumber: '04',
    title: 'Implement Human OIDC Redis Sessions, Back-Channel Logout & Phantom/Split Tokens',
    goal: 'Close Envoy Gateway’s cookie-only OIDC gap and protect internal JWT claims from external exposure.',
    duration: 'Days 8–10',
    deliverables: [
      'Store compact `__Host-cen_sid` session tickets in Redis via Spring Session so scaled pods share session state without overflowing browser cookies.',
      'Expose `/oidc/backchannel-logout` writing `sid` and `sub+iat` revocation markers to Redis checked on every BFF request.',
      'Add `PhantomAndSplitTokenStrategy` enforcing strict `iss` and `alg` allowlists on reassembled Split Tokens and RFC 7662 introspection responses.',
    ],
    commandSnippet: `./gradlew :modules:auth-strategy-oidc-phantom:test`,
    pitfallGuard:
      'Always scrub client-supplied `Host` and `X-User-*` headers before deriving Phantom/Split Redis cache keys to block cache-poisoning substitution attacks.',
  },
  {
    id: 'phase-5',
    phaseNumber: '05',
    title: 'Wire Spring Security 7 RFC 8693 Token Exchange & Pod-Local OPA (UDS)',
    goal: 'Keep delegated token minting inside Spring STS and push RBAC/ABAC policy decisions to a pod-local OPA Unix Domain Socket sidecar.',
    duration: 'Days 11–13',
    deliverables: [
      'Configure `OAuth2TokenExchangeAuthenticationProvider` for Service A -> Service B On-Behalf-Of (`act` + `sub`) downscoped JWT issuance.',
      'Mount an `emptyDir: { medium: Memory }` volume at `/run/opa` shared between `auth-sts` and `opa-envoy-plugin` so Rego checks complete in ~0.4 ms over UDS.',
      'Lock downstream A/B services to Envoy mTLS peer certificates (`BackendTLSPolicy`) so direct calls bypassing the gateway are dropped.',
    ],
    commandSnippet: `opa test infra/opa/ -v
docker compose up --build -d`,
    pitfallGuard:
      'Do not rely on Keycloak cross-realm brokering for `client_credentials` RFC 8693 exchange—centralize OBO token exchange inside Spring Security 7 STS.',
  },
  {
    id: 'phase-6',
    phaseNumber: '06',
    title: 'Harden Observability, Zero-Downtime Draining & KEDA Scaling Ceilings',
    goal: 'Validate production resilience under Redis outages, rolling HTTP/2 pod restarts, and B2B ingestion bursts before tenant cutover.',
    duration: 'Days 14–15',
    deliverables: [
      'Propagate W3C `traceparent` via OpenTelemetry OTLP across Envoy -> Spring STS -> OPA UDS -> Upstream, redacting `access-token`, `Authorization`, and `Cookie` from all logs.',
      'Alert on Envoy `xdsNACKTotal` and keep Prometheus labels bounded (`tenant_id`, `route`, `auth_strategy`, `failure_reason` — never raw `sub` or tokens).',
      'Configure Envoy Shutdown Manager + 15s `preStop` sleep + KEDA `maxReplicaCount` ceiling to shield Application A’s legacy auth API during traffic spikes.',
    ],
    commandSnippet: `kubectl apply -f infra/k8s/deployment-and-keda.yaml
kubectl rollout restart deploy/cen-auth-sts -n cen-gateway`,
    pitfallGuard:
      'Benchmark with real RSA/ECDSA crypto checks, cold Redis misses, and simulated Redis outages—never rely on unauthenticated proxy RPS numbers.',
  },
];

export const PILOT_CHECKLIST: PilotCheckItem[] = [
  {
    id: 'chk-inventory',
    title: 'Legacy `access-token` & Future Contract Inventory',
    category: 'Contract',
    detail: 'Every App A remote auth endpoint, `access-token` claim schema, M2M scope, and corporate SSO provider cataloged.',
    acceptanceCriteria: 'Signed-off claim normalization table + pure Java 21 `auth-core` unit tests passing.',
  },
  {
    id: 'chk-route-isolation',
    title: 'M2M and Human Route Separation Verified',
    category: 'Isolation',
    detail: 'Stateless M2M (`/api/v2/ingest`) and browser BFF (`/bff/*`) live on separate `HTTPRoute` manifests.',
    acceptanceCriteria: 'M2M callers with valid Bearer JWT never receive 302 OIDC redirects or "Jwt is missing" errors.',
  },
  {
    id: 'chk-bypass',
    title: 'Gateway Bypass & Header Spoofing Penetration Test',
    category: 'Security',
    detail: 'Direct calls to Service A/B without Envoy mTLS cert, and edge calls with forged `X-Tenant-Id` / `X-Principal-Id`, are tested.',
    acceptanceCriteria: '100% of direct bypass calls rejected at TLS layer; 100% of spoofed headers stripped at Envoy.',
  },
  {
    id: 'chk-redis-fail',
    title: 'Redis Outage Fail-Closed & Cache-Miss Load Test',
    category: 'Resilience',
    detail: 'Simulated Redis partition under real ES256/RS256 crypto, OPA UDS checks, and cold legacy auth misses.',
    acceptanceCriteria: 'Sensitive routes fail closed (`503`) during Redis outage; Virtual Threads show zero carrier-pinning events.',
  },
  {
    id: 'chk-bcl',
    title: 'Cross-Replica OIDC Back-Channel Logout Propagation',
    category: 'Security',
    detail: 'POST logout token to `/oidc/backchannel-logout` and immediately replay user cookie against a different pod replica.',
    acceptanceCriteria: 'Replayed session returns `401 Unauthorized` across all replicas within <100 ms.',
  },
  {
    id: 'chk-drain',
    title: 'Zero-Downtime Rolling Drain & KEDA Ceiling Validation',
    category: 'Draining',
    detail: 'Trigger rolling restarts under active HTTP/2 streams and spike load beyond KEDA `maxReplicaCount`.',
    acceptanceCriteria: 'Zero 502/503 connection drops during rollout; legacy auth API QPS stays safely within ceiling.',
  },
];
