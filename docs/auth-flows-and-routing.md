# Authentication Flows, Sequence Diagrams & API Routing

Detailed reference mirroring the **Flow & Sequence** and **Routing & Sandbox** tabs in the interactive workbench.

---

## 1. Legacy JWT Strangler Mediation (`legacy-access-token`)

- **Route**: `HTTPRoute/legacy-access-token-v1` (`/api/v1/` or `X-Auth-Vendor: legacy-v1`)
- **Policy**: `SecurityPolicy/ext-authz-legacy + OPA UDS`
- **Spring Components**: `LegacyAuthProperties` + `LegacyAccessTokenStrategy` (Order 10)
- **Supported Fault Scenarios**: `nominal`, `header-spoof`, `cache-miss`, `tenant-mismatch`

```mermaid
sequenceDiagram
    participant C as Client / Partner
    participant E as Envoy Gateway
    participant S as Spring Auth STS
    participant R as Redis Cluster
    participant L as Legacy Auth API
    participant O as OPA Sidecar (UDS)
    participant U as app-a-core:8443

    C->>E: GET /api/v1/orders (Cookie: <field>=eyJ..., theme=light)
    E->>E: Match legacy-v1 route & strip X-Tenant-Id / X-Principal-Id / X-Capabilities
    E->>S: gRPC ext_authz Check(cookie, authorization, custom header, x-auth-vendor)
    Note over S: Precedence: Cookie[<field>] → Authorization: Bearer (legacy-scoped) → Header[<field>]
    S->>R: GET auth:legacy:sha256(token)
    alt Cache Miss (Virtual Thread)
        R-->>S: MISS
        S->>L: POST /legacy/auth/verify (Java 21 VT)
        L-->>S: { userId: "usr_8421", tenant: "acme", legacyRole: "ADMIN" }
        S->>R: SETEX auth:legacy:sha256(token) 120s
    else Cache Hit
        R-->>S: HIT (Normalized AuthPrincipal)
    end
    S->>O: gRPC UDS Evaluate Rego ABAC (unix:///run/opa/opa.sock)
    alt Cross-Tenant Violation
        O-->>S: DENY (tenant_isolation_violation)
        E-->>C: 403 Forbidden (RFC 7807 Problem Details)
    else Authorized
        O-->>S: ALLOW
        E->>U: HTTP/2 mTLS (Cookie[<field>]/fallback scrubbed, theme=light preserved)
    end
```

**Header Mutation:**
- **Stripped**: `X-Tenant-Id`, `X-Principal-Id`, `X-Capabilities`, `Cookie[<field>]`, `Authorization` (when Bearer fallback enabled), `<field>` header (when custom header fallback enabled)
- **Injected**: `X-Tenant-Id`, `X-Principal-Id`, `X-Auth-Strategy: legacy-v1`, `X-Capabilities`

---

## 2. M2M Partner Ingestion (`m2m-jwt`)

- **Route**: `HTTPRoute/m2m-partner-ingest-v2` (`/api/v2/ingest`)
- **Policy**: `SecurityPolicy/m2m-jwt-cel + BackendTrafficPolicy/tenant-ratelimit`
- **Spring Components**: Bypassed on hot path (Spring Auth Server only mints tokens)
- **Supported Fault Scenarios**: `nominal`, `header-spoof`, `redis-outage-fail-closed`

```mermaid
sequenceDiagram
    participant C as Partner M2M
    participant E as Envoy Gateway (C++)
    participant R as Redis Cluster
    participant U as ingestion-service-b:8443

    C->>E: POST /api/v2/ingest/events (mTLS + Bearer ES256 JWT)
    E->>E: Local jwt_authn (cached JWKS) + CEL scope check + strip spoofed headers
    E->>R: Global RateLimit check (tenant_id + client_id)
    alt Redis Outage (failure_mode_deny: true)
        R-->>E: CONNECTION TIMEOUT
        E-->>C: 503 Service Unavailable (Fail-Closed Quota Guard)
    else Within Quota
        R-->>E: 412 / 5000 RPS
        E->>U: HTTP/2 mTLS (claimToHeaders: X-Tenant-Id, X-Principal-Id, X-Scopes)
    end
```

> Dedicated M2M `HTTPRoute` avoids Envoy OIDC redirect conflicts (`"Jwt is missing"`). Rate limits are keyed on verified `tenant_id` + `client_id`, never shared NAT IPs.

---

## 3. Human OIDC PKCE + Redis Session & Back-Channel Logout (`human-oidc-bff`)

- **Route**: `HTTPRoute/human-dashboard-bff` (`/bff/`)
- **Policy**: `SecurityPolicy/ext-authz-bff + Origin CSRF + OPA UDS`
- **Spring Components**: `OidcSessionStrategy` (Order 20) + `BackChannelLogoutController`
- **Supported Fault Scenarios**: `nominal`, `bcl-revoked`, `redis-outage-fail-closed`

```mermaid
sequenceDiagram
    participant B as Browser
    participant E as Envoy Gateway
    participant S as Spring BFF / STS
    participant R as Redis Cluster
    participant O as OPA Sidecar (UDS)
    participant U as dashboard-api-a:8443

    B->>E: GET /bff/dashboard/summary (Cookie: __Host-cen_sid=tkt_...)
    E->>S: Origin CSRF check → ext_authz gRPC Check(Cookie)
    S->>R: GET oidc:sess:tkt_... + EXISTS bcl:revoked:sid:...
    alt Back-Channel Logout Revoked
        R-->>S: REVOKED
        E-->>B: 401 Unauthorized (Expire cookie, re-initiate OIDC PKCE)
    else Redis Outage
        R-->>S: UNREACHABLE
        E-->>B: 503 Service Unavailable (Fail-Closed)
    else Active Session
        R-->>S: ACTIVE
        S->>O: Flatten corporate roles → UI capabilities
        O-->>S: ALLOW
        E->>U: HTTP/2 mTLS (Cookie stripped - X-Principal-Id, X-Tenant-Id, X-Capabilities)
    end
```

---

## 4. Phantom Token (RFC 7662) & Split Token (`phantom-split-token`)

- **Route**: `HTTPRoute/external-phantom-split-v2` (`/api/v2/partner`)
- **Policy**: `SecurityPolicy/ext-authz-phantom-split`
- **Spring Components**: `PhantomTokenStrategy` (Order 30) & `SplitTokenStrategy` (Order 35)
- **Supported Fault Scenarios**: `nominal`, `cache-miss`, `header-spoof`

```mermaid
sequenceDiagram
    participant C as External Client
    participant E as Envoy Gateway
    participant S as Spring Auth STS
    participant R as Redis Cluster
    participant A as Introspection API
    participant U as partner-service-b:8443

    C->>E: GET /api/v2/partner/accounts (Bearer opa_ref_...)
    E->>S: Scrub Host / X-User-* / X-Tenant-Id → ext_authz Check
    S->>R: GET phantom:sha256(token) (or split:sha256(sig))
    alt Cache Miss
        R-->>S: MISS
        S->>A: POST /oauth2/introspect (RFC 7662)
        A-->>S: Internal signed JWT + max-age=60
        S->>R: SETEX phantom:sha256(token) 60s <internal-jwt>
    else Cache Hit
        R-->>S: HIT (iss/alg allowlist verified)
    end
    S-->>E: Swap Authorization → Signed Internal JWT
    E->>U: HTTP/2 mTLS (Internal ES256 JWT + verified tenant headers)
```

---

## 5. RFC 8693 On-Behalf-Of Token Exchange (`token-exchange-rfc8693`)

- **Route**: `HTTPRoute/sts-rfc8693-token-exchange` (`/oauth2/token`)
- **Policy**: `BackendTLSPolicy (mTLS) + Spring Security 7 Token Exchange`
- **Spring Components**: `TokenExchangeConfiguration` + `OAuth2TokenExchangeAuthenticationProvider`
- **Supported Fault Scenarios**: `nominal`, `tenant-mismatch`

```mermaid
sequenceDiagram
    participant A as Service A
    participant E as Envoy Gateway
    participant S as Spring Security 7 STS
    participant O as OPA Sidecar (UDS)
    participant B as Service B

    A->>E: POST /oauth2/token (mTLS, grant_type=token-exchange)
    E->>S: Proxy mTLS request (Envoy does NOT mint tokens)
    S->>O: Verify delegation policy (sub + act → aud=service-b)
    alt Cross-Tenant Delegation
        O-->>S: DENY
        S-->>A: 403 invalid_target
    else Approved
        O-->>S: ALLOW (scope subset verified)
        S-->>A: 200 OK (short-lived ES256 OBO JWT: aud, sub, act)
        A->>B: HTTP/2 mTLS with narrow OBO JWT
    end
```

---

## 6. Multi-Tenant RBAC / ABAC via Pod-Local OPA Sidecar (`opa-abac-uds`)

- **Route**: `HTTPRoute/legacy-access-token-v1`
- **Policy**: `EnvoyExtensionPolicy/opa-uds-pdp + BackendTLSPolicy`
- **Spring Components**: `OpaPolicyDecisionClient` + `CapabilityEnricher`
- **Supported Fault Scenarios**: `nominal`, `tenant-mismatch`, `header-spoof`

```mermaid
sequenceDiagram
    participant C as Client
    participant E as Envoy Gateway (PEP)
    participant S as Spring Auth STS
    participant O as OPA Sidecar (UDS)
    participant U as Upstream Service B

    C->>E: PUT /api/v1/tenants/acme/records/42
    E->>S: Authenticate configured legacy credential → AuthPrincipal
    S-->>E: Verified sub=usr_8421, tenant=acme, roles=[EDITOR]
    E->>O: opa-envoy-plugin Check (unix:///run/opa/opa.sock, ~0.4 ms)
    alt Tenant Mismatch (acme != globex)
        O-->>E: FALSE → DENY
        E-->>C: 403 Forbidden
    else Tenant Matches + Capability Permitted
        O-->>E: TRUE → ALLOW
        E->>U: HTTP/2 mTLS + X-Tenant-Id, X-Principal-Id, X-OPA-Decision-Id, X-Capabilities
    end
```

---

## Envoy `HTTPRoute` Isolation Table

| Priority | Route | Path / Header Match | Envoy Filter Chain | Rate-Limit Key | Target Service | Isolation Note |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `m2m-partner-ingest-v2` | `PathPrefix: /api/v2/ingest` | `jwt_authn` (local JWKS) + CEL + Global RateLimit | `jwt.claim.tenant_id + jwt.claim.client_id` | `ingestion-service-b:8443 (mTLS)` | Prevents human OIDC redirect conflicts (`"Jwt is missing"`). |
| 2 | `sts-rfc8693-token-exchange` | `PathPrefix: /oauth2/token` | mTLS Client Cert + RateLimit → Spring STS | `client_id + grant_type` | `cen-auth-sts:8080` | Keeps token minting inside Spring STS, never Envoy. |
| 3 | `human-dashboard-bff` | `PathPrefix: /bff/` | `ext_authz` gRPC (`OidcSessionStrategy`) + Origin CSRF + OPA UDS | `session.tenant_id + session.sub` | `dashboard-api-a:8443 (mTLS)` | Mitigates Envoy cookie-only OIDC limit & enforces cross-replica BCL. |
| 4 | `legacy-access-token-v1` | `PathPrefix: /api/v1/` · `X-Auth-Vendor=legacy-v1` | Header Strip + `ext_authz` gRPC (`LegacyAccessTokenStrategy`) + OPA UDS | `ext_proc.dynamic_metadata.tenant_id` | `app-a-core:8443 (mTLS)` | Strangler Fig route isolating Bearer fallback from v2 routes. |
| 5 | `external-phantom-split-v2` | `PathPrefix: /api/v2/partner` | Header Strip + `ext_authz` gRPC (Phantom / Split) + OPA UDS | `ext_authz.tenant_id + route` | `partner-service-b:8443 (mTLS)` | External callers never inspect internal tenant roles or claims. |
