/**
 * Mirrors ArcFeed issue reports to GitHub issues so they can be tracked and fixed.
 *
 * The target repo is public, so everything sent is re-sanitized here and the
 * owner's name and uid never leave the server. Agent names are included because
 * they identify which integration hit the problem.
 *
 * Config (env):
 *   ARCFEED_GITHUB_ISSUES_TOKEN  fine-grained token, Issues: read and write, one repo
 *   ARCFEED_GITHUB_ISSUES_REPO   owner/name, defaults to arcwel/ArcFeed
 *   ARCFEED_GITHUB_API_URL       optional, for GitHub Enterprise or a local test double
 */
import {
  sanitizeTechnicalReportText,
  type IssueReportCategory,
  type IssueReportRecord,
  type IssueReportStatus,
} from '../shared/types.ts';

export interface GithubIssuesConfig {
  token: string;
  owner: string;
  repo: string;
  apiBase?: string;
}

export interface GithubIssueRef {
  number: number;
  url: string;
}

export type GithubFetch = (url: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_REPO = 'arcwel/ArcFeed';
const API_BASE = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const MAX_TITLE = 200;
const HOUR_MS = 60 * 60 * 1000;

const CATEGORY_LABEL: Record<IssueReportCategory, string> = {
  bug: 'bug',
  feature: 'enhancement',
  general: 'feedback',
  api_error: 'api-error',
  contribute: 'contribution',
};

const CATEGORY_HEADING: Record<IssueReportCategory, string> = {
  bug: 'Bug report',
  feature: 'Feature request',
  general: 'General feedback',
  api_error: 'API or MCP error',
  contribute: 'Offer to contribute',
};

export function readGithubIssuesConfig(
  env: Record<string, string | undefined> = process.env,
): GithubIssuesConfig | null {
  const token = env.ARCFEED_GITHUB_ISSUES_TOKEN?.trim();
  if (!token) return null;
  const full = env.ARCFEED_GITHUB_ISSUES_REPO?.trim() || DEFAULT_REPO;
  const match = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(full);
  if (!match) return null;
  const apiBase = env.ARCFEED_GITHUB_API_URL?.trim().replace(/\/+$/, '');
  // On the Firebase emulator anyone local can mint a "verified" account, so only a local test double is allowed.
  if (env.FIREBASE_AUTH_EMULATOR_HOST?.trim() && !(apiBase && isLoopbackHttp(apiBase))) return null;
  if (apiBase) {
    // Plain http would send the token in the clear, so it is allowed only for a local test double.
    const secure = /^https:\/\//.test(apiBase);
    if (!secure && !isLoopbackHttp(apiBase)) return null;
    return { token, owner: match[1], repo: match[2], apiBase };
  }
  return { token, owner: match[1], repo: match[2] };
}

function isLoopbackHttp(url: string): boolean {
  return /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/.test(url);
}

/** Runs one job per key at a time; a second caller for the same key gets the first caller's result. */
export function createInFlightGuard<T>(): (key: string, job: () => Promise<T>) => Promise<T> {
  const running = new Map<string, Promise<T>>();
  return (key, job) => {
    const existing = running.get(key);
    if (existing) return existing;
    const p = job().finally(() => running.delete(key));
    running.set(key, p);
    return p;
  };
}

function clean(text: string): string {
  return sanitizeTechnicalReportText(text).text;
}

/** Reporter text goes in a fenced block, where GitHub renders no mentions, links, HTML or comments. */
function fenced(text: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(4, longestRun + 1));
  return `${fence}text\n${text}\n${fence}`;
}

/** Short single-line values (agent name, tool) become inline code with nothing that can escape it. */
function inlineCode(text: string): string {
  return `\`${text.replace(/[`\r\n]/g, "'").slice(0, 160)}\``;
}

export function buildIssuePayload(report: IssueReportRecord): {
  title: string;
  body: string;
  labels: string[];
} {
  const fromAgent = report.reporter_type === 'agent';
  const lines: string[] = [fenced(clean(report.description)), ''];
  if (report.repro_steps.trim()) {
    lines.push('### Steps to reproduce', '', fenced(clean(report.repro_steps)), '');
  }
  const details: string[] = [
    `- Type: ${CATEGORY_HEADING[report.category]}`,
    `- Severity: ${report.severity}`,
    `- Filed by: ${fromAgent ? `agent ${inlineCode(clean(report.reporter_name))}` : 'the ArcFeed app'}`,
  ];
  if (report.endpoint_or_tool) details.push(`- Endpoint or tool: ${inlineCode(clean(report.endpoint_or_tool))}`);
  if (report.http_status !== null) details.push(`- HTTP status: ${report.http_status}`);
  lines.push('### Details', '', ...details, '', `<!-- arcfeed-report:${report.id} -->`);

  return {
    title: clean(report.title).slice(0, MAX_TITLE) || 'Issue report',
    body: lines.join('\n'),
    labels: [
      CATEGORY_LABEL[report.category],
      `severity: ${report.severity}`,
      fromAgent ? 'from: agent' : 'from: app',
    ],
  };
}

async function githubRequest(
  path: string,
  method: 'POST' | 'PATCH',
  payload: unknown,
  config: GithubIssuesConfig,
  fetchImpl: GithubFetch,
): Promise<unknown> {
  const res = await fetchImpl(`${config.apiBase ?? API_BASE}/repos/${config.owner}/${config.repo}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${config.token}`,
      'X-GitHub-Api-Version': API_VERSION,
      'Content-Type': 'application/json',
      'User-Agent': 'arcfeed-issue-bridge',
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => ({}))) as { message?: unknown };
  if (!res.ok) {
    const message = typeof json.message === 'string' ? json.message.slice(0, 200) : 'no message';
    throw new Error(`GitHub ${method} ${path} failed with ${res.status}: ${message}`);
  }
  return json;
}

export async function createGithubIssue(
  report: IssueReportRecord,
  config: GithubIssuesConfig,
  fetchImpl: GithubFetch = fetch,
): Promise<GithubIssueRef> {
  const json = (await githubRequest('/issues', 'POST', buildIssuePayload(report), config, fetchImpl)) as {
    number?: unknown;
    html_url?: unknown;
  };
  if (typeof json.number !== 'number' || typeof json.html_url !== 'string') {
    throw new Error('GitHub returned an issue without a number or URL.');
  }
  return { number: json.number, url: json.html_url };
}

export async function setGithubIssueState(
  issueNumber: number,
  status: IssueReportStatus,
  config: GithubIssuesConfig,
  fetchImpl: GithubFetch = fetch,
): Promise<void> {
  const payload = status === 'resolved' ? { state: 'closed', state_reason: 'completed' } : { state: 'open' };
  await githubRequest(`/issues/${issueNumber}`, 'PATCH', payload, config, fetchImpl);
}

/** Sliding one-hour window per user, so a looping agent cannot flood a public repo. */
export function createIssueRateLimiter(options: { perHour: number; now?: () => number }) {
  const now = options.now ?? Date.now;
  const hits = new Map<string, number[]>();
  return {
    take(userId: string): boolean {
      const t = now();
      const recent = (hits.get(userId) ?? []).filter((at) => t - at <= HOUR_MS);
      if (recent.length >= options.perHour) {
        hits.set(userId, recent);
        return false;
      }
      recent.push(t);
      hits.set(userId, recent);
      return true;
    },
  };
}

const CATEGORIES: IssueReportCategory[] = ['bug', 'feature', 'general', 'api_error', 'contribute'];
const SEVERITIES = ['low', 'medium', 'high'] as const;
const REPORT_ID = /^[A-Za-z0-9_-]{1,128}$/;

function str(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

/** Validates a mirror request from the signed-in owner. Never trusts the client's copy. */
export function parseMirrorRequest(
  uid: string,
  body: unknown,
): { ok: true; report: IssueReportRecord } | { ok: false; error: string } {
  const raw = (body as { report?: Record<string, unknown> } | null)?.report;
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'report is required.' };
  if (raw.user_id !== uid) return { ok: false, error: 'You can only send your own reports.' };
  const id = str(raw.id, 128);
  if (!id || !REPORT_ID.test(id)) return { ok: false, error: 'Invalid report id.' };
  const category = raw.category as IssueReportCategory;
  if (!CATEGORIES.includes(category)) return { ok: false, error: 'Invalid category.' };
  const severity = raw.severity as (typeof SEVERITIES)[number];
  if (!SEVERITIES.includes(severity)) return { ok: false, error: 'Invalid severity.' };
  const title = str(raw.title, 200);
  const description = str(raw.description, 4000);
  if (!title?.trim() || !description?.trim()) return { ok: false, error: 'Title and description are required.' };
  const repro = str(raw.repro_steps ?? '', 2000) ?? '';
  const endpoint = raw.endpoint_or_tool == null ? null : str(raw.endpoint_or_tool, 160);
  const httpStatus =
    typeof raw.http_status === 'number' && Number.isInteger(raw.http_status) ? raw.http_status : null;
  const reporterType = raw.reporter_type === 'agent' ? 'agent' : 'user';
  const reporterName = str(raw.reporter_name, 80) ?? 'Agent';
  const combined = `${title}\n${description}\n${repro}\n${endpoint ?? ''}\n${reporterName}`;
  if (mentionsFinancePrivate(combined)) {
    return { ok: false, error: 'Reports must not mention #finance-private.' };
  }
  return {
    ok: true,
    report: {
      id,
      user_id: uid,
      reporter_type: reporterType,
      reporter_id: typeof raw.reporter_id === 'string' ? raw.reporter_id : uid,
      reporter_name: reporterName,
      category,
      severity,
      title,
      description,
      endpoint_or_tool: endpoint,
      http_status: httpStatus,
      repro_steps: repro,
      status: raw.status === 'resolved' ? 'resolved' : 'open',
      sanitized: true,
      created_at: new Date().toISOString(),
    },
  };
}

function emailList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
}

/**
 * Any verified Google account can sign in to ArcFeed by default, so posting to a public
 * repo with the server's token is limited to an explicit list:
 * ARCFEED_GITHUB_ISSUES_EMAILS, else ALLOWED_OWNER_EMAIL. Empty lists allow nobody.
 */
export function isGithubReporterAllowed(
  email: string,
  emailVerified: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!emailVerified || !email) return false;
  const explicit = emailList(env.ARCFEED_GITHUB_ISSUES_EMAILS);
  const allowed = explicit.length > 0 ? explicit : emailList(env.ALLOWED_OWNER_EMAIL);
  return allowed.includes(email.trim().toLowerCase());
}

/** Matches the private finance channel however it is written: hyphen look-alikes, spaces, underscores, case. */
export function mentionsFinancePrivate(text: string): boolean {
  const flat = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\p{Cf}/gu, '') // zero-width and other invisible format characters
    .replace(/[\s\p{Pd}_.\/\\\u00ad\u2212]+/gu, '-');
  return /fin(?:ance)?-?private/.test(flat);
}

/**
 * Why an agent's report must wait for the owner instead of filing itself, or null when it may auto-file.
 * An agent that can read #finance-private could paste that channel into a report, and the name check
 * alone cannot catch pasted content, so those agents never auto-file. Unknown agents are held too.
 */
export function agentAutoFileBlock(
  report: Pick<IssueReportRecord, 'reporter_type'>,
  agent: { read_channels: string[] } | null,
  ownerConfirmed: boolean,
): string | null {
  if (report.reporter_type !== 'agent' || ownerConfirmed) return null;
  if (!agent) return 'Unknown agent: the owner has to post this report.';
  if (agent.read_channels.some((c) => mentionsFinancePrivate(c))) {
    return 'This agent can read #finance-private, so the owner has to post its reports.';
  }
  return null;
}
