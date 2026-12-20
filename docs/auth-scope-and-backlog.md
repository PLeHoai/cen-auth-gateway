# Auth Scope & Not-Included Backlog

Detailed reference mirroring the **Scope & Backlog** tab and sidebar summary in the interactive workbench.

---

## Summary Counts

| Status | Count | Description |
| :--- | :-: | :--- |
| **Active Baseline** | 6 | Implemented in the monorepo blueprint & simulated in the UI |
| **Deferred** | 8 | Documented for future phases with clean extension points |
| **Simulated Only** | 1 | Shown in flow narrative (`RFC 8705`), not yet codified in YAML/Java |
| **Excluded** | 1 | Intentionally prohibited (`OAuth 2.0 Password Grant`) |

---

## 1. Included in Initial Baseline (6)

| Strategy | Execution Plane | Module / Manifest |
| :--- | :--- | :--- |
| Legacy JWT (`access-token` configurable via env) Strangler Mediation | Spring STS | `modules/auth-strategy-legacy` |
| M2M Client Credentials (Local JWKS + CEL + mTLS) | Envoy Edge | `infra/envoy-gateway` |
| Human OIDC PKCE + Redis Session & Back-Channel Logout | Spring STS | `modules/auth-strategy-oidc-phantom` |
| Phantom Token (RFC 7662) & Split Token (SHA-256) | Spring STS | `modules/auth-strategy-oidc-phantom` |
| RFC 8693 On-Behalf-Of Token Exchange | Spring STS | `auth-sts-server` |
| Multi-Tenant RBAC / ABAC via Pod-Local OPA (UDS) | Policy / PDP | `infra/opa` |

---

## 2. Deferred, Simulated-Only & Excluded Strategies (10)

| Strategy | RFC / Standard | Status | Target Plane | Why Not Included | Future Extension Point | Adoption Trigger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **API Key & HTTP Basic Authentication** | Envoy `SecurityPolicy` (`apiKey` / `basicAuth`) | Deferred | Envoy Edge | Lower priority than legacy JWT and OAuth 2.0 M2M flows; handled natively at Envoy without Spring code. | Add dedicated Envoy `SecurityPolicy` (`apiKey` or `basicAuth`) on isolated `HTTPRoute` manifests. | Legacy webhooks or monitors unable to adopt OAuth 2.0 Client Credentials. |
| **RFC 8705 Certificate-Bound Access Tokens** | RFC 8705 (`cnf.x5t#S256`) | Simulated Only | Envoy Edge | Visualized in M2M narrative, but CEL thumbprint matching and STS cert-binding are not yet codified in YAML/Java. | Add `x-forwarded-client-cert` thumbprint validation in Envoy CEL and Spring Security 7 `x509CertificateThumbprint` customizer. | High-assurance M2M ingestion requiring sender-constrained proof-of-possession tokens. |
| **SAML 2.0 & Corporate IdP Brokering** | SAML 2.0 · Okta · Entra ID · Google SSO | Deferred | Spring STS | Workforce federation requires per-tenant metadata exchange and IdP provisioning beyond the baseline. | Enable `spring-security-saml2-service-provider` and OIDC client registration in `modules/auth-sts-server`. | Onboarding enterprise B2B tenants requiring federated corporate SSO. |
| **Pushed Authorization Requests (PAR)** | RFC 9126 · OAuth 2.1 Draft | Deferred | Spring STS | Initial dashboard pilot uses standard OIDC Authorization Code Flow with PKCE. | Enable PAR endpoint in `OAuth2AuthorizationServerConfigurer` (`SecurityTokenServiceConfig`). | FAPI 2.0 or financial-grade OAuth 2.1 compliance mandates. |
| **OIDC RP-Initiated Single LogOut (SLO)** | OIDC RP-Initiated Logout 1.0 | Deferred | Spring STS | Prioritizes instant cross-replica Back-Channel Logout (`sid` / `sub+iat` Redis blocklist) first. | Wire `OidcClientInitiatedLogoutSuccessHandler` targeting upstream `end_session_endpoint`. | When sign-out must also terminate upstream corporate IdP browser sessions. |
| **JSON Web Encryption (JWE)** | RFC 7516 (JWE) | Deferred | Spring STS | Phantom and Split Token patterns already hide internal claims from public clients without JWE key-rotation overhead. | Add a pluggable `JweDecryptionStrategy` implementing `AuthStrategy` in `modules/auth-core`. | Partner contracts mandating encrypted JWT payloads over untrusted intermediaries. |
| **`private_key_jwt` Client Auth & Auto Renewal** | RFC 7523 · OIDC Core §9 | Deferred | Spring STS | Pilot STS clients use mTLS or client secrets before migrating to asymmetric JWT assertions. | Configure `ClientAuthenticationMethod.PRIVATE_KEY_JWT` in `RegisteredClientRepository` + Redis refresh scheduler. | Eliminating shared client secrets across external IdP integrations. |
| **Dynamic Multi-Tenant `iss` Resolver** | Spring `JwtIssuerAuthenticationManagerResolver` | Deferred | Spring STS | Current policies validate against a single consolidated STS issuer (`https://sts.cen-gateway.internal`). | Introduce a lazy tenant-to-issuer registry inside `modules/auth-strategy-oidc-phantom`. | Supporting BYO-IdP tenants with distinct external `iss` JWKS endpoints. |
| **Alternative Policy Engines (Cerbos / Casbin / Ory Keto)** | PEP / PDP Alternatives | Deferred | Policy / PDP | Standardized on pod-local OPA (`opa-envoy-plugin` over UDS) to operate one policy language. | Swap `OpaUdsPolicyClient` behind a single `PolicyDecisionPort` interface. | Graph-based relationship permissions (ReBAC) outgrowing stateless Rego ABAC. |
| **OAuth 2.0 Resource Owner Password Grant** | RFC 6749 §4.3 (Removed in OAuth 2.1 / Security 7) | Excluded | Deprecated | Spring Security 7 removed Password Grant and OAuth 2.1 prohibits direct credential sharing. | None. Migrate legacy clients via `LegacyAccessTokenStrategy` to OIDC PKCE. | Never adopt for new integrations. |
