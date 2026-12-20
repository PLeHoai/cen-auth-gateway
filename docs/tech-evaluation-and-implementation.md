# Technology Evaluation & Step-by-Step Implementation Guide

Detailed reference mirroring the **Tech Evaluation** and **Implementation** tabs in the interactive workbench.

---

## 1. Architecture Verdict

**Split-Plane Architecture: Envoy Gateway + Spring Security 7 STS + Pod-Local OPA (UDS)**

No single off-the-shelf gateway combines C++ edge throughput, Kubernetes Gateway API isolation, legacy `access-token` protocol mediation, RFC 8693 Token Exchange, Redis-backed Back-Channel Logout, and Phantom/Split Token caching without Enterprise paywalls. Splitting L7 edge traffic from identity orchestration gives each layer its native strength.

| Layer | Choice | Why | Mitigation |
| :--- | :--- | :--- | :--- |
| **Edge Data Plane** | Envoy Gateway (CNCF, Apache-2.0) | Full K8s Gateway API conformance, native C++ local JWKS + CEL for M2M fast paths, Redis global rate limiting, mTLS, zero-downtime draining. | Bypass Envoy's cookie-only OIDC filter by routing `/bff/*` and `/api/v1/*` to Spring `ext_authz`. |
| **Identity & Legacy Adapter Plane** | Spring Boot 3.4 / 4 + Spring Security 7 (Java 21 VT) | Native RFC 8693 Token Exchange, pluggable `List<AuthStrategy>` for legacy JWT mediation, Redis OIDC sessions + Back-Channel Logout, Phantom/Split caching. | Never expose Spring as the public L7 edge proxy; isolate blocking legacy HTTP calls on Virtual Threads. |
| **Policy Decision Plane** | Pod-local OPA (`opa-envoy-plugin` over UDS) | Sub-millisecond RBAC/ABAC/PBAC tenant isolation over `unix:///run/opa/opa.sock` without TCP hops. | Gateway PEP enforces coarse tenant isolation; downstream A/B services still verify record-level ownership. |
| **Turnkey Fallback** | Apache APISIX (Apache-2.0) + Standalone Spring STS | Best single-gateway alternative with native Redis OIDC sessions and OPA plugin. | APISIX closed Issue #11513 for RFC 8693 & Phantom core support and requires etcd (or v3.19+ standalone). |

---

## 2. Gateway Candidate Comparison Matrix

| Candidate | Runtime | Fit Rating | License Risk | Legacy & Phantom | RFC 8693 | Human OIDC + BCL | OPA & ABAC | Performance | Memory Footprint | Key Caveat |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Envoy Gateway + Spring STS (Split Plane)** | C++ Edge + Java 21 VT | **Recommended** | 100% OSS (Apache-2.0) | Spring `ext_authz`: legacy, Phantom, Split | Native (Security 7) | Redis session ticket + BCL blocklist | Envoy CEL + pod-local OPA UDS (~0.4 ms) | Sub-ms M2M; ~1–2 ms cached `ext_authz` | Low C++ edge + lean STS pods | Monitor Envoy CVEs (v1.37.6+) and keep M2M/Human routes separate. |
| **Apache APISIX (OSS)** | C (NGINX) + LuaJIT + etcd | Viable Alternative | 100% OSS core (API7 Ent for GUI/RBAC) | Community Lua or Java plugin runner | Excluded (Issue #11513); needs STS | Native `openid-connect` + Redis | Built-in `opa`, `authz-keycloak`, `authz-casbin` | ~18k QPS/core claim | Light NGINX + etcd quorum | Partial K8s Gateway API; HTTP 500 on Redis outage unless `allow_degradation` set. |
| **Spring Cloud Gateway (WebFlux + Security 7)** | JVM (Netty / Reactor) | Baseline | 100% OSS (Apache-2.0) | Custom `GatewayFilterFactory` + Redis | Native (Security 7 Auth Server) | Native `oauth2Login` + Spring Session + BCL | Spring `AuthorizationManager` + OPA | Up to ~40k RPS tuned; blocks on blocking SDK | >1 GB idle; slow HPA cold starts | No K8s `GatewayClass`; Security 7.0 OSS EOL Dec 31, 2026. |
| **kgateway (CNCF / ex-Gloo)** | C++ Envoy + Go + Rust | Viable Alternative | OSS core + Solo Gloo commercial | Custom `ext_authz` / `GatewayExtension` | External STS via `ext_authz` | `GatewayExtension` (cookie caveats) | Native JWT claims + OPA / `ext_authz` | Fast C++ Envoy + Rust mutations | Low C++ Envoy baseline | Fixed filter order validates JWT before `ext_authz`—blocks rewriting legacy headers first. |
| **Kong Gateway (OSS vs. Ent)** | C (NGINX) + LuaJIT | Avoid (Paywall / Risk) | High ($30k–$50k+/yr Ent paywall) | Phantom Token Ent-only | Ent-only | Ent-only | RBAC & audit paywalled | 9k–30k RPS conflicting reports | ~500 MB + PostgreSQL | Critical identity features paywalled; KIC v3.5.3 sync issues noted. |
| **KrakenD (CE vs. Ent)** | Go Binary | Avoid (Paywall / Risk) | High (71 Ent-only rows) | Not native; warns vs. external auth calls | Not supported | No browser OIDC / JWE | RBAC/ABAC Ent-only | Up to 50k req/s unauth; halves w/ auth | ~100 MB (100 routes) | Full redeploy per route/tenant; unsuitable for dynamic multi-tenant auth. |
| **Traefik Proxy (OSS vs. Hub)** | Go Binary | Avoid (Paywall / Risk) | Medium-High (OIDC/WAF in Hub) | External ForwardAuth HTTP hop | Not supported | OSS needs `oauth2-proxy` | ForwardAuth HTTP hop (OSS) | ~11k–12k req/s | ~150 MB (100 routes) | Gateway API namespace-isolation defect and rollout drops. |

---

## 3. Six-Phase Implementation Roadmap

### Phase 01 — Inventory Legacy `access-token` & Future Auth Contracts *(Days 1–2)*
- **Goal**: Catalog every App A legacy remote auth endpoint, JWT signing key/claim schema, M2M partner scope, and corporate IdP before writing CRDs.
- **Deliverables**:
  - Map legacy JWT claims (`sub`, `tenant`, `role`) → `X-Tenant-Id`, `X-Principal-Id`, `X-Capabilities`.
  - Confirm which clients send the legacy field in cookies vs. `Authorization: Bearer` vs. custom headers and lock down stripping allowlists.
  - Freeze pure Java 21 `modules/auth-core` (`AuthStrategy`, `AuthContext`, `AuthDecision`) with zero Spring/Envoy/Redis imports.
- **Pitfall Guard**: Never import Spring Security, Envoy protobuf stubs, or Redis clients inside `auth-core`.

### Phase 02 — Stand Up Envoy Gateway Perimeter & Isolated `HTTPRoute`s *(Days 3–4)*
- **Goal**: Deploy Envoy Gateway (v1.9+ / Envoy v1.37.6+) with separate `HTTPRoute` definitions for M2M, Legacy v1, Human BFF, and STS.
- **Deliverables**:
  - `HTTPRoute/m2m-partner-ingest-v2`: local `jwt_authn` + CEL (`write:partner_data`).
  - `HTTPRoute/legacy-access-token-v1`: `/api/v1` and `X-Auth-Vendor: legacy-v1` with unconditional stripping of `X-Tenant-Id` and `X-Principal-Id`.
  - `BackendTrafficPolicy`: global Redis rate limiting keyed by verified `X-Tenant-Id` + `X-Principal-Id`.
- **Command**:
  ```bash
  kubectl apply -f infra/envoy-gateway/httproutes-and-policies.yaml
  kubectl apply -f infra/envoy-gateway/backendtrafficpolicy-ratelimit.yaml
  ```
- **Pitfall Guard**: Never combine Human OIDC routes and direct M2M Bearer JWT routes on the same `HTTPRoute`.

### Phase 03 — Build Spring Boot / Security 7 `ext_authz` Dispatcher & Legacy Adapter *(Days 5–7)*
- **Goal**: Implement `EnvoyExtAuthzGrpcService` auto-discovering ordered `List<AuthStrategy>` beans and wire `LegacyAccessTokenStrategy` on Java 21 Virtual Threads.
- **Deliverables**:
  - Enable `spring.threads.virtual.enabled=true` and `-Djdk.tracePinnedThreads=short`.
  - Hash raw legacy JWTs with SHA-256 before caching normalized `AuthPrincipal` records in Redis (TTL ≤ 120s).
  - Verify `extAuth.failOpen: false` so unreachable `ext_authz` fails closed.
- **Pitfall Guard**: Replace `synchronized` I/O blocks in legacy HTTP clients with `ReentrantLock` and avoid `ThreadLocal` leaks across Virtual Threads.

### Phase 04 — Human OIDC Redis Sessions, Back-Channel Logout & Phantom/Split Tokens *(Days 8–10)*
- **Goal**: Close Envoy's cookie-only OIDC gap and keep internal JWT claims off external clients.
- **Deliverables**:
  - Store compact `__Host-cen_sid` session tickets in Redis via Spring Session.
  - Expose `/oidc/backchannel-logout` writing `sid` and `sub+iat` revocation markers checked on every BFF request.
  - Enforce strict `iss` and `alg` allowlists on Split Tokens and RFC 7662 introspection responses.
- **Pitfall Guard**: Scrub client-supplied `Host` and `X-User-*` headers before deriving Phantom/Split Redis cache keys.

### Phase 05 — Spring Security 7 RFC 8693 Token Exchange & Pod-Local OPA (UDS) *(Days 11–13)*
- **Goal**: Centralize delegated token minting in Spring STS and evaluate RBAC/ABAC over a pod-local Unix Domain Socket.
- **Deliverables**:
  - Configure `OAuth2TokenExchangeAuthenticationProvider` for Service A → Service B OBO (`act` + `sub`) downscoped JWT issuance.
  - Mount `emptyDir: { medium: Memory }` at `/run/opa` shared between `auth-sts` and `opa-envoy-plugin`.
  - Lock downstream A/B services to Envoy mTLS peer certificates (`BackendTLSPolicy`).
- **Command**:
  ```bash
  opa test infra/opa/ -v
  docker compose up --build -d
  ```
- **Pitfall Guard**: Avoid Keycloak cross-realm brokering for `client_credentials` RFC 8693 exchange; centralize OBO exchange in Spring Security 7 STS.

### Phase 06 — Observability, Zero-Downtime Draining & KEDA Ceilings *(Days 14–15)*
- **Goal**: Validate resilience under Redis outages, rolling HTTP/2 restarts, and B2B bursts before tenant cutover.
- **Deliverables**:
  - Propagate W3C `traceparent` via OpenTelemetry OTLP while redacting `access-token`, `Authorization`, and `Cookie` from all logs.
  - Alert on Envoy `xdsNACKTotal` and bound Prometheus labels (`tenant_id`, `route`, `auth_strategy`, `failure_reason`).
  - Configure Envoy Shutdown Manager + 15s `preStop` sleep + KEDA `maxReplicaCount` ceiling to shield App A's legacy auth API.
- **Command**:
  ```bash
  kubectl apply -f infra/k8s/deployment-and-keda.yaml
  kubectl rollout restart deploy/cen-auth-sts -n cen-gateway
  ```
- **Pitfall Guard**: Benchmark with real RSA/ECDSA verification, cold Redis misses, and Redis outages—never unauthenticated proxy RPS numbers.

---

## 4. Pilot Acceptance Checklist

- [ ] **Contract — Legacy `access-token` & Future Contract Inventory**: Signed-off claim normalization table + pure Java 21 `auth-core` unit tests passing.
- [ ] **Isolation — M2M and Human Route Separation Verified**: M2M callers with valid Bearer JWT never receive 302 OIDC redirects or `"Jwt is missing"` errors.
- [ ] **Security — Gateway Bypass & Header Spoofing Penetration Test**: 100% of direct bypass calls rejected at TLS layer; 100% of spoofed headers stripped at Envoy.
- [ ] **Resilience — Redis Outage Fail-Closed & Cache-Miss Load Test**: Sensitive routes fail closed (`503`) during Redis outage; Virtual Threads show zero carrier-pinning events.
- [ ] **Security — Cross-Replica OIDC Back-Channel Logout Propagation**: Replayed session returns `401 Unauthorized` across all replicas within `<100 ms`.
- [ ] **Draining — Zero-Downtime Rolling Drain & KEDA Ceiling Validation**: Zero 502/503 drops during rollout; legacy auth API QPS stays within ceiling.
