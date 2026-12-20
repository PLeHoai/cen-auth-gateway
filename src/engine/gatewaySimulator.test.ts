import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSandboxRequest,
  simulateStrategyFlow,
  STRATEGIES,
} from './gatewaySimulator';

test('legacy access-token strategy strips spoofed headers and normalizes verified claims', () => {
  const result = simulateStrategyFlow('legacy-access-token', 'header-spoof');
  assert.equal(result.httpStatus, 200);
  assert.equal(result.outcome, 'ALLOW');
  assert.equal(result.upstreamHeaders['X-Tenant-Id'], 'acme');
  assert.equal(result.upstreamHeaders['X-Principal-Id'], 'usr_8421');
  assert.equal(result.upstreamHeaders.Cookie, 'theme=light');
  assert.ok(result.strippedHeaders.includes('X-Tenant-Id'));
  assert.ok(result.strippedHeaders.includes('Cookie[access-token]'));
  assert.ok(result.strippedHeaders.includes('Authorization'));
  assert.ok(result.strippedHeaders.includes('access-token'));
});

test('legacy access-token cold cache triggers Virtual Thread call to legacy auth API', () => {
  const nominal = simulateStrategyFlow('legacy-access-token', 'nominal');
  const miss = simulateStrategyFlow('legacy-access-token', 'cache-miss');
  assert.ok(miss.totalLatencyMs > nominal.totalLatencyMs);
  assert.ok(miss.steps.some((step) => step.to === 'legacy-api'));
});

test('M2M ingestion path stays in Envoy C++ and fails closed on Redis outage', () => {
  const nominal = simulateStrategyFlow('m2m-jwt', 'nominal');
  assert.equal(nominal.httpStatus, 200);
  assert.equal(
    nominal.steps.some((step) => step.to === 'spring-sts'),
    false
  );

  const outage = simulateStrategyFlow('m2m-jwt', 'redis-outage-fail-closed');
  assert.equal(outage.httpStatus, 503);
  assert.equal(outage.outcome, 'DENY');
});

test('human OIDC BFF enforces Back-Channel Logout revocation immediately', () => {
  const revoked = simulateStrategyFlow('human-oidc-bff', 'bcl-revoked');
  assert.equal(revoked.httpStatus, 401);
  assert.equal(revoked.outcome, 'DENY');
});

test('OPA sidecar UDS rejects cross-tenant mutation with 403 Forbidden', () => {
  const denied = simulateStrategyFlow('opa-abac-uds', 'tenant-mismatch');
  assert.equal(denied.httpStatus, 403);
  assert.equal(denied.outcome, 'DENY');
  assert.ok(denied.steps.some((step) => step.protocol === 'gRPC UDS'));
});

test('sandbox evaluator validates access-token JWT format and blocks spoofed tenants', () => {
  const badLegacy = evaluateSandboxRequest({
    method: 'GET',
    path: '/api/v1/orders',
    accessToken: 'not-a-jwt',
    authorization: '',
    authVendor: 'legacy-v1',
    sessionCookie: '',
    spoofedTenantId: 'tenant-evil',
    targetTenantParam: 'acme',
    faultMode: 'nominal',
  });
  assert.equal(badLegacy.httpStatus, 401);
  assert.ok(badLegacy.strippedSpoofedHeaders.includes('X-Tenant-Id'));

  const validLegacy = evaluateSandboxRequest({
    method: 'GET',
    path: '/api/v1/orders',
    accessToken: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c3JfODQyMSJ9.sig',
    authorization: '',
    authVendor: 'legacy-v1',
    sessionCookie: '',
    spoofedTenantId: 'tenant-evil',
    targetTenantParam: 'acme',
    faultMode: 'nominal',
  });
  assert.equal(validLegacy.httpStatus, 200);
  assert.equal(validLegacy.injectedTrustHeaders['X-Tenant-Id'], 'acme');

  const crossTenant = evaluateSandboxRequest({
    method: 'DELETE',
    path: '/api/v1/orders/42',
    accessToken: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c3JfODQyMSJ9.sig',
    authorization: '',
    authVendor: 'legacy-v1',
    sessionCookie: '',
    spoofedTenantId: '',
    targetTenantParam: 'globex',
    faultMode: 'nominal',
  });
  assert.equal(crossTenant.httpStatus, 403);
  assert.equal(crossTenant.outcome, 'DENY');
});

test('every declared strategy simulates cleanly in nominal mode', () => {
  for (const strategy of STRATEGIES) {
    const res = simulateStrategyFlow(strategy.id, 'nominal');
    assert.equal(res.httpStatus, 200);
    assert.ok(res.steps.length >= 4);
  }
});

test('configurable legacy cookie field and selectable fallback modes enforce precedence and scrubbing', () => {
  const jwtCookie = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJjb29raWUifQ.sig1';
  const jwtBearer = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJiZWFyZXIifQ.sig2';
  const jwtHeader = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJoZWFkZXIifQ.sig3';

  // 1. Cookie primary wins even when Bearer and custom header are present, preserving unrelated cookies
  const cookieHit = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: `legacy_jwt=${jwtCookie}; theme=light`,
      accessToken: jwtHeader,
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'both' }
  );
  assert.equal(cookieHit.httpStatus, 200);
  assert.equal(cookieHit.matchedLegacySource, 'cookie');
  assert.equal(cookieHit.sanitizedHeaders.Cookie, 'theme=light');
  assert.ok(cookieHit.strippedSpoofedHeaders.includes('Cookie[legacy_jwt]'));
  assert.ok(cookieHit.strippedSpoofedHeaders.includes('Authorization'));
  assert.ok(cookieHit.strippedSpoofedHeaders.includes('legacy_jwt'));

  // 2. NONE mode rejects Bearer and custom header fallbacks cleanly
  const strictRejected = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: 'theme=light',
      accessToken: jwtHeader,
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'none' }
  );
  assert.equal(strictRejected.httpStatus, 401);
  assert.match(strictRejected.reason, /NONE/);

  // 3. AUTHORIZATION_BEARER accepts Bearer on legacy route but ignores custom header
  const bearerHit = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: '',
      accessToken: '',
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'authorization-bearer' }
  );
  assert.equal(bearerHit.httpStatus, 200);
  assert.equal(bearerHit.matchedLegacySource, 'authorization-bearer');
  assert.ok(bearerHit.strippedSpoofedHeaders.includes('Authorization'));

  const headerIgnored = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: '',
      accessToken: jwtHeader,
      authorization: '',
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'authorization-bearer' }
  );
  assert.equal(headerIgnored.httpStatus, 401);
  assert.match(headerIgnored.reason, /AUTHORIZATION_BEARER/);

  // 4. CUSTOM_HEADER accepts custom header fallback and ignores Bearer
  const customHit = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: '',
      accessToken: jwtHeader,
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'header' }
  );
  assert.equal(customHit.httpStatus, 200);
  assert.equal(customHit.matchedLegacySource, 'header');
  assert.ok(customHit.strippedSpoofedHeaders.includes('legacy_jwt'));

  // 5. Modern M2M route stays isolated even when BOTH fallback is active
  const m2mIsolated = evaluateSandboxRequest(
    {
      method: 'POST',
      path: '/api/v2/ingest/events',
      legacyCookieHeader: '',
      accessToken: '',
      authorization: `Bearer ${jwtBearer}`,
      authVendor: '',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'both' }
  );
  assert.equal(m2mIsolated.httpStatus, 200);
  assert.equal(m2mIsolated.strategyUsed, 'm2m-jwt');
});

test('configurable legacy cookie field and selectable fallback modes enforce precedence and scrubbing', () => {
  const jwtCookie = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJjb29raWUifQ.sig1';
  const jwtBearer = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJiZWFyZXIifQ.sig2';
  const jwtHeader = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJoZWFkZXIifQ.sig3';

  // 1. Cookie primary wins even when Bearer and custom header are present, preserving unrelated cookies
  const cookieHit = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: `legacy_jwt=${jwtCookie}; theme=light`,
      accessToken: jwtHeader,
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'both' }
  );
  assert.equal(cookieHit.httpStatus, 200);
  assert.equal(cookieHit.matchedLegacySource, 'cookie');
  assert.equal(cookieHit.sanitizedHeaders.Cookie, 'theme=light');
  assert.ok(cookieHit.strippedSpoofedHeaders.includes('Cookie[legacy_jwt]'));
  assert.ok(cookieHit.strippedSpoofedHeaders.includes('Authorization'));
  assert.ok(cookieHit.strippedSpoofedHeaders.includes('legacy_jwt'));

  // 2. NONE mode rejects Bearer and custom header fallbacks cleanly
  const strictRejected = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: 'theme=light',
      accessToken: jwtHeader,
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'none' }
  );
  assert.equal(strictRejected.httpStatus, 401);
  assert.match(strictRejected.reason, /NONE/);

  // 3. AUTHORIZATION_BEARER accepts Bearer on legacy route but ignores custom header
  const bearerHit = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: '',
      accessToken: '',
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'authorization-bearer' }
  );
  assert.equal(bearerHit.httpStatus, 200);
  assert.equal(bearerHit.matchedLegacySource, 'authorization-bearer');
  assert.ok(bearerHit.strippedSpoofedHeaders.includes('Authorization'));

  const headerIgnored = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: '',
      accessToken: jwtHeader,
      authorization: '',
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'authorization-bearer' }
  );
  assert.equal(headerIgnored.httpStatus, 401);
  assert.match(headerIgnored.reason, /AUTHORIZATION_BEARER/);

  // 4. CUSTOM_HEADER accepts custom header fallback and ignores Bearer
  const customHit = evaluateSandboxRequest(
    {
      method: 'GET',
      path: '/api/v1/orders',
      legacyCookieHeader: '',
      accessToken: jwtHeader,
      authorization: `Bearer ${jwtBearer}`,
      authVendor: 'legacy-v1',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'header' }
  );
  assert.equal(customHit.httpStatus, 200);
  assert.equal(customHit.matchedLegacySource, 'header');
  assert.ok(customHit.strippedSpoofedHeaders.includes('legacy_jwt'));

  // 5. Modern M2M route stays isolated even when BOTH fallback is active
  const m2mIsolated = evaluateSandboxRequest(
    {
      method: 'POST',
      path: '/api/v2/ingest/events',
      legacyCookieHeader: '',
      accessToken: '',
      authorization: `Bearer ${jwtBearer}`,
      authVendor: '',
      sessionCookie: '',
      spoofedTenantId: '',
      targetTenantParam: 'acme',
      faultMode: 'nominal',
    },
    { fieldName: 'legacy_jwt', fallbackSource: 'both' }
  );
  assert.equal(m2mIsolated.httpStatus, 200);
  assert.equal(m2mIsolated.strategyUsed, 'm2m-jwt');
});
