import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeployCommand, evaluateChecks, readDeployConfig } from './arcfeed-deploy.mjs';

const config = { project: 'demo-project', account: 'deployer@example.com', region: 'us-east1', service: 'arcfeed' };

const goodState = {
  branch: 'main',
  dirty: false,
  head: 'abc123',
  originHead: 'abc123',
  enabledApis: ['run.googleapis.com', 'cloudbuild.googleapis.com', 'artifactregistry.googleapis.com'],
  secrets: ['arcfeed-github-issues-token', 'arcfeed-gemini-api-key'],
};

test('builds from the repo Dockerfile and wires both secrets', () => {
  const argv = buildDeployCommand(config);
  assert.deepEqual(argv.slice(0, 5), ['gcloud', 'run', 'deploy', 'arcfeed', '--source=.']);
  assert.ok(argv.includes('--project=demo-project'));
  assert.ok(argv.includes('--account=deployer@example.com'));
  assert.ok(argv.includes('--region=us-east1'));
  assert.ok(argv.includes('--quiet'));
  assert.ok(
    argv.includes(
      '--update-secrets=ARCFEED_GITHUB_ISSUES_TOKEN=arcfeed-github-issues-token:latest,GEMINI_API_KEY=arcfeed-gemini-api-key:latest',
    ),
  );
});

test('clears what AI Studio set so the Dockerfile CMD runs', () => {
  const argv = buildDeployCommand(config);
  assert.ok(argv.includes('--command='));
  assert.ok(argv.includes('--args='));
  assert.ok(argv.includes('--clear-base-image'));
  assert.ok(argv.includes('--update-labels=managed-by=github'));
});

test('all checks pass for a clean main that matches origin', () => {
  const checks = evaluateChecks(goodState);
  assert.ok(checks.every((c) => c.ok), JSON.stringify(checks));
});

test('refuses any branch other than main', () => {
  const checks = evaluateChecks({ ...goodState, branch: 'redesign/brief' });
  assert.equal(checks.find((c) => c.name === 'on-main').ok, false);
});

test('refuses uncommitted changes', () => {
  const checks = evaluateChecks({ ...goodState, dirty: true });
  assert.equal(checks.find((c) => c.name === 'clean-tree').ok, false);
});

test('refuses a main that differs from GitHub', () => {
  const checks = evaluateChecks({ ...goodState, originHead: 'def456' });
  assert.equal(checks.find((c) => c.name === 'matches-github').ok, false);
});

test('names a missing API instead of enabling it', () => {
  const checks = evaluateChecks({ ...goodState, enabledApis: ['run.googleapis.com'] });
  const api = checks.find((c) => c.name === 'apis-enabled');
  assert.equal(api.ok, false);
  assert.match(api.detail, /cloudbuild\.googleapis\.com/);
  assert.match(api.detail, /artifactregistry\.googleapis\.com/);
});

test('names a missing secret', () => {
  const checks = evaluateChecks({ ...goodState, secrets: ['arcfeed-gemini-api-key'] });
  const s = checks.find((c) => c.name === 'secrets-exist');
  assert.equal(s.ok, false);
  assert.match(s.detail, /arcfeed-github-issues-token/);
});

test('config comes from the environment, project and account are required', () => {
  assert.throws(() => readDeployConfig({}), /ARCFEED_GCP_PROJECT/);
  assert.throws(() => readDeployConfig({ ARCFEED_GCP_PROJECT: 'p' }), /ARCFEED_GCP_ACCOUNT/);
  assert.deepEqual(readDeployConfig({ ARCFEED_GCP_PROJECT: 'p', ARCFEED_GCP_ACCOUNT: 'a@b.c' }), {
    project: 'p',
    account: 'a@b.c',
    region: 'us-east1',
    service: 'arcfeed',
  });
});
