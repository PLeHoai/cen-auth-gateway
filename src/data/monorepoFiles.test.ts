import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonorepoFiles,
  generateMonorepoBootstrapScript,
  MONOREPO_FILES,
} from './monorepoFiles';
import { DEFERRED_STRATEGIES } from './deferredStrategies';

test('monorepo bootstrap script includes all modules, scope docs, and valid heredoc delimiters', () => {
  const script = generateMonorepoBootstrapScript(MONOREPO_FILES);
  assert.ok(script.startsWith('#!/usr/bin/env bash'));
  assert.ok(script.includes('docs/auth-strategies-scope-and-backlog.md'));
  assert.ok(script.includes('modules/auth-core/src/main/java/com/cen/auth/core/AuthStrategy.java'));
  assert.ok(script.includes('LegacyAuthProperties.java'));
  assert.ok(script.includes('LegacyAccessTokenStrategy.java'));
  assert.ok(script.includes('httproutes-and-policies.yaml'));
  assert.ok(script.includes('infra/opa/policy.rego'));

  const startCount = (script.match(/cat <<'__CEN_EOF__'/g) ?? []).length;
  const endCount = (script.match(/^__CEN_EOF__$/gm) ?? []).length;
  assert.equal(startCount, MONOREPO_FILES.length);
  assert.equal(endCount, MONOREPO_FILES.length);
});

test('scope backlog note documents all key deferred and excluded reference strategies', () => {
  const scopeDoc = MONOREPO_FILES.find((f) => f.id === 'docs-auth-backlog');
  assert.ok(scopeDoc, 'Expected docs/auth-strategies-scope-and-backlog.md in monorepo');
  assert.ok(scopeDoc.content.includes('RFC 9126'));
  assert.ok(scopeDoc.content.includes('SAML 2.0'));
  assert.ok(scopeDoc.content.includes('RP-Initiated Single LogOut'));
  assert.ok(scopeDoc.content.includes('JSON Web Encryption'));
  assert.ok(scopeDoc.content.includes('Password Grant'));
  assert.ok(DEFERRED_STRATEGIES.some((s) => s.status === 'Excluded'));
  assert.ok(DEFERRED_STRATEGIES.some((s) => s.status === 'Simulated Only'));
  assert.ok(DEFERRED_STRATEGIES.filter((s) => s.status === 'Deferred').length >= 7);
});

test('monorepo files parameterize legacy field name and fallback source env vars cleanly', () => {
  const files = buildMonorepoFiles({
    fieldName: 'app_a_jwt',
    fallbackSource: 'authorization-bearer',
  });
  const props = files.find((f) => f.id === 'legacy-auth-properties');
  const models = files.find((f) => f.id === 'auth-models');
  const compose = files.find((f) => f.id === 'docker-compose');
  const envoy = files.find((f) => f.id === 'envoy-httproutes');
  const k8s = files.find((f) => f.id === 'k8s-deployment-keda');
  const grpc = files.find((f) => f.id === 'envoy-ext-authz-grpc');

  assert.ok(props?.content.includes('@DefaultValue("app_a_jwt")'));
  assert.ok(props?.content.includes('@DefaultValue("AUTHORIZATION_BEARER")'));
  assert.ok(models && !models.content.includes('HEADER_LEGACY_ACCESS_TOKEN'));
  assert.ok(compose?.content.includes('LEGACY_ACCESS_TOKEN_FIELD_NAME: "${LEGACY_ACCESS_TOKEN_FIELD_NAME:-app_a_jwt}"'));
  assert.ok(compose?.content.includes('LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE: "${LEGACY_ACCESS_TOKEN_FALLBACK_SOURCE:-AUTHORIZATION_BEARER}"'));
  assert.ok(envoy?.content.includes('# - app_a_jwt # Uncomment when'));
  assert.ok(k8s?.content.includes('name: LEGACY_ACCESS_TOKEN_FIELD_NAME'));
  assert.ok(k8s?.content.includes('value: "app_a_jwt"'));
  assert.ok(k8s?.content.includes('value: "AUTHORIZATION_BEARER"'));
  assert.ok(grpc?.content.includes('stripCookieEntry'));

  const script = generateMonorepoBootstrapScript(files);
  assert.ok(script.includes('app_a_jwt'));
  assert.ok(script.includes('AUTHORIZATION_BEARER'));
});

test('monorepo .gitignore includes Maven-only, IntelliJ, and Vite rules without AI Studio references', () => {
  const gitignore = MONOREPO_FILES.find((f) => f.id === 'root-gitignore');
  assert.ok(gitignore, 'Expected .gitignore entry in monorepo');
  assert.equal(gitignore.path, '.gitignore');
  assert.ok(gitignore.content.includes('target/'));
  assert.ok(gitignore.content.includes('!.mvn/wrapper/maven-wrapper.jar'));
  assert.ok(gitignore.content.includes('.idea/'));
  assert.ok(gitignore.content.includes('*.iml'));
  assert.ok(gitignore.content.includes('dist/'));
  assert.ok(gitignore.content.includes('dist-ssr/'));
  assert.ok(gitignore.content.includes('!.env.example'));
  assert.equal(gitignore.content.toLowerCase().includes('gradle'), false);
  assert.equal(gitignore.content.toLowerCase().includes('aistudio'), false);
  assert.equal(gitignore.content.includes('metadata.json'), false);

  const script = generateMonorepoBootstrapScript(MONOREPO_FILES);
  assert.ok(script.includes('cat <<\'__CEN_EOF__\' > ".gitignore"'));
});
