#!/usr/bin/env node
// arcfeed-deploy: deploy GitHub's main to the Cloud Run service, built from the repo Dockerfile.
//   scripts/arcfeed-deploy             run the checks, then deploy
//   scripts/arcfeed-deploy --dry-run   run the checks and print the gcloud command, change nothing
//   scripts/arcfeed-deploy --json      one JSON object on stdout instead of text
// Settings come from the environment or from .env.deploy (gitignored):
//   ARCFEED_GCP_PROJECT, ARCFEED_GCP_ACCOUNT (required), ARCFEED_GCP_REGION (us-east1), ARCFEED_SERVICE (arcfeed)
// Exit codes: 0 deployed (or dry run with all checks passing), 1 deploy failed, 2 bad config, 3 a check failed.
// It never enables an API or creates a secret: it names what is missing and stops.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED_APIS = ['run.googleapis.com', 'cloudbuild.googleapis.com', 'artifactregistry.googleapis.com'];
const SECRET_ENV = {
  ARCFEED_GITHUB_ISSUES_TOKEN: 'arcfeed-github-issues-token',
  GEMINI_API_KEY: 'arcfeed-gemini-api-key',
};

export function readDeployConfig(env) {
  const need = (key) => {
    const value = env[key]?.trim();
    if (!value) throw new Error(`${key} is not set (environment or .env.deploy)`);
    return value;
  };
  return {
    project: need('ARCFEED_GCP_PROJECT'),
    account: need('ARCFEED_GCP_ACCOUNT'),
    region: env.ARCFEED_GCP_REGION?.trim() || 'us-east1',
    service: env.ARCFEED_SERVICE?.trim() || 'arcfeed',
  };
}

export function buildDeployCommand(config) {
  const secrets = Object.entries(SECRET_ENV)
    .map(([envName, secret]) => `${envName}=${secret}:latest`)
    .join(',');
  return [
    'gcloud', 'run', 'deploy', config.service, '--source=.',
    `--project=${config.project}`, `--account=${config.account}`, `--region=${config.region}`,
    // AI Studio deployed with its own start command and base image; clear both so the Dockerfile CMD runs.
    '--command=', '--args=', '--clear-base-image',
    '--update-labels=managed-by=github',
    `--update-secrets=${secrets}`,
    '--quiet',
  ];
}

export function evaluateChecks(state) {
  const missingApis = REQUIRED_APIS.filter((api) => !state.enabledApis.includes(api));
  const missingSecrets = Object.values(SECRET_ENV).filter((s) => !state.secrets.includes(s));
  return [
    { name: 'on-main', ok: state.branch === 'main', detail: `branch is ${state.branch}` },
    { name: 'clean-tree', ok: !state.dirty, detail: state.dirty ? 'uncommitted changes' : 'clean' },
    {
      name: 'matches-github',
      ok: Boolean(state.head) && state.head === state.originHead,
      detail: `local ${String(state.head).slice(0, 7)}, origin/main ${String(state.originHead).slice(0, 7)}`,
    },
    { name: 'apis-enabled', ok: missingApis.length === 0, detail: missingApis.length ? `not enabled: ${missingApis.join(', ')}` : 'ok' },
    { name: 'secrets-exist', ok: missingSecrets.length === 0, detail: missingSecrets.length ? `missing: ${missingSecrets.join(', ')}` : 'ok' },
  ];
}

function loadEnvFile(file, env) {
  if (!existsSync(file)) return env;
  const merged = { ...env };
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
    if (m && merged[m[1]] === undefined) merged[m[1]] = m[2];
  }
  return merged;
}

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function readState(root, config) {
  const git = (...args) => run('git', args, root);
  const gcloud = (...args) => run('gcloud', [...args, `--project=${config.project}`, `--account=${config.account}`, '--quiet'], root);
  git('fetch', '--quiet', 'origin', 'main');
  return {
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
    head: git('rev-parse', 'HEAD'),
    originHead: git('rev-parse', 'origin/main'),
    enabledApis: gcloud('services', 'list', '--enabled', '--format=value(config.name)').split('\n').filter(Boolean),
    secrets: gcloud('secrets', 'list', '--format=value(name.basename())', '--limit=200').split('\n').filter(Boolean),
  };
}

function main(argv) {
  const dryRun = argv.includes('--dry-run');
  const json = argv.includes('--json');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const out = (result, code) => {
    if (json) process.stdout.write(`${JSON.stringify(result)}\n`);
    else {
      for (const c of result.checks ?? []) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
      if (result.command) console.log(`\n${result.command.map((a) => (/[\s,=]/.test(a) && !a.startsWith('--') ? `'${a}'` : a)).join(' ')}`);
      if (result.error) console.error(`\n${result.error}`);
      if (result.url) console.log(`\nDeployed: ${result.url}`);
    }
    process.exit(code);
  };

  let config;
  try {
    config = readDeployConfig(loadEnvFile(path.join(root, '.env.deploy'), process.env));
  } catch (err) {
    out({ ok: false, error: err.message }, 2);
  }
  const command = buildDeployCommand(config);
  let checks;
  try {
    checks = evaluateChecks(readState(root, config));
  } catch (err) {
    out({ ok: false, dry_run: dryRun, command, error: `could not read state: ${err.stderr?.toString().trim() || err.message}` }, 3);
  }
  const passed = checks.every((c) => c.ok);
  if (dryRun || !passed) out({ ok: passed, dry_run: dryRun, checks, command }, passed ? 0 : 3);

  const deploy = spawnSync(command[0], command.slice(1), { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  if (deploy.status !== 0) out({ ok: false, checks, command, error: 'gcloud run deploy failed' }, 1);
  const url = run('gcloud', ['run', 'services', 'describe', config.service, `--region=${config.region}`,
    `--project=${config.project}`, `--account=${config.account}`, '--format=value(status.url)', '--quiet'], root);
  out({ ok: true, checks, command, url }, 0);
}

// Run only when executed directly (tests import the functions). realpath because ~/Projects may be a symlink.
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) main(process.argv.slice(2));
