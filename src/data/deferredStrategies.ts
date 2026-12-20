export type BacklogStatus = 'Deferred' | 'Simulated Only' | 'Excluded';

export type TargetPlane = 'Envoy Edge' | 'Spring STS' | 'Policy / PDP' | 'Deprecated';

export interface DeferredAuthStrategy {
  id: string;
  name: string;
  rfcOrStandard: string;
  status: BacklogStatus;
  targetPlane: TargetPlane;
  reasonNotIncluded: string;
  futureExtensionPoint: string;
  adoptionTrigger: string;
}

export const DEFERRED_STRATEGIES: DeferredAuthStrategy[] = [
  {
    id: 'api-key-basic',
    name: 'API Key & HTTP Basic Authentication',
    rfcOrStandard: 'Envoy SecurityPolicy (apiKey / basicAuth)',
    status: 'Deferred',
    targetPlane: 'Envoy Edge',
    reasonNotIncluded:
      'Low-priority compared to legacy JWT (`access-token`) and OAuth 2.0 M2M flows; handled natively at Envoy without Spring code.',
    futureExtensionPoint:
      'Add dedicated Envoy `SecurityPolicy` (`apiKey` or `basicAuth`) on isolated `HTTPRoute` manifests.',
    adoptionTrigger: 'Required only if external legacy webhooks or third-party monitors cannot adopt OAuth 2.0 Client Credentials.',
  },
  {
    id: 'saml-corp-idp',
    name: 'SAML 2.0 & Corporate IdP Brokering',
    rfcOrStandard: 'SAML 2.0 · Okta · Entra ID · Google SSO',
    status: 'Deferred',
    targetPlane: 'Spring STS',
    reasonNotIncluded:
      'Enterprise workforce federation requires tenant-specific metadata exchange and IdP provisioning beyond the initial gateway baseline.',
    futureExtensionPoint:
      'Enable `spring-security-saml2-service-provider` and OIDC client registration inside `modules/auth-sts-server`.',
    adoptionTrigger: 'Onboarding enterprise B2B tenants requiring federated corporate SSO login.',
  },
  {
    id: 'par-rfc9126',
    name: 'Pushed Authorization Requests (PAR)',
    rfcOrStandard: 'RFC 9126 · OAuth 2.1 Draft',
    status: 'Deferred',
    targetPlane: 'Spring STS',
    reasonNotIncluded:
      'Initial human dashboard pilot uses standard OIDC Authorization Code Flow with PKCE; PAR adds stricter back-channel request registration.',
    futureExtensionPoint:
      'Enable PAR endpoint in Spring Security 7 `OAuth2AuthorizationServerConfigurer` (`SecurityTokenServiceConfig`).',
    adoptionTrigger: 'FAPI 2.0 or regulated financial-grade OAuth 2.1 compliance mandates.',
  },
  {
    id: 'rp-initiated-slo',
    name: 'OIDC RP-Initiated Single LogOut (SLO)',
    rfcOrStandard: 'OpenID Connect RP-Initiated Logout 1.0',
    status: 'Deferred',
    targetPlane: 'Spring STS',
    reasonNotIncluded:
      'Current architecture prioritizes instant cross-replica Back-Channel Logout (`sid` / `sub+iat` Redis blocklist); front-channel IdP redirect logout is deferred.',
    futureExtensionPoint:
      'Wire `OidcClientInitiatedLogoutSuccessHandler` in `modules/auth-sts-server` pointing to upstream `end_session_endpoint`.',
    adoptionTrigger: 'When human dashboard sign-out must also terminate the upstream corporate IdP browser session.',
  },
  {
    id: 'jwe-tokens',
    name: 'JSON Web Encryption (JWE)',
    rfcOrStandard: 'RFC 7516 (JWE)',
    status: 'Deferred',
    targetPlane: 'Spring STS',
    reasonNotIncluded:
      'Phantom and Split Token patterns already keep internal claims off public clients; JWE adds key-rotation complexity not yet required.',
    futureExtensionPoint:
      'Add a pluggable `JweDecryptionStrategy` implementing `AuthStrategy` in `modules/auth-core` without touching Envoy routes.',
    adoptionTrigger: 'Partner contracts mandating encrypted JWT payloads over untrusted transit intermediaries.',
  },
  {
    id: 'private-key-jwt',
    name: 'private_key_jwt Client Auth & Auto Renewal',
    rfcOrStandard: 'RFC 7523 · OIDC Core §9',
    status: 'Deferred',
    targetPlane: 'Spring STS',
    reasonNotIncluded:
      'Pilot STS clients use mTLS or standard client secrets first; asymmetric JWT client assertions and background token refresh are planned next.',
    futureExtensionPoint:
      'Configure `ClientAuthenticationMethod.PRIVATE_KEY_JWT` in `RegisteredClientRepository` and Redis refresh scheduler.',
    adoptionTrigger: 'Eliminating shared client secrets across external OIDC IdP integrations.',
  },
  {
    id: 'dynamic-multi-iss',
    name: 'Dynamic Multi-Tenant iss Resolver',
    rfcOrStandard: 'Spring JwtIssuerAuthenticationManagerResolver',
    status: 'Deferred',
    targetPlane: 'Spring STS',
    reasonNotIncluded:
      'Current Envoy `SecurityPolicy` and strategies validate against a single consolidated STS issuer (`https://sts.cen-gateway.internal`).',
    futureExtensionPoint:
      'Introduce a lazy tenant-to-issuer registry inside `modules/auth-strategy-oidc-phantom` backed by Redis/config store.',
    adoptionTrigger: 'Supporting bring-your-own-IdP (BYO-IdP) tenants with distinct external `iss` JWKS endpoints.',
  },
  {
    id: 'rfc8705-mtls-bound',
    name: 'RFC 8705 Certificate-Bound Access Tokens',
    rfcOrStandard: 'RFC 8705 (`cnf.x5t#S256`)',
    status: 'Simulated Only',
    targetPlane: 'Envoy Edge',
    reasonNotIncluded:
      'Visualized in the M2M flow narrative, but Envoy CEL `cnf.x5t#S256` thumbprint matching and Spring STS cert-binding are not yet codified in YAML/Java.',
    futureExtensionPoint:
      'Add `x-forwarded-client-cert` thumbprint validation in Envoy CEL and Spring Security 7 `x509CertificateThumbprint` customizer.',
    adoptionTrigger: 'High-assurance M2M ingestion routes requiring sender-constrained proof-of-possession tokens.',
  },
  {
    id: 'alt-pdp-engines',
    name: 'Alternative Policy Engines (Cerbos / Casbin / Ory Keto)',
    rfcOrStandard: 'PEP / PDP Alternatives',
    status: 'Deferred',
    targetPlane: 'Policy / PDP',
    reasonNotIncluded:
      'Standardized on pod-local OPA (`opa-envoy-plugin` over UDS) for the initial build to avoid operating multiple policy languages.',
    futureExtensionPoint:
      'Swap `OpaUdsPolicyClient` behind a single `PolicyDecisionPort` interface if Cerbos or ReBAC (Ory Keto) is needed later.',
    adoptionTrigger: 'Graph-based relationship permissions (ReBAC) that outgrow stateless Rego ABAC policies.',
  },
  {
    id: 'password-grant',
    name: 'OAuth 2.0 Resource Owner Password Grant',
    rfcOrStandard: 'RFC 6749 §4.3 (Removed in OAuth 2.1 / Security 7)',
    status: 'Excluded',
    targetPlane: 'Deprecated',
    reasonNotIncluded:
      'Intentionally excluded—Spring Security 7 removed Password Grant support and OAuth 2.1 prohibits direct credential sharing.',
    futureExtensionPoint:
      'None. Migrate legacy password-posting clients via the Strangler Fig `LegacyAccessTokenStrategy` to OIDC PKCE.',
    adoptionTrigger: 'Never adopt for new integrations.',
  },
];

export const IMPLEMENTED_STRATEGIES_SUMMARY: Array<{
  name: string;
  plane: 'Envoy Edge' | 'Spring STS' | 'Policy / PDP';
  module: string;
}> = [
  {
    name: 'Legacy JWT (`access-token`) Strangler Mediation',
    plane: 'Spring STS',
    module: 'auth-strategy-legacy',
  },
  {
    name: 'M2M Client Credentials (Local JWKS + CEL + mTLS)',
    plane: 'Envoy Edge',
    module: 'envoy-gateway',
  },
  {
    name: 'Human OIDC PKCE + Redis Session & Back-Channel Logout',
    plane: 'Spring STS',
    module: 'auth-strategy-oidc-phantom',
  },
  {
    name: 'Phantom Token (RFC 7662) & Split Token (SHA-256)',
    plane: 'Spring STS',
    module: 'auth-strategy-oidc-phantom',
  },
  {
    name: 'RFC 8693 On-Behalf-Of Token Exchange',
    plane: 'Spring STS',
    module: 'auth-sts-server',
  },
  {
    name: 'Multi-Tenant RBAC / ABAC via Pod-Local OPA (UDS)',
    plane: 'Policy / PDP',
    module: 'infra/opa',
  },
];
