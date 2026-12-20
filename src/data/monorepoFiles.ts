import {
  FALLBACK_SOURCE_META,
  getEffectiveLegacyConfig,
  legacyHeaderFallbackEnabled,
} from '../engine/gatewaySimulator';
import type { LegacyTokenConfig } from '../engine/types';

export interface MonorepoFile {
  id: string;
  path: string;
  module:
    | 'root'
    | 'docs'
    | 'modules/auth-core'
    | 'modules/auth-strategy-legacy'
    | 'modules/auth-strategy-oidc-phantom'
    | 'modules/auth-sts-server'
    | 'infra/envoy-gateway'
    | 'infra/opa'
    | 'infra/k8s';
  language: 'kotlin' | 'java' | 'yaml' | 'rego' | 'bash' | 'markdown' | 'gitignore';
  summary: string;
  designNote: string;
  content: string;
}

export function buildMonorepoModules(
  config?: Partial<LegacyTokenConfig>
): Array<{
  id: MonorepoFile['module'];
  label: string;
  role: string;
}> {
  const cfg = getEffectiveLegacyConfig(config);
  const fallbackEnv = FALLBACK_SOURCE_META[cfg.fallbackSource].envValue;
  return [
    { id: 'root', label: 'Repository Root', role: 'Gradle multi-module build & local Compose stack' },
    { id: 'docs', label: 'docs/', role: 'Architecture notes & not-included auth strategy backlog' },
    { id: 'modules/auth-core', label: 'modules/auth-core', role: 'Pure Java 21 contracts — zero Spring / Envoy / Redis deps' },
    {
      id: 'modules/auth-strategy-legacy',
      label: 'modules/auth-strategy-legacy',
      role: `Env-configured \`${cfg.fieldName}\` mediator (fallback: \`${fallbackEnv}\`)`,
    },
    { id: 'modules/auth-strategy-oidc-phantom', label: 'modules/auth-strategy-oidc-phantom', role: 'OIDC Redis BCL + Phantom & Split Token strategies' },
    { id: 'modules/auth-sts-server', label: 'modules/auth-sts-server', role: 'Spring Boot / Security 7 gRPC ext_authz + RFC 8693 STS' },
    { id: 'infra/envoy-gateway', label: 'infra/envoy-gateway', role: 'K8s Gateway API HTTPRoutes, SecurityPolicy & RateLimit' },
    { id: 'infra/opa', label: 'infra/opa', role: 'Pod-local OPA Rego ABAC/RBAC policy over UDS' },
    { id: 'infra/k8s', label: 'infra/k8s', role: 'Zero-downtime drain sidecar, UDS volume & KEDA scaling' },
  ];
}

export const MONOREPO_MODULES = buildMonorepoModules();

export function buildMonorepoFiles(config?: Partial<LegacyTokenConfig>): MonorepoFile[] {
  const cfg = getEffectiveLegacyConfig(config);
  const fallbackMeta = FALLBACK_SOURCE_META[cfg.fallbackSource];
  const includeCustomHeader = legacyHeaderFallbackEnabled(cfg.fallbackSource);
  const customHeaderYamlLine = includeCustomHeader
    ? `      - ${cfg.fieldName} # Active while LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE=${fallbackMeta.envValue}`
    : `      # - ${cfg.fieldName} # Uncomment when LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE=CUSTOM_HEADER or BOTH`;

  return [
    {
      id: 'root-gitignore',
      path: '.gitignore',
      module: 'root',
      language: 'gitignore',
      summary: 'Unified Git ignore rules for Spring Boot (Maven), IntelliJ IDEA, and Vite frontend builds.',
      designNote:
        'Excludes Maven `target/` outputs, all IntelliJ project metadata (`.idea/`, `*.iml`), Vite build/cache artifacts, and local `.env` secrets while keeping `.env.example` and `.mvn/wrapper/maven-wrapper.jar` trackable.',
      content: `# Environment & Secrets
.env*
!.env.example
*.log

# Node & Vite Frontend
node_modules/
build/
dist/
dist-ssr/
.vite/
.cache/
*.local
coverage/
*.tsbuildinfo
npm-debug.log*
yarn-debug.log*
yarn-error.log*
pnpm-debug.log*
.playwright-cli/

# Spring Boot & Java (Maven)
target/
*.class
*.jar
*.war
*.ear
*.nar
!.mvn/wrapper/maven-wrapper.jar
pom.xml.tag
pom.xml.releaseBackup
pom.xml.versionsBackup
pom.xml.next
release.properties
dependency-reduced-pom.xml
buildNumber.properties
.mvn/timing.properties
hs_err_pid*
replay_pid*

# IntelliJ IDEA (All Project Files)
.idea/
*.iml
*.iws
*.ipr
out/

# OS Artifacts
.DS_Store
Thumbs.db
Desktop.ini`,
    },
    {
      id: 'settings-gradle',
      path: 'settings.gradle.kts',
      module: 'root',
      language: 'kotlin',
      summary: 'Multi-module monorepo boundary declaration.',
      designNote:
        'Isolates `auth-core` from Spring, Envoy gRPC, and Redis so new auth strategies can be added as lean plug-in modules without coupling.',
    content: `rootProject.name = "cen-auth-gateway"

include(
    ":modules:auth-core",
    ":modules:auth-strategy-legacy",
    ":modules:auth-strategy-oidc-phantom",
    ":modules:auth-sts-server"
)`,
  },
  {
    id: 'docker-compose',
    path: 'docker-compose.yml',
    module: 'root',
    language: 'yaml',
    summary: 'Local split-plane sandbox running Envoy, Spring ext_authz STS, OPA over shared UDS volume, and Redis.',
    designNote:
      'Mounts a shared tmpfs `/run/opa` volume between Envoy, Spring STS, and OPA so Unix Domain Socket latency matches Kubernetes pod-local sidecars.',
    content: `services:
  envoy:
    image: envoyproxy/envoy:v1.37.6
    ports:
      - "8080:8080"
      - "9901:9901"
    volumes:
      - ./infra/envoy-gateway/envoy-local.yaml:/etc/envoy/envoy.yaml:ro
      - opa_uds:/run/opa
    depends_on:
      - auth-sts-server
      - opa

  auth-sts-server:
    build:
      context: .
      dockerfile: modules/auth-sts-server/Dockerfile
    environment:
      SPRING_THREADS_VIRTUAL_ENABLED: "true"
      SPRING_DATA_REDIS_HOST: "redis"
      LEGACY_AUTH_BASE_URL: "http://legacy-auth-mock:9000"
      LEGACY_ACCESS_TOKEN_FIELD_NAME: "\${LEGACY_ACCESS_TOKEN_FIELD_NAME:-${cfg.fieldName}}"
      LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE: "\${LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE:-${fallbackMeta.envValue}}"
      OPA_UDS_PATH: "/run/opa/opa.sock"
    ports:
      - "9090:9090" # gRPC ext_authz
      - "8081:8081" # OIDC / RFC 8693 STS HTTP
    volumes:
      - opa_uds:/run/opa
    depends_on:
      - redis
      - opa

  opa:
    image: openpolicyagent/opa:1.3.0-envoy
    command:
      - "run"
      - "--server"
      - "--config-file=/config/opa-config.yaml"
      - "/policies/policy.rego"
    volumes:
      - ./infra/opa:/policies:ro
      - ./infra/opa:/config:ro
      - opa_uds:/run/opa

  redis:
    image: redis:7.4-alpine
    command: ["redis-server", "--appendonly", "yes"]
    ports:
      - "6379:6379"

volumes:
  opa_uds:`,
  },
  {
    id: 'docs-auth-backlog',
    path: 'docs/auth-strategies-scope-and-backlog.md',
    module: 'docs',
    language: 'markdown',
    summary: 'Architecture scope note documenting reference auth strategies intentionally deferred or excluded from Phase 1.',
    designNote:
      'Keeps implementation lean during the initial pilot while recording exact extension points (`AuthStrategy`, Envoy `SecurityPolicy`, or Spring STS config) so future additions do not require refactoring.',
    content: `# Auth Strategies Scope & Not-Included Backlog (\`cen-auth-gateway\`)

This document records authentication and authorization strategies mentioned in the
architecture reference that are **not implemented in the initial monorepo release**,
along with where each strategy cleanly plugs in when needed.

---

## 1. Included in Initial Release (Baseline)

| Strategy | Execution Plane | Module / Manifest |
| :--- | :--- | :--- |
| Legacy JWT (\`${cfg.fieldName}\` cookie primary, fallback: \`${fallbackMeta.envValue}\`) | Spring \`ext_authz\` (Java 21 VT) | \`modules/auth-strategy-legacy\` |
| M2M Client Credentials (Local JWKS + CEL + mTLS) | Envoy Gateway (C++ Edge) | \`infra/envoy-gateway\` |
| Human OIDC PKCE + Redis Session + Back-Channel Logout | Spring STS + Redis | \`modules/auth-strategy-oidc-phantom\` |
| Phantom Token (RFC 7662) & Split Token (SHA-256) | Spring \`ext_authz\` + Redis | \`modules/auth-strategy-oidc-phantom\` |
| RFC 8693 On-Behalf-Of Token Exchange | Spring Security 7 STS | \`modules/auth-sts-server\` |
| Multi-Tenant RBAC / ABAC Policy Enforcement | Pod-Local OPA Sidecar (UDS) | \`infra/opa\` |

---

## 2. Not Yet Included (Documented for Future Phases)

### Edge Plane (Envoy Gateway)
- **API Key & HTTP Basic Authentication**
  - *Why deferred:* Lower priority than legacy \`access-token\` and OAuth 2.0 M2M routes.
  - *Future hook:* Add Envoy \`SecurityPolicy\` (\`apiKey\` / \`basicAuth\`) on dedicated \`HTTPRoute\` resources—no Java changes required.
- **RFC 8705 mTLS Certificate-Bound Access Tokens (\`cnf.x5t#S256\`)** *(Simulated in diagrams only)*
  - *Why deferred:* Proof-of-possession thumbprint matching is documented in the M2M narrative but not yet enforced in Envoy CEL or STS token customizers.
  - *Future hook:* Match client cert SHA-256 thumbprint against \`jwt.claims.cnf["x5t#S256"]\` in Envoy \`SecurityPolicy\` CEL.

### Identity & STS Plane (Spring Security 7)
- **SAML 2.0 & Corporate IdP Brokering (Okta, Microsoft Entra ID, Google SSO)**
  - *Why deferred:* Requires per-tenant IdP metadata onboarding workflows beyond the core gateway MVP.
  - *Future hook:* Wire \`spring-security-saml2-service-provider\` and federated OIDC clients in \`modules/auth-sts-server\`.
- **Pushed Authorization Requests (PAR — RFC 9126 / OAuth 2.1)**
  - *Why deferred:* Standard OIDC PKCE covers Phase 1 human dashboard traffic.
  - *Future hook:* Enable PAR in \`SecurityTokenServiceConfig\` via Spring Security 7 \`OAuth2AuthorizationServerConfigurer\`.
- **OIDC RP-Initiated Single LogOut (SLO)**
  - *Why deferred:* Cross-replica Back-Channel Logout (\`sid\` / \`sub+iat\` Redis blocklist) is prioritized first; browser-redirect IdP sign-out is deferred.
  - *Future hook:* Configure \`OidcClientInitiatedLogoutSuccessHandler\` targeting the upstream IdP \`end_session_endpoint\`.
- **JSON Web Encryption (JWE — RFC 7516)**
  - *Why deferred:* Phantom/Split Token translation already prevents internal claim leakage to public clients.
  - *Future hook:* Add a \`JweDecryptionStrategy\` implementing \`AuthStrategy\` in \`modules/auth-core\`.
- **\`private_key_jwt\` Client Authentication & Automatic Token Renewal**
  - *Why deferred:* Initial STS pilot uses mTLS / standard client auth before rotating to asymmetric client JWT assertions.
  - *Future hook:* Set \`ClientAuthenticationMethod.PRIVATE_KEY_JWT\` in \`RegisteredClientRepository\`.
- **Dynamic Multi-Tenant \`iss\` Claim Resolution**
  - *Why deferred:* Phase 1 normalizes tokens through a single STS issuer (\`https://sts.cen-gateway.internal\`).
  - *Future hook:* Add lazy per-tenant issuer resolution (\`JwtIssuerAuthenticationManagerResolver\`) backed by Redis/config store.

### Policy Plane (PDP Alternatives)
- **Cerbos, Casbin, Ory Keto, and Keycloak Authz**
  - *Why deferred:* Standardized on pod-local OPA (\`opa-envoy-plugin\` over UDS) to keep policy operations unified.
  - *Future hook:* Abstract \`OpaUdsPolicyClient\` behind a thin \`PolicyDecisionPort\` if ReBAC (e.g., Ory Keto) is adopted later.

---

## 3. Intentionally Excluded

- **OAuth 2.0 Resource Owner Password Grant (RFC 6749 §4.3)**
  - *Rationale:* Removed in Spring Security 7 and disallowed by OAuth 2.1. Legacy clients must migrate through \`LegacyAccessTokenStrategy\` (Strangler Fig) toward OIDC PKCE or Client Credentials.`,
  },
  {
    id: 'auth-strategy-contract',
    path: 'modules/auth-core/src/main/java/com/cen/auth/core/AuthStrategy.java',
    module: 'modules/auth-core',
    language: 'java',
    summary: 'Single minimal extension interface for all authentication strategies.',
    designNote:
      'Intentionally pragmatic: one interface + Spring bean ordering (`List<AuthStrategy>`). Adding a future vendor or token format only requires implementing this interface—no abstract factories or visitor hierarchies.',
    content: `package com.cen.auth.core;

/**
 * Pluggable authentication strategy evaluated by the ext_authz dispatcher.
 *
 * <p>Implementations must be stateless and safe for concurrent invocation on Java 21
 * Virtual Threads. Registering a Spring {@code @Component} automatically plugs the
 * strategy into the evaluation chain ordered by {@link #order()}.
 */
public interface AuthStrategy {

    /**
     * Lower values execute first (e.g., 10 = Legacy access-token, 20 = OIDC Session,
     * 30 = Phantom Token, 35 = Split Token).
     */
    int order();

    /**
     * Returns {@code true} if this strategy handles the incoming request metadata or credentials.
     */
    boolean supports(AuthContext context);

    /**
     * Authenticates the request and returns a normalized {@link AuthDecision}.
     */
    AuthDecision authenticate(AuthContext context);
}`,
  },
  {
    id: 'auth-models',
    path: 'modules/auth-core/src/main/java/com/cen/auth/core/AuthModels.java',
    module: 'modules/auth-core',
    language: 'java',
    summary: 'Immutable Java 21 records and sealed AuthDecision contract.',
    designNote:
      'Pure Java 21 with zero framework imports. Uses `sealed interface AuthDecision` for exhaustive pattern matching inside the gRPC adapter.',
    content: `package com.cen.auth.core;

import java.util.Map;
import java.util.Optional;
import java.util.Set;

public final class AuthModels {
    private AuthModels() {}

    public static final String HEADER_COOKIE = "cookie";
    public static final String HEADER_AUTHORIZATION = "authorization";
    public static final String HEADER_AUTH_VENDOR = "x-auth-vendor";
    public static final String HEADER_TENANT_ID = "x-tenant-id";
    public static final String HEADER_PRINCIPAL_ID = "x-principal-id";
    public static final String HEADER_AUTH_STRATEGY = "x-auth-strategy";
    public static final String HEADER_CAPABILITIES = "x-capabilities";

    public record AuthContext(
            String method,
            String path,
            Map<String, String> headers,
            String remoteIp) {

        public Optional<String> header(String name) {
            return Optional.ofNullable(headers.get(name.toLowerCase()))
                    .map(String::trim)
                    .filter(v -> !v.isEmpty());
        }
    }

    public record AuthPrincipal(
            String principalId,
            String tenantId,
            String strategyId,
            Set<String> capabilities,
            Optional<String> upstreamBearerJwt) {}

    public sealed interface AuthDecision permits AuthDecision.Allow, AuthDecision.Deny {
        record Allow(AuthPrincipal principal, Map<String, String> extraHeaders)
                implements AuthDecision {}

        record Deny(int httpStatus, String errorCode, String message)
                implements AuthDecision {}
    }
}`,
  },
  {
    id: 'legacy-auth-properties',
    path: 'modules/auth-strategy-legacy/src/main/java/com/cen/auth/legacy/LegacyAuthProperties.java',
    module: 'modules/auth-strategy-legacy',
    language: 'java',
    summary: `Typed Spring @ConfigurationProperties binding LEGACY_ACCESS_TOKEN_FIELD_NAME (default "${cfg.fieldName}") and LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE (default "${fallbackMeta.envValue}").`,
    designNote:
      'Keeps environment variable binding out of `auth-core` and avoids scattered `@Value` literals across strategy and gRPC classes. A 4-value enum cleanly controls fallback precedence without unnecessary factory patterns.',
    content: `package com.cen.auth.legacy;

import java.util.regex.Pattern;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties(prefix = "cen.auth.legacy")
public record LegacyAuthProperties(
        @DefaultValue("${cfg.fieldName}") String tokenFieldName,
        @DefaultValue("${fallbackMeta.envValue}") LegacyTokenFallbackSource fallbackSource) {

    private static final Pattern VALID_TOKEN_NAME =
            Pattern.compile("^[!#$%&'*+\\\\-.^_\`|~0-9A-Za-z]+$");

    public LegacyAuthProperties {
        if (tokenFieldName == null || tokenFieldName.isBlank()
                || !VALID_TOKEN_NAME.matcher(tokenFieldName.trim()).matches()) {
            throw new IllegalArgumentException(
                    "cen.auth.legacy.token-field-name must be a valid HTTP cookie/header token name.");
        }
        tokenFieldName = tokenFieldName.trim();
        fallbackSource = fallbackSource == null ? LegacyTokenFallbackSource.BOTH : fallbackSource;
    }

    public boolean bearerEnabled() {
        return fallbackSource == LegacyTokenFallbackSource.AUTHORIZATION_BEARER
                || fallbackSource == LegacyTokenFallbackSource.BOTH;
    }

    public boolean headerEnabled() {
        return fallbackSource == LegacyTokenFallbackSource.CUSTOM_HEADER
                || fallbackSource == LegacyTokenFallbackSource.BOTH;
    }

    public enum LegacyTokenFallbackSource {
        NONE,
        AUTHORIZATION_BEARER,
        CUSTOM_HEADER,
        BOTH
    }
}`,
  },
  {
    id: 'legacy-strategy',
    path: 'modules/auth-strategy-legacy/src/main/java/com/cen/auth/legacy/LegacyAccessTokenStrategy.java',
    module: 'modules/auth-strategy-legacy',
    language: 'java',
    summary: `Mediates legacy JWT from Cookie["${cfg.fieldName}"] primary with selectable fallback (${fallbackMeta.envValue}) on Virtual Threads.`,
    designNote:
      'Checks the configured cookie key first, then switches on `LegacyTokenFallbackSource`. `Authorization: Bearer` fallback is scoped strictly to legacy routes (`/api/v1/` or `X-Auth-Vendor: legacy-v1`) and 3-segment JWTs so modern M2M/OIDC/Phantom tokens are never intercepted.',
    content: `package com.cen.auth.legacy;

import com.cen.auth.core.AuthModels.*;
import com.cen.auth.core.AuthStrategy;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class LegacyAccessTokenStrategy implements AuthStrategy {

    private static final Logger log = LoggerFactory.getLogger(LegacyAccessTokenStrategy.class);
    private static final Duration CACHE_TTL = Duration.ofSeconds(120);

    private final LegacyAuthProperties properties;
    private final LegacyAuthClient legacyAuthClient;
    private final PrincipalCache principalCache;

    public LegacyAccessTokenStrategy(
            LegacyAuthProperties properties,
            LegacyAuthClient legacyAuthClient,
            PrincipalCache principalCache) {
        this.properties = properties;
        this.legacyAuthClient = legacyAuthClient;
        this.principalCache = principalCache;
    }

    @Override
    public int order() {
        return 10;
    }

    @Override
    public boolean supports(AuthContext context) {
        boolean legacyRoute = isLegacyRoute(context);
        boolean hasCookie = extractCookie(context, properties.tokenFieldName()).isPresent();
        boolean hasCustomHeader = properties.headerEnabled()
                && context.header(properties.tokenFieldName()).isPresent();
        boolean hasScopedBearerJwt = properties.bearerEnabled()
                && legacyRoute
                && extractBearerJwt(context).isPresent();
        return legacyRoute || hasCookie || hasCustomHeader || hasScopedBearerJwt;
    }

    @Override
    public AuthDecision authenticate(AuthContext context) {
        String fieldName = properties.tokenFieldName();
        Optional<String> rawTokenOpt = extractLegacyToken(context, fieldName);
        if (rawTokenOpt.isEmpty()) {
            return new AuthDecision.Deny(401, "missing_legacy_token",
                    "Legacy route requires JWT in cookie '" + fieldName
                            + "' (fallback: " + properties.fallbackSource() + ").");
        }

        String rawJwt = rawTokenOpt.get();
        if (!isThreeSegmentJwt(rawJwt)) {
            return new AuthDecision.Deny(401, "malformed_legacy_jwt",
                    "Legacy credential for '" + fieldName + "' is not a valid 3-segment JWT.");
        }

        // Key cache strictly by SHA-256 of the raw token; never include untrusted Host/X-User headers
        String cacheKey = "auth:legacy:" + sha256(rawJwt);
        AuthPrincipal principal = principalCache.get(cacheKey).orElseGet(() -> {
            // Blocking RestClient call executes safely on Java 21 Virtual Thread
            LegacyVerifyResponse verified = legacyAuthClient.verifyAccessToken(rawJwt);
            AuthPrincipal normalized = new AuthPrincipal(
                    verified.userId(),
                    verified.tenantId(),
                    "legacy-v1",
                    mapLegacyRolesToCapabilities(verified.roles()),
                    Optional.empty());
            principalCache.put(cacheKey, normalized, CACHE_TTL);
            return normalized;
        });

        log.debug("Normalized legacy credential field={} fallback={} tenant={} principal={}",
                fieldName, properties.fallbackSource(), principal.tenantId(), principal.principalId());
        return new AuthDecision.Allow(principal, Map.of());
    }

    private Optional<String> extractLegacyToken(AuthContext context, String fieldName) {
        // 1. Primary: configured cookie field
        Optional<String> fromCookie = extractCookie(context, fieldName);
        if (fromCookie.isPresent()) {
            return fromCookie;
        }

        // 2. Selectable fallback configured via LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE
        return switch (properties.fallbackSource()) {
            case NONE -> Optional.empty();
            case AUTHORIZATION_BEARER -> isLegacyRoute(context)
                    ? extractBearerJwt(context)
                    : Optional.empty();
            case CUSTOM_HEADER -> context.header(fieldName);
            case BOTH -> (isLegacyRoute(context) ? extractBearerJwt(context) : Optional.<String>empty())
                    .or(() -> context.header(fieldName));
        };
    }

    private static boolean isLegacyRoute(AuthContext context) {
        boolean isLegacyPath = context.path() != null && context.path().startsWith("/api/v1/");
        boolean isLegacyVendor = context.header(HEADER_AUTH_VENDOR)
                .map("legacy-v1"::equalsIgnoreCase)
                .orElse(false);
        return isLegacyPath || isLegacyVendor;
    }

    private static Optional<String> extractCookie(AuthContext context, String cookieName) {
        return context.header(HEADER_COOKIE).flatMap(header -> {
            for (String part : header.split(";")) {
                int eq = part.indexOf('=');
                if (eq <= 0) continue;
                String key = part.substring(0, eq).trim();
                if (cookieName.equals(key)) {
                    String val = part.substring(eq + 1).trim();
                    if (!val.isEmpty()) {
                        return Optional.of(val);
                    }
                }
            }
            return Optional.empty();
        });
    }

    private static Optional<String> extractBearerJwt(AuthContext context) {
        return context.header(HEADER_AUTHORIZATION)
                .filter(v -> v.length() > 7 && v.regionMatches(true, 0, "Bearer ", 0, 7))
                .map(v -> v.substring(7).trim())
                .filter(LegacyAccessTokenStrategy::isThreeSegmentJwt);
    }

    private static boolean isThreeSegmentJwt(String token) {
        String[] parts = token.split("\\\\.");
        if (parts.length != 3) return false;
        for (String part : parts) {
            if (part.isEmpty()) return false;
        }
        return true;
    }

    private Set<String> mapLegacyRolesToCapabilities(Set<String> legacyRoles) {
        if (legacyRoles.contains("ADMIN")) {
            return Set.of("orders:read", "orders:write", "users:manage");
        }
        return Set.of("orders:read");
    }

    private static String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}`,
  },
  {
    id: 'phantom-oidc-strategies',
    path: 'modules/auth-strategy-oidc-phantom/src/main/java/com/cen/auth/modern/PhantomAndSplitTokenStrategy.java',
    module: 'modules/auth-strategy-oidc-phantom',
    language: 'java',
    summary: 'Implements Phantom Token (RFC 7662) and Split Token (SHA-256 signature lookup + iss/alg allowlist) plus Redis OIDC Back-Channel Logout.',
    designNote:
      'Enforces strict `iss` and `alg` allowlisting on reassembled Split Tokens to eliminate cache-poisoning substitution vulnerabilities highlighted in the architecture reference.',
    content: `package com.cen.auth.modern;

import com.cen.auth.core.AuthModels.*;
import com.cen.auth.core.AuthStrategy;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Component;

@Component
public class PhantomAndSplitTokenStrategy implements AuthStrategy {

    private static final Set<String> ALLOWED_ALGS = Set.of("ES256", "RS256");
    private static final Set<String> ALLOWED_ISSUERS = Set.of("https://sts.cen-gateway.internal");

    private final RedisTokenStore redisTokenStore;
    private final IntrospectionClient introspectionClient;

    public PhantomAndSplitTokenStrategy(
            RedisTokenStore redisTokenStore, IntrospectionClient introspectionClient) {
        this.redisTokenStore = redisTokenStore;
        this.introspectionClient = introspectionClient;
    }

    @Override
    public int order() {
        return 30;
    }

    @Override
    public boolean supports(AuthContext context) {
        return context.header("authorization")
                .filter(v -> v.startsWith("Bearer "))
                .map(v -> v.substring(7))
                .map(token -> token.startsWith("opa_ref_") || !token.contains("."))
                .orElse(false);
    }

    @Override
    public AuthDecision authenticate(AuthContext context) {
        String externalToken = context.header("authorization").orElseThrow().substring(7).trim();
        String keyHash = sha256(externalToken);

        // 1. Split Token path: client holds only signature segment; gateway caches header.payload
        Optional<String> headerPayload = redisTokenStore.findSplitHeaderPayload("split:" + keyHash);
        if (headerPayload.isPresent()) {
            String reassembledJwt = headerPayload.get() + "." + externalToken;
            return validateAndAllow(reassembledJwt, "split-token");
        }

        // 2. Phantom Token path: exchange opaque reference token via RFC 7662 + Redis TTL cache
        String internalJwt = redisTokenStore.findPhantomJwt("phantom:" + keyHash)
                .orElseGet(() -> {
                    IntrospectionResult res = introspectionClient.introspect(externalToken);
                    if (!res.active()) {
                        return null;
                    }
                    redisTokenStore.savePhantomJwt("phantom:" + keyHash, res.internalJwt(), res.ttl());
                    return res.internalJwt();
                });

        if (internalJwt == null) {
            return new AuthDecision.Deny(401, "invalid_token", "Opaque token inactive or expired.");
        }
        return validateAndAllow(internalJwt, "phantom-token");
    }

    private AuthDecision validateAndAllow(String internalJwt, String mode) {
        VerifiedClaims claims = introspectionClient.verifyAllowlisted(
                internalJwt, ALLOWED_ISSUERS, ALLOWED_ALGS);
        if (redisTokenStore.isBackChannelRevoked(claims.sid(), claims.sub(), claims.iat())) {
            return new AuthDecision.Deny(401, "session_revoked",
                    "Token invalidated via OIDC Back-Channel Logout.");
        }
        AuthPrincipal principal = new AuthPrincipal(
                claims.sub(),
                claims.tenantId(),
                mode,
                claims.capabilities(),
                Optional.of(internalJwt));
        return new AuthDecision.Allow(principal, Map.of("authorization", "Bearer " + internalJwt));
    }

    private static String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}`,
  },
  {
    id: 'envoy-ext-authz-grpc',
    path: 'modules/auth-sts-server/src/main/java/com/cen/auth/sts/EnvoyExtAuthzGrpcService.java',
    module: 'modules/auth-sts-server',
    language: 'java',
    summary: 'gRPC ext_authz server dispatching ordered AuthStrategy beans, enforcing OPA UDS check, and scrubbing configured legacy credentials.',
    designNote:
      `Injects \`LegacyAuthProperties\` so the configured cookie key (\`${cfg.fieldName}\`), enabled custom header, and consumed \`Authorization: Bearer\` header are scrubbed dynamically without hardcoding header literals.`,
    content: `package com.cen.auth.sts;

import com.cen.auth.core.AuthModels.*;
import com.cen.auth.core.AuthStrategy;
import com.cen.auth.legacy.LegacyAuthProperties;
import com.google.rpc.Code;
import com.google.rpc.Status;
import io.envoyproxy.envoy.config.core.v3.HeaderValue;
import io.envoyproxy.envoy.config.core.v3.HeaderValueOption;
import io.envoyproxy.envoy.service.auth.v3.*;
import io.envoyproxy.envoy.type.v3.HttpStatus;
import io.envoyproxy.envoy.type.v3.StatusCode;
import io.grpc.stub.StreamObserver;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

@Service
public class EnvoyExtAuthzGrpcService extends AuthorizationGrpc.AuthorizationImplBase {

    private static final List<String> BASE_HEADERS_TO_STRIP = List.of(
            HEADER_TENANT_ID, HEADER_PRINCIPAL_ID, HEADER_CAPABILITIES);

    private final List<AuthStrategy> strategies;
    private final OpaUdsPolicyClient opaClient;
    private final LegacyAuthProperties legacyProperties;

    public EnvoyExtAuthzGrpcService(
            List<AuthStrategy> strategies,
            OpaUdsPolicyClient opaClient,
            LegacyAuthProperties legacyProperties) {
        this.strategies = strategies.stream()
                .sorted(Comparator.comparingInt(AuthStrategy::order))
                .toList();
        this.opaClient = opaClient;
        this.legacyProperties = legacyProperties;
    }

    @Override
    public void check(CheckRequest request, StreamObserver<CheckResponse> responseObserver) {
        var http = request.getAttributes().getRequest().getHttp();
        AuthContext ctx = new AuthContext(
                http.getMethod(),
                http.getPath(),
                http.getHeadersMap(),
                request.getAttributes().getSource().getAddress().getSocketAddress().getAddress());

        AuthDecision decision = strategies.stream()
                .filter(s -> s.supports(ctx))
                .findFirst()
                .map(s -> s.authenticate(ctx))
                .orElse(new AuthDecision.Deny(401, "unsupported_credentials",
                        "No matching authentication strategy found."));

        CheckResponse response = switch (decision) {
            case AuthDecision.Deny deny -> buildDeny(deny);
            case AuthDecision.Allow allow -> {
                if (!opaClient.isAllowed(allow.principal(), ctx.method(), ctx.path())) {
                    yield buildDeny(new AuthDecision.Deny(403, "policy_denied",
                            "OPA ABAC policy denied request."));
                }
                yield buildAllow(ctx, allow);
            }
        };

        responseObserver.onNext(response);
        responseObserver.onCompleted();
    }

    private CheckResponse buildAllow(AuthContext ctx, AuthDecision.Allow allow) {
        AuthPrincipal p = allow.principal();
        List<String> toRemove = new ArrayList<>(BASE_HEADERS_TO_STRIP);
        if ("legacy-v1".equals(p.strategyId())) {
            if (legacyProperties.headerEnabled()) {
                toRemove.add(legacyProperties.tokenFieldName().toLowerCase());
            }
            if (legacyProperties.bearerEnabled()) {
                toRemove.add(HEADER_AUTHORIZATION);
            }
        }

        OkHttpResponse.Builder ok = OkHttpResponse.newBuilder()
                .addAllHeadersToRemove(toRemove)
                .addHeaders(header(HEADER_TENANT_ID, p.tenantId()))
                .addHeaders(header(HEADER_PRINCIPAL_ID, p.principalId()))
                .addHeaders(header(HEADER_AUTH_STRATEGY, p.strategyId()))
                .addHeaders(header(HEADER_CAPABILITIES, String.join(",", p.capabilities())));

        // Remove only the configured legacy cookie entry while preserving unrelated cookies
        if ("legacy-v1".equals(p.strategyId())) {
            ctx.header(HEADER_COOKIE).ifPresent(rawCookie -> {
                String sanitized = stripCookieEntry(rawCookie, legacyProperties.tokenFieldName());
                if (sanitized.isEmpty()) {
                    ok.addHeadersToRemove(HEADER_COOKIE);
                } else {
                    ok.addHeaders(header(HEADER_COOKIE, sanitized));
                }
            });
        }

        allow.extraHeaders().forEach((k, v) -> ok.addHeaders(header(k, v)));

        return CheckResponse.newBuilder()
                .setStatus(Status.newBuilder().setCode(Code.OK_VALUE).build())
                .setOkResponse(ok.build())
                .build();
    }

    private static String stripCookieEntry(String cookieHeader, String cookieName) {
        return Arrays.stream(cookieHeader.split(";"))
                .map(String::trim)
                .filter(part -> {
                    int eq = part.indexOf('=');
                    return eq <= 0 || !cookieName.equals(part.substring(0, eq).trim());
                })
                .filter(part -> !part.isEmpty())
                .collect(Collectors.joining("; "));
    }

    private CheckResponse buildDeny(AuthDecision.Deny deny) {
        int code = deny.httpStatus() == 403 ? Code.PERMISSION_DENIED_VALUE : Code.UNAUTHENTICATED_VALUE;
        StatusCode statusCode = deny.httpStatus() == 403 ? StatusCode.Forbidden : StatusCode.Unauthorized;
        return CheckResponse.newBuilder()
                .setStatus(Status.newBuilder().setCode(code).setMessage(deny.message()).build())
                .setDeniedResponse(DeniedHttpResponse.newBuilder()
                        .setStatus(HttpStatus.newBuilder().setCode(statusCode).build())
                        .setBody("{\\"error\\":\\"" + deny.errorCode() + "\\",\\"detail\\":\\"" + deny.message() + "\\"}")
                        .build())
                .build();
    }

    private static HeaderValueOption header(String key, String value) {
        return HeaderValueOption.newBuilder()
                .setHeader(HeaderValue.newBuilder().setKey(key).setValue(value).build())
                .setAppendAction(HeaderValueOption.HeaderAppendAction.OVERWRITE_IF_EXISTS_OR_ADD)
                .build();
    }
}`,
  },
  {
    id: 'sts-rfc8693-config',
    path: 'modules/auth-sts-server/src/main/java/com/cen/auth/sts/SecurityTokenServiceConfig.java',
    module: 'modules/auth-sts-server',
    language: 'java',
    summary: 'Spring Security 7 Authorization Server configuration enabling RFC 8693 Token Exchange & Back-Channel Logout.',
    designNote:
      'Leverages Spring Security 7’s consolidated `spring-security-oauth2-authorization-server` module so token minting stays inside the dedicated STS service rather than Envoy.',
    content: `package com.cen.auth.sts;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClient;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClientRepository;
import org.springframework.security.oauth2.server.authorization.client.InMemoryRegisteredClientRepository;
import org.springframework.security.oauth2.server.authorization.config.annotation.web.configurers.OAuth2AuthorizationServerConfigurer;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SecurityTokenServiceConfig {

    @Bean
    SecurityFilterChain authorizationServerFilterChain(HttpSecurity http) throws Exception {
        OAuth2AuthorizationServerConfigurer authorizationServer =
                OAuth2AuthorizationServerConfigurer.authorizationServer();

        return http
                .securityMatcher(authorizationServer.getEndpointsMatcher())
                .with(authorizationServer, server -> server.oidc(Customizer.withDefaults()))
                .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                .build();
    }

    @Bean
    RegisteredClientRepository registeredClientRepository() {
        RegisteredClient serviceAOboClient = RegisteredClient.withId("service-a-obo")
                .clientId("service-a")
                .authorizationGrantType(AuthorizationGrantType.TOKEN_EXCHANGE)
                .scope("ledger:read")
                .scope("orders:read")
                .build();
        return new InMemoryRegisteredClientRepository(serviceAOboClient);
    }
}`,
  },
  {
    id: 'envoy-httproutes',
    path: 'infra/envoy-gateway/httproutes-and-policies.yaml',
    module: 'infra/envoy-gateway',
    language: 'yaml',
    summary: 'Kubernetes Gateway API HTTPRoutes + SecurityPolicies isolating M2M, Legacy `access-token`, and Human BFF traffic.',
    designNote:
      'Separating M2M (`/api/v2/ingest`) and Human BFF (`/bff/`) into distinct HTTPRoutes prevents Envoy Gateway’s "Jwt is missing" conflict while keeping M2M on the zero-hop C++ path.',
    content: `# 1. Isolated M2M Route — Local JWKS + CEL + Fail-Closed RateLimit (Zero JVM Hop)
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: m2m-partner-ingest-v2
  namespace: cen-gateway
spec:
  parentRefs:
    - name: cen-edge-gateway
  rules:
    - matches:
        - path: { type: PathPrefix, value: /api/v2/ingest }
      filters:
        - type: RequestHeaderModifier
          requestHeaderModifier:
            remove: ["X-Tenant-Id", "X-Principal-Id", "X-Capabilities"]
      backendRefs:
        - name: ingestion-service-b
          port: 8443
---
apiVersion: gateway.envoyproxy.io/v1alpha1
kind: SecurityPolicy
metadata:
  name: m2m-jwt-cel-policy
  namespace: cen-gateway
spec:
  targetRefs:
    - group: gateway.networking.k8s.io
      kind: HTTPRoute
      name: m2m-partner-ingest-v2
  jwt:
    providers:
      - name: cen-sts
        issuer: https://sts.cen-gateway.internal
        remoteJWKS:
          uri: https://cen-auth-sts.cen-gateway.svc:8081/oauth2/jwks
        claimToHeaders:
          - claim: tenant_id
            header: X-Tenant-Id
          - claim: sub
            header: X-Principal-Id
  authorization:
    defaultAction: Deny
    rules:
      - name: require-partner-write-scope
        action: Allow
        principal:
          jwt:
            provider: cen-sts
            claims:
              - name: scope
                values: ["write:partner_data"]
---
# 2. Legacy access-token Strangler Route -> Spring ext_authz gRPC
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: legacy-access-token-v1
  namespace: cen-gateway
spec:
  parentRefs:
    - name: cen-edge-gateway
  rules:
    - matches:
        - path: { type: PathPrefix, value: /api/v1 }
        - headers:
            - name: X-Auth-Vendor
              value: legacy-v1
      filters:
        - type: RequestHeaderModifier
          requestHeaderModifier:
            remove: ["X-Tenant-Id", "X-Principal-Id", "X-Capabilities"]
      backendRefs:
        - name: app-a-core
          port: 8443
---
apiVersion: gateway.envoyproxy.io/v1alpha1
kind: SecurityPolicy
metadata:
  name: ext-authz-legacy-and-bff
  namespace: cen-gateway
spec:
  targetRefs:
    - group: gateway.networking.k8s.io
      kind: HTTPRoute
      name: legacy-access-token-v1
    - group: gateway.networking.k8s.io
      kind: HTTPRoute
      name: human-dashboard-bff
  extAuth:
    failOpen: false
    grpc:
      backendRef:
        name: cen-auth-sts
        port: 9090
    headersToExtAuth:
      - cookie
      - authorization
${customHeaderYamlLine}
      - x-auth-vendor
      - origin`,
  },
  {
    id: 'envoy-ratelimit',
    path: 'infra/envoy-gateway/backendtrafficpolicy-ratelimit.yaml',
    module: 'infra/envoy-gateway',
    language: 'yaml',
    summary: 'Distributed Redis global rate limiting keyed by verified tenant_id and principal rather than NAT IP.',
    designNote:
      'Uses Envoy Gateway v1.9+ `urlRef` Secret bindings and explicit tenant-partitioned descriptors so corporate NATs never cause noisy-neighbor throttling.',
    content: `apiVersion: gateway.envoyproxy.io/v1alpha1
kind: BackendTrafficPolicy
metadata:
  name: tenant-aware-ratelimit
  namespace: cen-gateway
spec:
  targetRefs:
    - group: gateway.networking.k8s.io
      kind: HTTPRoute
      name: m2m-partner-ingest-v2
  rateLimit:
    type: Global
    global:
      rules:
        - clientSelectors:
            - headers:
                - name: X-Tenant-Id
                  type: Distinct
                - name: X-Principal-Id
                  type: Distinct
          limit:
            requests: 5000
            unit: Minute`,
  },
  {
    id: 'opa-policy-rego',
    path: 'infra/opa/policy.rego',
    module: 'infra/opa',
    language: 'rego',
    summary: 'Pod-local OPA Rego ABAC + RBAC policy enforcing multi-tenant isolation and capability checks.',
    designNote:
      'Evaluated over Unix Domain Socket (`unix:///run/opa/opa.sock`) for sub-millisecond tail latency; keeps gateway PEP simple while downstream A/B services check record ownership.',
    content: `package cen.authz

import rego.v1

default allow := false

# Allow when tenant matches target resource and principal holds required capability
allow if {
    tenant_isolated
    capability_permitted
}

tenant_isolated if {
    not input.resource.tenant_id
}

tenant_isolated if {
    input.principal.tenant_id == input.resource.tenant_id
}

capability_permitted if {
    input.request.method == "GET"
    some cap in input.principal.capabilities
    endswith(cap, ":read")
}

capability_permitted if {
    input.request.method in {"POST", "PUT", "PATCH", "DELETE"}
    some cap in input.principal.capabilities
    endswith(cap, ":write")
}`,
  },
  {
    id: 'k8s-deployment-keda',
    path: 'infra/k8s/deployment-and-keda.yaml',
    module: 'infra/k8s',
    language: 'yaml',
    summary: 'Pod spec co-locating Spring STS + OPA UDS sidecar with zero-downtime preStop drain and KEDA concurrency scaling.',
    designNote:
      'Caps `maxReplicaCount` in KEDA so B2B bursts cannot overwhelm Application A’s legacy remote auth API, and pairs a 15s `preStop` sleep with `terminationGracePeriodSeconds: 45`.',
    content: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: cen-auth-sts
  namespace: cen-gateway
spec:
  replicas: 3
  selector:
    matchLabels: { app: cen-auth-sts }
  template:
    metadata:
      labels: { app: cen-auth-sts }
    spec:
      terminationGracePeriodSeconds: 45
      volumes:
        - name: opa-uds
          emptyDir: { medium: Memory }
      containers:
        - name: auth-sts
          image: ghcr.io/cen/auth-sts-server:1.0.0
          ports:
            - containerPort: 9090
            - containerPort: 8081
          env:
            - name: JAVA_TOOL_OPTIONS
              value: "-Djdk.tracePinnedThreads=short -XX:MaxRAMPercentage=75.0"
            - name: SPRING_THREADS_VIRTUAL_ENABLED
              value: "true"
            - name: LEGACY_ACCESS_TOKEN_FIELD_NAME
              value: "${cfg.fieldName}"
            - name: LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE
              value: "${fallbackMeta.envValue}"
          volumeMounts:
            - name: opa-uds
              mountPath: /run/opa
          lifecycle:
            preStop:
              exec:
                command: ["/bin/sh", "-c", "sleep 15"]
        - name: opa-sidecar
          image: openpolicyagent/opa:1.3.0-envoy
          args: ["run", "--server", "--addr=unix:///run/opa/opa.sock", "/policies/policy.rego"]
          volumeMounts:
            - name: opa-uds
              mountPath: /run/opa
---
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: cen-auth-sts-keda
  namespace: cen-gateway
spec:
  scaleTargetRef:
    name: cen-auth-sts
  minReplicaCount: 3
  maxReplicaCount: 18 # Protects Application A legacy remote auth API from overload
  triggers:
    - type: prometheus
      metadata:
        serverAddress: http://prometheus.monitoring.svc:9090
        metricName: envoy_ext_authz_inflight
        query: sum(grpc_server_handling_seconds_count{app="cen-auth-sts"})
        threshold: "120"`,
    },
  ];
}

export const MONOREPO_FILES: MonorepoFile[] = buildMonorepoFiles();

export function generateMonorepoBootstrapScript(files: MonorepoFile[]): string {
  const lines: string[] = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    'ROOT_DIR="cen-auth-gateway"',
    'mkdir -p "$ROOT_DIR"',
    'cd "$ROOT_DIR"',
    '',
  ];

  for (const file of files) {
    const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '.';
    if (dir !== '.') {
      lines.push(`mkdir -p "${dir}"`);
    }
    lines.push(`cat <<'__CEN_EOF__' > "${file.path}"`);
    lines.push(file.content);
    lines.push('__CEN_EOF__');
    lines.push('');
  }

  lines.push('echo "Generated cen-auth-gateway monorepo successfully in $(pwd)"');
  return lines.join('\n');
}
