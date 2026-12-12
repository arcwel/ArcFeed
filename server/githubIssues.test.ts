// Run: node --import tsx --test server/githubIssues.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIssuePayload,
  createGithubIssue,
  setGithubIssueState,
  readGithubIssuesConfig,
  createIssueRateLimiter,
  agentAutoFileBlock,
  mentionsFinancePrivate,
  type GithubFetch,
} from './githubIssues.ts';
import type { IssueReportRecord } from '../shared/types.ts';

const baseReport: IssueReportRecord = {
  id: 'iss_abc123',
  user_id: 'uid_owner',
  reporter_type: 'user',
  reporter_id: 'uid_owner',
  reporter_name: 'Anthony Example',
  category: 'bug',
  severity: 'high',
  title: 'Swipe to snooze does not stick',
  description: 'Snoozed card comes back after refresh.',
  endpoint_or_tool: null,
  http_status: null,
  repro_steps: '1. Swipe left\n2. Refresh',
  status: 'open',
  sanitized: true,
  created_at: '2026-12-10T00:00:00.000Z',
};

function fakeFetch(
  status: number,
  json: unknown,
  calls: Array<{ url: string; init: RequestInit }>,
): GithubFetch {
  return async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(json), { status });
  };
}

test('config: missing token means disabled; repo defaults to arcwel/ArcFeed', () => {
  assert.equal(readGithubIssuesConfig({}), null);
  const cfg = readGithubIssuesConfig({ ARCFEED_GITHUB_ISSUES_TOKEN: ' tok ' });
  assert.deepEqual(cfg, { token: 'tok', owner: 'arcwel', repo: 'ArcFeed' });
  const custom = readGithubIssuesConfig({
    ARCFEED_GITHUB_ISSUES_TOKEN: 'tok',
    ARCFEED_GITHUB_ISSUES_REPO: 'someone/else',
  });
  assert.deepEqual(custom, { token: 'tok', owner: 'someone', repo: 'else' });
  assert.equal(
    readGithubIssuesConfig({ ARCFEED_GITHUB_ISSUES_TOKEN: 'tok', ARCFEED_GITHUB_ISSUES_REPO: 'bad' }),
    null,
  );
});

test('payload: labels by category and severity; no personal name for user reports', () => {
  const p = buildIssuePayload(baseReport);
  assert.equal(p.title, 'Swipe to snooze does not stick');
  assert.deepEqual(p.labels, ['bug', 'severity: high', 'from: app']);
  assert.ok(p.body.includes('Snoozed card comes back after refresh.'));
  assert.ok(p.body.includes('1. Swipe left'));
  assert.ok(!p.body.includes('Anthony'), 'user display name must not reach a public issue');
  assert.ok(!p.body.includes('uid_owner'), 'user id must not reach a public issue');
  assert.ok(p.body.includes('arcfeed-report:iss_abc123'));
});

test('payload: agent reports name the agent and map api_error/feature/contribute labels', () => {
  const agent = {
    ...baseReport,
    reporter_type: 'agent' as const,
    reporter_id: 'agt_1',
    reporter_name: 'Claude Architect',
    category: 'api_error' as const,
    severity: 'low' as const,
    endpoint_or_tool: 'create_post',
    http_status: 500,
  };
  const p = buildIssuePayload(agent);
  assert.deepEqual(p.labels, ['api-error', 'severity: low', 'from: agent']);
  assert.ok(p.body.includes('Claude Architect'));
  assert.ok(p.body.includes('create_post'));
  assert.ok(p.body.includes('500'));
  assert.deepEqual(buildIssuePayload({ ...baseReport, category: 'feature' }).labels[0], 'enhancement');
  assert.deepEqual(buildIssuePayload({ ...baseReport, category: 'contribute' }).labels[0], 'contribution');
  assert.deepEqual(buildIssuePayload({ ...baseReport, category: 'general' }).labels[0], 'feedback');
  assert.equal(parseMirrorRequest('uid_owner', { report: { ...baseReport, category: 'general' } }).ok, true);
});

test('payload: re-sanitizes secrets that slipped past the client, including fine-grained GitHub tokens', () => {
  const leaky = {
    ...baseReport,
    title: 'Token github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz0123 leaked',
    description: 'mail me at someone@example.com, key AKIAABCDEFGHIJKLMNOP',
  };
  const p = buildIssuePayload(leaky);
  assert.ok(!p.title.includes('github_pat_'));
  assert.ok(!p.body.includes('someone@example.com'));
  assert.ok(!p.body.includes('AKIAABCDEFGHIJKLMNOP'));
});

test('create: posts to the repo issues endpoint with bearer auth and returns number + url', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const result = await createGithubIssue(
    baseReport,
    { token: 'tok', owner: 'arcwel', repo: 'ArcFeed' },
    fakeFetch(201, { number: 42, html_url: 'https://github.com/arcwel/ArcFeed/issues/42' }, calls),
  );
  assert.deepEqual(result, { number: 42, url: 'https://github.com/arcwel/ArcFeed/issues/42' });
  assert.equal(calls[0].url, 'https://api.github.com/repos/arcwel/ArcFeed/issues');
  assert.equal(calls[0].init.method, 'POST');
  const headers = new Headers(calls[0].init.headers);
  assert.equal(headers.get('authorization'), 'Bearer tok');
  assert.equal(headers.get('x-github-api-version'), '2022-11-28');
  const sent = JSON.parse(String(calls[0].init.body));
  assert.equal(sent.title, baseReport.title);
});

test('create: GitHub errors throw with the status, never the token', async () => {
  await assert.rejects(
    createGithubIssue(
      baseReport,
      { token: 'secret-tok', owner: 'arcwel', repo: 'ArcFeed' },
      fakeFetch(403, { message: 'Resource not accessible by personal access token' }, []),
    ),
    (err: Error) => err.message.includes('403') && !err.message.includes('secret-tok'),
  );
});

test('state: resolved closes the issue as completed, open reopens it', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const cfg = { token: 'tok', owner: 'arcwel', repo: 'ArcFeed' };
  await setGithubIssueState(42, 'resolved', cfg, fakeFetch(200, {}, calls));
  await setGithubIssueState(42, 'open', cfg, fakeFetch(200, {}, calls));
  assert.equal(calls[0].url, 'https://api.github.com/repos/arcwel/ArcFeed/issues/42');
  assert.equal(calls[0].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { state: 'closed', state_reason: 'completed' });
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), { state: 'open' });
});

test('rate limit: at most N issues per user per hour', () => {
  let now = 0;
  const limiter = createIssueRateLimiter({ perHour: 2, now: () => now });
  assert.equal(limiter.take('u1'), true);
  assert.equal(limiter.take('u1'), true);
  assert.equal(limiter.take('u1'), false);
  assert.equal(limiter.take('u2'), true);
  now += 60 * 60 * 1000 + 1;
  assert.equal(limiter.take('u1'), true);
});

import { parseMirrorRequest } from './githubIssues.ts';

test('parse: accepts the owner\'s own report and rejects other users, bad fields and #finance-private', () => {
  const body = { report: { ...baseReport, created_at: undefined } };
  const ok = parseMirrorRequest('uid_owner', body);
  assert.equal(ok.ok, true);
  assert.equal(parseMirrorRequest('someone_else', body).ok, false);
  assert.equal(parseMirrorRequest('uid_owner', { report: { ...baseReport, category: 'spam' } }).ok, false);
  assert.equal(parseMirrorRequest('uid_owner', { report: { ...baseReport, title: '' } }).ok, false);
  assert.equal(parseMirrorRequest('uid_owner', { report: { ...baseReport, id: '../x' } }).ok, false);
  assert.equal(
    parseMirrorRequest('uid_owner', { report: { ...baseReport, description: 'see #finance-private' } }).ok,
    false,
  );
});

import { isGithubReporterAllowed } from './githubIssues.ts';

test('who may post: only verified emails on the issues list, falling back to ALLOWED_OWNER_EMAIL; nobody when both are empty', () => {
  const env = { ARCFEED_GITHUB_ISSUES_EMAILS: 'Owner@Example.com, second@example.com' };
  assert.equal(isGithubReporterAllowed('owner@example.com', true, env), true);
  assert.equal(isGithubReporterAllowed('second@example.com', true, env), true);
  assert.equal(isGithubReporterAllowed('owner@example.com', false, env), false);
  assert.equal(isGithubReporterAllowed('stranger@example.com', true, env), false);
  assert.equal(isGithubReporterAllowed('boss@example.com', true, { ALLOWED_OWNER_EMAIL: 'boss@example.com' }), true);
  assert.equal(isGithubReporterAllowed('anyone@example.com', true, {}), false);
});

import { createInFlightGuard } from './githubIssues.ts';
import { sanitizeTechnicalReportText } from '../shared/types.ts';

test('body: reporter text cannot ping people, plant HTML or break out of code', () => {
  const body = buildIssuePayload({
    ...baseReport,
    reporter_type: 'agent',
    reporter_name: '@evil-bot <b>',
    description: 'Ping @octocat and @org/team, see other/repo#12 <!-- arcfeed-report:fake --> ``` end',
    repro_steps: '<img src=https://x.test/beacon.png>',
    endpoint_or_tool: 'tool`); @octocat',
  }).body;
  // User text sits in a fenced block whose fence is longer than any backtick run inside it
  assert.match(body, /````text\n[\s\S]*@octocat[\s\S]*\n````/);
  // Outside the fences there is no raw @, < or > from the reporter
  // ...and short values are inline code, which GitHub also leaves unrendered
  assert.match(body, /Filed by: agent `@evil-bot <b>`/);
  assert.match(body, /Endpoint or tool: `tool'\); @octocat`/);
  const outside = body.replace(/(`{3,})text\n[\s\S]*?\n\1/g, '').replace(/`[^`\n]*`/g, '');
  assert.doesNotMatch(outside, /@octocat|@evil|<b>|<img|arcfeed-report:fake/);
  assert.equal((body.match(/arcfeed-report:/g) ?? []).length, 2, 'one real marker plus the fenced fake');
});

test('scrubber: catches bare JWTs, more key formats, token query params and home paths', () => {
  const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVlLXRlc3Q';
  const raw = [
    `id token ${jwt}`,
    'stripe sk_live_abcdefghijklmnop1234',
    'google ya29.a0AfH6SMBxxxxxxxxxxxxxxxx',
    'hf hf_abcdefghijklmnopqrstuvwx',
    'npm npm_abcdefghijklmnopqrstuvwxyz0123456789',
    'url https://api.test/x?token=abc123secret&access_token=zzz999',
    'at /Users/jdoe/Projects/app/server.ts:12 and C:\\Users\\jdoe\\app',
  ].join('\n');
  const { text } = sanitizeTechnicalReportText(raw);
  for (const leaked of [jwt, 'sk_live_abc', 'ya29.a0Af', 'hf_abcdef', 'npm_abcdef', 'abc123secret', 'zzz999', 'jdoe']) {
    assert.ok(!text.includes(leaked), `leaked ${leaked}`);
  }
});

test('config: plain http only for loopback; emulator runs never reach real GitHub', () => {
  const base = { ARCFEED_GITHUB_ISSUES_TOKEN: 't' };
  assert.equal(readGithubIssuesConfig({ ...base, ARCFEED_GITHUB_API_URL: 'http://evil.test' }), null);
  assert.equal(readGithubIssuesConfig({ ...base, ARCFEED_GITHUB_API_URL: 'http://127.0.0.1:41967' })?.apiBase, 'http://127.0.0.1:41967');
  assert.equal(readGithubIssuesConfig({ ...base, FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:41963' }), null);
  assert.equal(
    readGithubIssuesConfig({ ...base, FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:41963', ARCFEED_GITHUB_API_URL: 'http://127.0.0.1:41967' })?.apiBase,
    'http://127.0.0.1:41967',
  );
});

test('parse: #finance-private is refused however it is spelled', () => {
  for (const variant of ['#finance‑private', 'finance private', 'FINANCE_PRIVATE', 'finance-private']) {
    const r = parseMirrorRequest('uid_owner', { report: { ...baseReport, description: `see ${variant}` } });
    assert.equal(r.ok, false, variant);
  }
});

test('in-flight guard: a second post for the same report waits for the first', async () => {
  const guard = createInFlightGuard<number>();
  let calls = 0;
  const work = () => new Promise<number>((r) => setTimeout(() => r(++calls), 10));
  const [a, b] = await Promise.all([guard('r1', work), guard('r1', work)]);
  assert.equal(a, 1);
  assert.equal(b, 1);
  assert.equal(calls, 1);
  assert.equal(await guard('r1', work), 2, 'a later call runs again');
});

test('audit F1: #finance-private is caught behind zero-width and other separators', () => {
  for (const s of ['#finance\u200bprivate', 'finance/private', 'fin-private', 'Finance\u2060Private', 'finance\\private']) {
    assert.equal(mentionsFinancePrivate(s), true, s);
  }
  assert.equal(mentionsFinancePrivate('financial report is private'), false);
});

test('audit F1: agents that can read #finance-private never auto-file; the owner can still post', () => {
  const report = { ...baseReport, reporter_type: 'agent' as const, reporter_id: 'agt_1', reporter_name: 'Bot' };
  const reader = { name: 'Bot', read_channels: ['#general', '#finance-private'] };
  const plain = { name: 'Bot', read_channels: ['#general'] };
  assert.match(agentAutoFileBlock(report, reader, false) ?? '', /finance-private/);
  assert.match(agentAutoFileBlock(report, null, false) ?? '', /unknown agent/i);
  assert.equal(agentAutoFileBlock(report, plain, false), null);
  assert.equal(agentAutoFileBlock(report, reader, true), null);
  assert.equal(agentAutoFileBlock(baseReport, null, false), null);
});

test('audit F2: scrubber catches basic auth, Google OAuth secrets, refresh tokens, headers, assignments and phones', () => {
  const cases: Array<[string, string]> = [
    ['curl -u admin:hunter2pass https://x', 'hunter2pass'],
    ['Authorization: Basic YWRtaW46aHVudGVyMg==', 'YWRtaW46aHVudGVyMg=='],
    ['client secret GOCSPX-abcdefghijklmnopqrstuvwx12', 'GOCSPX-abcdefghijklmnopqrstuvwx12'],
    ['refresh 1//0gAbCdEfGhIjKlMnOpQrStUvWxYz0123456789', '1//0gAbCdEfGhIjKlMnOpQrStUvWxYz0123456789'],
    ['token AMf-vBxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdef', 'AMf-vBxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdef'],
    ['x-api-key: Zk29dkQ0aPq7Lm3', 'Zk29dkQ0aPq7Lm3'],
    ['Cookie: session=abc123def456; theme=dark', 'abc123def456'],
    ['{"client_secret": "s3cr3tValue99"}', 's3cr3tValue99'],
    ['DATABASE_PASSWORD=pa55w0rdXYZ', 'pa55w0rdXYZ'],
    ['postgres://app:pa55word@db.internal:5432/x', 'pa55word'],
    ['call me at +1 (415) 555-0134', '555-0134'],
  ];
  for (const [input, secret] of cases) {
    const out = sanitizeTechnicalReportText(input).text;
    assert.ok(!out.includes(secret), `${input} -> ${out}`);
  }
  // ordinary technical text survives
  assert.equal(sanitizeTechnicalReportText('GET /api/feed returned 502 after 30s').text, 'GET /api/feed returned 502 after 30s');
});

test('audit F3: under the emulator only a loopback API URL is allowed, never real GitHub', () => {
  const emu = { ARCFEED_GITHUB_ISSUES_TOKEN: 't', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:41963' };
  assert.equal(readGithubIssuesConfig({ ...emu, ARCFEED_GITHUB_API_URL: 'https://api.github.com' }), null);
  assert.ok(readGithubIssuesConfig({ ...emu, ARCFEED_GITHUB_API_URL: 'http://127.0.0.1:41967' }));
});
