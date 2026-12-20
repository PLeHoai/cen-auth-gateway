# `cen-auth-gateway` Architecture Workbench

An interactive React + TypeScript architecture workbench documenting and simulating a **split-plane authentication and authorization gateway** built on **Envoy Gateway**, **Spring Boot / Spring Security 7 (`ext_authz` + STS)**, **Pod-local OPA over Unix Domain Sockets (UDS)**, and **Redis**.

> All documentation presented in the TypeScript UI is mirrored directly in this repository's Markdown files so teams can review flows, routing rules, technology trade-offs, scope decisions, and rollout steps directly on GitHub. For a **dynamic, interactive view** of this documentation (with animated sequence playback, fault simulation, live request testing, and configurable legacy env previews), run the Vite app locally — see [Running the Interactive Workbench Locally](#running-the-interactive-workbench-locally).

---

## Documentation Index

| Document | Covers (Matches Workbench UI Tab) |
| :--- | :--- |
| **[Flows, Sequence Diagrams & Routing](docs/auth-flows-and-routing.md)** | All 6 Mermaid sequence diagrams, fault handling, header anti-spoofing diff, legacy env configuration, and the 5 isolated Envoy `HTTPRoute` rules |
| **[Auth Scope & Not-Included Backlog](docs/auth-scope-and-backlog.md)** | 6 active baseline strategies, 8 deferred strategies, 1 simulated-only (`RFC 8705`), and 1 intentionally excluded (`Password Grant`) |
| **[Technology Evaluation & Implementation Guide](docs/tech-evaluation-and-implementation.md)** | Split-plane verdict, 7-gateway comparison matrix, 6-phase implementation roadmap, and pilot acceptance checklist |

---

## Split-Plane Architecture Overview

```mermaid
flowchart LR
    Client["Client / Partner<br/>(Browser · App A · M2M)"]
    Envoy["Envoy Gateway<br/>(K8s Gateway API · C++ L7)"]
    Redis["Redis Cluster<br/>(Sessions · BCL · Cache · Quotas)"]
    STS["Spring Auth STS<br/>(ext_authz gRPC · Security 7 · Java 21 VT)"]
    LegacyAPI["Legacy Auth API<br/>(App A Remote Verifier)"]
    OPA["OPA Sidecar<br/>(Pod-local UDS · Rego PDP)"]
    Upstream["Upstream A / B<br/>(mTLS Private Mesh)"]

    Client -->|"HTTPS / mTLS"| Envoy
    Envoy -->|"M2M fast path<br/>(local JWKS + CEL)"| Upstream
    Envoy -->|"Global RateLimit<br/>(RESP3 TLS)"| Redis
    Envoy -->|"Legacy / BFF / Phantom<br/>(ext_authz gRPC)"| STS
    STS -->|"Session / Cache / BCL"| Redis
    STS -->|"Cache miss<br/>(Virtual Thread)"| LegacyAPI
    STS -->|"ABAC / RBAC<br/>(unix:///run/opa/opa.sock)"| OPA
    Envoy -->|"Verified headers<br/>(HTTP/2 mTLS)"| Upstream
```

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Edge Data Plane** | Envoy Gateway (CNCF, Apache-2.0) | K8s Gateway API `HTTPRoute` isolation, local JWKS + CEL for M2M, tenant-keyed Redis rate limiting, header sanitization |
| **Identity & Adapter Plane** | Spring Boot 3.4 / 4 + Spring Security 7 (Java 21 VT) | `ext_authz` gRPC dispatcher (`List<AuthStrategy>`), legacy JWT mediation, Redis OIDC sessions + Back-Channel Logout, Phantom/Split Token translation, RFC 8693 STS |
| **Policy Decision Plane** | Pod-local OPA (`opa-envoy-plugin` over UDS) | Sub-millisecond Rego RBAC/ABAC tenant isolation over `unix:///run/opa/opa.sock` |
| **State & Cache** | Redis Cluster | Compact BFF sessions, BCL `sid`/`sub+iat` blocklist, SHA-256 token caches, global rate-limit counters |

---

## Active Baseline Auth Strategies

| # | Strategy | Plane | Module / Manifest |
| :-: | :--- | :--- | :--- |
| 1 | **Legacy JWT Strangler Mediation** (configurable cookie/fallback) | Spring STS | `modules/auth-strategy-legacy` |
| 2 | **M2M Client Credentials** (local JWKS + CEL + mTLS) | Envoy Edge | `infra/envoy-gateway` |
| 3 | **Human OIDC PKCE + Redis Session & Back-Channel Logout** | Spring STS | `modules/auth-strategy-oidc-phantom` |
| 4 | **Phantom Token (RFC 7662) & Split Token (SHA-256)** | Spring STS | `modules/auth-strategy-oidc-phantom` |
| 5 | **RFC 8693 On-Behalf-Of Token Exchange** | Spring STS | `auth-sts-server` |
| 6 | **Multi-Tenant RBAC / ABAC via Pod-Local OPA (UDS)** | Policy / PDP | `infra/opa` |

---

## Legacy Token Environment Configuration

The legacy JWT field name and fallback transport are bound via Spring `@ConfigurationProperties(prefix = "cen.auth.legacy")` (`LegacyAuthProperties`) rather than hardcoded constants.

| Environment Variable | Default | Accepted Values / Behavior |
| :--- | :--- | :--- |
| `LEGACY_ACCESS_TOKEN_FIELD_NAME` | `access-token` | Any valid HTTP cookie/header token name (`[!#$%&'*+\-.^_`\|~0-9A-Za-z]+`). Used as primary `Cookie` key and custom fallback header name. |
| `LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE` | `BOTH` | `NONE` (cookie only) · `AUTHORIZATION_BEARER` (cookie → `Authorization: Bearer <jwt>`, legacy-route scoped) · `CUSTOM_HEADER` (cookie → custom header) · `BOTH` (cookie → Bearer → custom header). |

**Safety guarantees:**
- `Authorization: Bearer` fallback only activates for legacy-classified requests (`/api/v1/` or `X-Auth-Vendor: legacy-v1`) with 3-segment JWTs, keeping modern M2M/v2 JWTs and opaque Phantom/Split tokens isolated.
- Raw legacy credentials (only the configured cookie key, enabled custom header, and consumed `Authorization` header) are scrubbed before upstream dispatch while unrelated cookies pass through.

---

## Envoy `HTTPRoute` Summary

| Priority | Route Name | Match | Auth Mode | Upstream (mTLS) |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `m2m-partner-ingest-v2` | `/api/v2/ingest` | M2M Client Credentials + local JWKS + CEL (zero `ext_authz` hop) | `ingestion-service-b:8443` |
| 2 | `sts-rfc8693-token-exchange` | `/oauth2/token` | RFC 8693 Token Exchange (Spring Security 7 STS) | `cen-auth-sts:8080` |
| 3 | `human-dashboard-bff` | `/bff/` | OIDC PKCE + Redis Session Ticket + Back-Channel Logout | `dashboard-api-a:8443` |
| 4 | `legacy-access-token-v1` | `/api/v1/` or `X-Auth-Vendor: legacy-v1` | Legacy JWT in `Cookie[<field>]` + selectable fallback | `app-a-core:8443` |
| 5 | `external-phantom-split-v2` | `/api/v2/partner` | Phantom Token (RFC 7662) or Split Token (SHA-256) | `partner-service-b:8443` |

---

## Monorepo Blueprint Layout (Generated by UI)

The **Monorepo** tab lets you inspect, copy, and download a runnable bootstrap script (`bootstrap-cen-auth-gateway.sh`) containing:

- **Repository Root**: `.gitignore` (Spring Boot Maven + IntelliJ IDEA + Vite), `settings.gradle.kts`, `docker-compose.yml`
- **`docs/`**: `auth-strategies-scope-and-backlog.md`
- **`modules/auth-core`**: Pure Java 21 `AuthStrategy.java` and `AuthModels.java` (zero Spring/Envoy/Redis dependencies)
- **`modules/auth-strategy-legacy`**: `LegacyAuthProperties.java` and `LegacyAccessTokenStrategy.java`
- **`modules/auth-strategy-oidc-phantom`**: `PhantomAndSplitTokenStrategy.java`
- **`modules/auth-sts-server`**: `EnvoyExtAuthzGrpcService.java` and `SecurityTokenServiceConfig.java`
- **`infra/envoy-gateway`**: `httproutes-and-policies.yaml` and `backendtrafficpolicy-ratelimit.yaml`
- **`infra/opa`**: `policy.rego`
- **`infra/k8s`**: `deployment-and-keda.yaml`

---

## Running the Interactive Workbench Locally

```bash
# Install dependencies
npm install

# Start Vite dev server on http://localhost:3000
npm run dev

# Run TypeScript type check
npm run lint

# Run simulator & monorepo blueprint unit tests
npx tsx --test src/engine/gatewaySimulator.test.ts src/data/monorepoFiles.test.ts

# Production build
npm run build
```

### Workbench Views

- **Flow & Sequence** — Interactive topology SVG, step-by-step sequence diagram playback, fault scenarios (`header-spoof`, `cache-miss`, `bcl-revoked`, `redis-outage-fail-closed`, `tenant-mismatch`), and header normalization diff.
- **Routing & Sandbox** — Envoy `HTTPRoute` table and live request builder testing cookie primary, Bearer/header fallback precedence, route isolation, spoofing removal, and OPA ABAC checks.
- **Monorepo** — Module filter, file viewer, copy buttons, live legacy env parameterization, and bootstrap script export.
- **Scope & Backlog** — Plane-by-plane coverage map and filterable backlog of deferred, simulated-only, and excluded strategies.
- **Tech Evaluation** — Split-plane architectural verdict and filterable 7-gateway comparison matrix.
- **Implementation** — 6-phase rollout roadmap and interactive pilot acceptance checklist (persisted in `localStorage`).
