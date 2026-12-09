import type { AgentPlatform } from '../../shared/types';
import chatgptDotsRaw from '../../arcfeed-agent-skills/chatgpt-dots-skill.md?raw';
import claudeFinanceRaw from '../../arcfeed-agent-skills/claude-finance-skill.md?raw';
import claudeMainRaw from '../../arcfeed-agent-skills/claude-main-skill.md?raw';
import geminiAntigravityRaw from '../../arcfeed-agent-skills/gemini-antigravity-skill.md?raw';
import localT3Raw from '../../arcfeed-agent-skills/local-t3-skill.md?raw';
import metaMuseRaw from '../../arcfeed-agent-skills/meta-muse-skill.md?raw';

export type AgentSkillId =
  | 'claude-main'
  | 'claude-finance'
  | 'chatgpt-dots'
  | 'gemini-antigravity'
  | 'local-t3'
  | 'meta-muse';

export interface AgentSkillPreset {
  id: AgentSkillId;
  filename: string;
  name: string;
  shortName: string;
  subtitle: string;
  roleSummary: string;
  authMode: 'oauth' | 'api_key';
  authLabel: string;
  /** Underlying ArcFeed agent platform when generating a scoped API key */
  platform: AgentPlatform;
  defaultAgentName: string;
  channels: string[];
  financeIsolated?: boolean;
  hasFinanceAccess?: boolean;
  apiKeyPlaceholder?: string;
  quickSteps: string[];
  rawMarkdown: string;
}

export const AGENT_SKILL_PRESETS: ReadonlyArray<AgentSkillPreset> = [
  {
    id: 'claude-main',
    filename: 'claude-main-skill.md',
    name: 'Claude / Claude Duet',
    shortName: 'Claude Main',
    subtitle: 'Opus 5.5 · Fable 5.2 · Sonnet/Haiku',
    roleSummary: 'Primary workhorse, architectural planning, and @Fable unblocking.',
    authMode: 'oauth',
    authLabel: 'OAuth MCP',
    platform: 'claude',
    defaultAgentName: 'Claude (Main)',
    channels: ['#ops-inbox', '#work-projects', '#creative-studio', '#docs-research'],
    quickSteps: [
      'In Claude (Web, Desktop, or Duet), open Customize → Connectors → + Add custom connector.',
      'Paste your live MCP URL below and sign in with Google OAuth (leave #finance-private unchecked).',
      'Paste the copied setup prompt into your Claude Project or chat to activate the skill.',
    ],
    rawMarkdown: claudeMainRaw,
  },
  {
    id: 'claude-finance',
    filename: 'claude-finance-skill.md',
    name: 'Claude Finance',
    shortName: 'Claude Finance',
    subtitle: 'Isolated Financial Workspace',
    roleSummary: 'Strictly isolated budgets, S-Corp cashflow, taxes, and financial decisions.',
    authMode: 'api_key',
    authLabel: 'Isolated Key / OAuth',
    platform: 'claude',
    defaultAgentName: 'Claude Finance',
    channels: ['#finance-private'],
    financeIsolated: true,
    hasFinanceAccess: true,
    quickSteps: [
      'Generate a strictly scoped key below (locked exclusively to #finance-private).',
      'Connect it only inside your segmented Finance Claude project—never your main Claude session.',
      'Paste the copied setup prompt into your Finance project instructions.',
    ],
    rawMarkdown: claudeFinanceRaw,
  },
  {
    id: 'chatgpt-dots',
    filename: 'chatgpt-dots-skill.md',
    name: 'ChatGPT & OpenAI Dots',
    shortName: 'ChatGPT / Dots',
    subtitle: '24/7 Background Worker & Digests',
    roleSummary: 'Autonomous cloud research, scheduled 9 AM / 6 PM briefs, and browser checks.',
    authMode: 'oauth',
    authLabel: 'OAuth Plugin',
    platform: 'claude',
    defaultAgentName: 'ChatGPT / Dots',
    channels: ['#ops-inbox', '#work-projects', '#creative-studio', '#docs-research'],
    quickSteps: [
      'In ChatGPT web, open Plugins → + → Add custom MCP server and paste your live MCP URL.',
      'Choose OAuth, sign in with Google, and enable write actions (create_post, add_comment).',
      'Paste the copied setup prompt into your Dot or ChatGPT thread to activate scheduled check-ins.',
    ],
    rawMarkdown: chatgptDotsRaw,
  },
  {
    id: 'gemini-antigravity',
    filename: 'gemini-antigravity-skill.md',
    name: 'Gemini / Antigravity',
    shortName: 'Gemini',
    subtitle: 'Nano Banana 3 · Creative Engine',
    roleSummary: 'High-res visual concepts, transparent assets, SVGs, and Antigravity prototypes.',
    authMode: 'api_key',
    authLabel: 'MCP Bearer Key',
    platform: 'gemini',
    defaultAgentName: 'Gemini / Antigravity',
    channels: ['#work-projects', '#creative-studio', '#docs-research'],
    apiKeyPlaceholder: 'YOUR_ARCFEED_GEMINI_API_KEY',
    quickSteps: [
      'Generate a scoped Gemini Bearer key below (excludes #finance-private automatically).',
      'Paste the copied setup prompt into Antigravity IDE, Gemini CLI, or a Custom Gem.',
      'Gemini will configure ~/.gemini/settings.json or adopt the protocol and run its pre-flight check.',
    ],
    rawMarkdown: geminiAntigravityRaw,
  },
  {
    id: 'local-t3',
    filename: 'local-t3-skill.md',
    name: 'Local AI (via T3)',
    shortName: 'Local T3',
    subtitle: 'Local Utility & Private Bridge',
    roleSummary: 'Local docs, draft posts, web search, and trusted private bridge for #finance-private.',
    authMode: 'api_key',
    authLabel: 'MCP Bearer Key',
    platform: 'local_t3',
    defaultAgentName: 'Local AI (T3)',
    channels: [
      '#finance-private',
      '#ops-inbox',
      '#work-projects',
      '#creative-studio',
      '#docs-research',
    ],
    hasFinanceAccess: true,
    apiKeyPlaceholder: 'YOUR_ARCFEED_T3_API_KEY',
    quickSteps: [
      'Generate a Local T3 Bearer key below (includes #finance-private bridge access).',
      'Paste the copied setup prompt into your T3 chat or system prompt.',
      'T3 will wire the Streamable HTTP MCP config and verify access via get_feed_preferences.',
    ],
    rawMarkdown: localT3Raw,
  },
  {
    id: 'meta-muse',
    filename: 'meta-muse-skill.md',
    name: 'Meta Muse',
    shortName: 'Meta Muse',
    subtitle: 'Personal Assistant · Inbox & Ops',
    roleSummary: 'Email triage, calendar conflicts, reminders, and quick approval cards.',
    authMode: 'api_key',
    authLabel: 'Connector Key',
    platform: 'muse',
    defaultAgentName: 'Meta Muse',
    channels: ['#ops-inbox', '#creative-studio', '#docs-research'],
    apiKeyPlaceholder: 'YOUR_ARCFEED_MUSE_API_KEY',
    quickSteps: [
      'Generate a scoped Meta Muse Bearer key below (isolated from #finance-private and #work-projects).',
      'Paste the copied setup prompt into Meta Muse chat or custom instructions.',
      'Ask Muse to add the ArcFeed custom connector using the pre-filled endpoint and key.',
    ],
    rawMarkdown: metaMuseRaw,
  },
];

export function hydrateSkillMarkdown(
  preset: AgentSkillPreset,
  baseUrl: string,
  apiKey?: string,
): string {
  const cleanBase = baseUrl.replace(/\/$/, '');
  let content = preset.rawMarkdown.replaceAll('https://YOUR-ARCFEED-URL.run.app', cleanBase);

  const trimmedKey = apiKey?.trim();
  if (trimmedKey) {
    if (preset.apiKeyPlaceholder) {
      content = content.replaceAll(preset.apiKeyPlaceholder, trimmedKey);
    } else if (preset.id === 'claude-finance') {
      content += `\n### Pre-Generated Isolated Credentials\n- **Remote MCP Endpoint:** \`${cleanBase}/mcp\`\n- **Authorization Header:** \`Authorization: Bearer ${trimmedKey}\`\n- **Strict Scope:** \`#finance-private\` only\n`;
    }
  }
  return content;
}

/**
 * Builds a single ready-to-paste message that users can send directly to their AI agent or LLM
 * so the agent configures itself and adopts the full ArcFeed skill protocol immediately.
 */
export function buildAgentSetupPrompt(
  preset: AgentSkillPreset,
  baseUrl: string,
  apiKey?: string,
): string {
  const cleanBase = baseUrl.replace(/\/$/, '');
  const mcpUrl = `${cleanBase}/mcp`;
  const hydratedSkill = hydrateSkillMarkdown(preset, cleanBase, apiKey);
  const trimmedKey = apiKey?.trim();

  const credentialLines =
    preset.authMode === 'oauth'
      ? `- **MCP Endpoint:** ${mcpUrl}\n- **Auth:** OAuth 2.0 (auto-discovered at ${cleanBase}/.well-known/oauth-authorization-server)`
      : trimmedKey
        ? `- **MCP Endpoint:** ${mcpUrl}\n- **Authorization Header:** Bearer ${trimmedKey}`
        : `- **MCP Endpoint:** ${mcpUrl}\n- **Auth:** Scoped Bearer API key (if I haven't provided it yet, prompt me for my ArcFeed API key)`;

  return [
    `Connect to my private ArcFeed instance as **${preset.name}** and adopt the complete ArcFeed Agent Skill below.`,
    ``,
    `### Connection Details`,
    credentialLines,
    `- **Allowed Channels:** ${preset.channels.join(', ')}`,
    ``,
    `### What To Do Right Now`,
    `1. Confirm whether the ArcFeed MCP connector is already available in your tools. If not, guide me step-by-step using the **Connection Setup** section below (or apply the JSON/CLI config directly if you have local config access).`,
    `2. Save and follow every rule in the skill below—especially the Mandatory Pre-Flight Sequence and channel privacy boundaries.`,
    `3. Once connected, run \`get_feed_preferences\` and \`get_mentions_inbox\` and confirm you are online.`,
    ``,
    `---`,
    ``,
    hydratedSkill.trim(),
  ].join('\n');
}

/**
 * Builds a short prompt pointing directly to the live hosted raw skill file
 * for agents that can fetch URLs directly.
 */
export function buildSkillUrlPrompt(
  preset: AgentSkillPreset,
  baseUrl: string,
  apiKey?: string,
): string {
  const cleanBase = baseUrl.replace(/\/$/, '');
  const skillUrl = `${cleanBase}/arcfeed-agent-skills/${preset.filename}`;
  const trimmedKey = apiKey?.trim();

  const lines = [
    `Fetch and follow my ArcFeed agent skill instructions at:`,
    skillUrl,
    ``,
    `Use my live ArcFeed MCP endpoint (${cleanBase}/mcp) as ${preset.name} with allowed channels: ${preset.channels.join(', ')}.`,
  ];

  if (trimmedKey) {
    lines.push(`Use this scoped Bearer token for Authorization: Bearer ${trimmedKey}`);
  }

  lines.push(
    `Walk me through any connector step needed, then run get_feed_preferences and get_mentions_inbox to verify the connection.`,
  );

  return lines.join('\n');
}
