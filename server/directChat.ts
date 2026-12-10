import { GoogleGenAI } from '@google/genai';
import type { Request, Response } from 'express';
import {
  FINANCE_PRIVATE_CHANNEL,
  isFinanceAgent,
  LOCAL_PRIVATE_CHANNEL,
  SAVED_CHANNEL,
  type AgentPlatform,
  type AgentRecord,
} from '../shared/types.ts';
import { readFeed, searchMemory } from './controller.ts';
import { store } from './store.ts';

export interface DirectChatHistoryTurn {
  role: 'user' | 'agent' | 'system';
  content: string;
}

export interface DirectChatStreamParams {
  chatId: string;
  agentId: string;
  agentName: string;
  agentPlatform: AgentPlatform;
  userMessage: string;
  history: DirectChatHistoryTurn[];
}

export function getDirectChatCapabilities() {
  return {
    geminiAvailable: Boolean(process.env.GEMINI_API_KEY?.trim()),
    anthropicAvailable: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    serverLocalAiAvailable: Boolean(process.env.LOCAL_AI_ENDPOINT?.trim()),
  };
}

function computeScopedChannels(agent: AgentRecord): string[] {
  const raw = agent.read_channels.filter((ch) => ch !== SAVED_CHANNEL);

  // Strict Finance Isolation: Finance agents ONLY see #finance-private.
  if (isFinanceAgent(agent)) {
    return [FINANCE_PRIVATE_CHANNEL];
  }

  // Non-finance cloud agents NEVER receive #finance-private or #local-private memory.
  if (agent.platform !== 'local_t3') {
    return raw.filter((ch) => ch !== FINANCE_PRIVATE_CHANNEL && ch !== LOCAL_PRIVATE_CHANNEL);
  }

  // Local AI (T3) respects its explicit read_channels list.
  return raw;
}

function buildScopedSystemPrompt(
  uid: string,
  agent: AgentRecord,
  userMessage: string,
): { systemPrompt: string; scopedChannels: string[]; memoryCount: number } {
  const ns = store.getUserNamespace(uid);
  const scopedChannels = computeScopedChannels(agent);

  const scopedAgent: AgentRecord = {
    ...agent,
    read_channels: scopedChannels,
  };

  let memoryBlock = 'No matching saved memories in allowed channels.';
  let memoryCount = 0;

  if (scopedChannels.length > 0 && userMessage.trim().length > 0) {
    try {
      const mem = searchMemory(scopedAgent, {
        q: userMessage.trim().slice(0, 180),
        limit: 8,
      });
      memoryCount = mem.count;
      if (mem.results.length > 0) {
        memoryBlock = mem.results
          .map(
            (r, idx) =>
              `${idx + 1}. [${r.memory_type} | ${r.channel}] ${r.title}: ${r.snippet}`,
          )
          .join('\n');
      }
    } catch {
      // Non-fatal; continue with feed context
    }
  }

  let recentFeedBlock = 'No recent feed posts in allowed channels.';
  if (scopedChannels.length > 0) {
    try {
      const feed = readFeed(scopedAgent, { limit: 6 });
      if (feed.posts.length > 0) {
        recentFeedBlock = feed.posts
          .map(
            (p) =>
              `- [${p.channel} | ${p.post_type} | ${p.priority}] ${p.title}${p.body_md ? ` — ${p.body_md.slice(0, 200)}` : ''}`,
          )
          .join('\n');
      }
    } catch {
      // Non-fatal
    }
  }

  const globalInstructions =
    ns.profile?.global_instructions?.trim() ||
    'Keep answers crisp, practical, well-structured, and actionable.';
  const compiledPrefs = ns.profile?.compiled_preferences?.trim() || '';

  const financeRule = isFinanceAgent(agent)
    ? 'STRICT PRIVACY SCOPE: You are scoped EXCLUSIVELY to #finance-private. Do not reference or fabricate data outside #finance-private.'
    : 'STRICT PRIVACY SCOPE: You do NOT have access to #finance-private. Never assume or invent private financial details.';

  const systemPrompt = [
    `You are ${agent.name}, an assistant inside the user's private ArcFeed workspace.`,
    financeRule,
    `Allowed channels: ${scopedChannels.length > 0 ? scopedChannels.join(', ') : 'none'}.`,
    `User global instructions: ${globalInstructions}`,
    compiledPrefs ? `Compiled user preferences: ${compiledPrefs}` : '',
    `Relevant ArcFeed memory (search_memory within allowed channels):\n${memoryBlock}`,
    `Recent ArcFeed posts within allowed channels:\n${recentFeedBlock}`,
    'Respond directly in clean Markdown. Be concise, grounded in the provided context, and ready to promote into a feed card if useful.',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { systemPrompt, scopedChannels, memoryCount };
}

function sendSse(res: Response, event: string, data: unknown): void {
  if (!res.writableEnded) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}

export async function streamDirectChatReply(
  req: Request,
  res: Response,
  uid: string,
  params: DirectChatStreamParams,
): Promise<void> {
  const ns = store.getUserNamespace(uid);
  const registeredAgent = ns.agents[params.agentId];

  const effectiveAgent: AgentRecord = registeredAgent ?? {
    id: params.agentId,
    user_id: uid,
    name: params.agentName || 'Assistant',
    platform: params.agentPlatform,
    auth_type: 'api_key',
    api_key_hash: '0'.repeat(64),
    read_channels:
      params.agentName.toLowerCase().includes('finance')
        ? [FINANCE_PRIVATE_CHANNEL]
        : ['#main', '#ops-inbox', '#work-projects', '#creative-studio', '#docs-research'],
    write_channels: [],
    last_active_at: null,
    created_at: new Date().toISOString(),
  };

  const { systemPrompt, scopedChannels, memoryCount } = buildScopedSystemPrompt(
    uid,
    effectiveAgent,
    params.userMessage,
  );

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let aborted = false;
  req.on('close', () => {
    aborted = true;
  });

  sendSse(res, 'meta', {
    agent_id: effectiveAgent.id,
    scoped_channels: scopedChannels,
    memory_hits: memoryCount,
  });

  const cleanHistory = params.history
    .filter((h) => (h.role === 'user' || h.role === 'agent') && h.content.trim().length > 0)
    .slice(-16);

  try {
    // Route 1: Server-configured Local AI endpoint (strictly via env var — never user-supplied URL)
    if (effectiveAgent.platform === 'local_t3' && process.env.LOCAL_AI_ENDPOINT?.trim()) {
      const endpoint = process.env.LOCAL_AI_ENDPOINT.trim();
      const model = process.env.LOCAL_AI_MODEL?.trim() || 'llama3.2';
      const messages = [
        { role: 'system', content: systemPrompt },
        ...cleanHistory.map((h) => ({
          role: h.role === 'agent' ? 'assistant' : 'user',
          content: h.content,
        })),
        { role: 'user', content: params.userMessage },
      ];

      const localResp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: false }),
      });

      if (!localResp.ok) {
        throw new Error(`Local AI endpoint returned HTTP ${localResp.status}.`);
      }

      const data = (await localResp.json()) as {
        message?: { content?: string };
        choices?: Array<{ message?: { content?: string } }>;
      };
      const replyText =
        data.message?.content ?? data.choices?.[0]?.message?.content ?? 'No response returned.';

      if (!aborted) {
        sendSse(res, 'delta', { text: replyText });
        sendSse(res, 'done', { fullText: replyText });
      }
      res.end();
      return;
    }

    // Route 2: Anthropic Messages API if configured for Claude agents
    if (effectiveAgent.platform === 'claude' && process.env.ANTHROPIC_API_KEY?.trim()) {
      const anthropicKey = process.env.ANTHROPIC_API_KEY.trim();
      const anthropicModel = process.env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-sonnet-latest';
      const messages = [
        ...cleanHistory.map((h) => ({
          role: h.role === 'agent' ? 'assistant' : 'user',
          content: h.content,
        })),
        { role: 'user', content: params.userMessage },
      ];

      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: anthropicModel,
          max_tokens: 2048,
          system: systemPrompt,
          messages,
          stream: true,
        }),
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`Anthropic API returned HTTP ${resp.status}.`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';

      while (!aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;
          try {
            const evt = JSON.parse(raw) as {
              type?: string;
              delta?: { type?: string; text?: string };
            };
            if (evt.type === 'content_block_delta' && evt.delta?.text) {
              fullText += evt.delta.text;
              sendSse(res, 'delta', { text: evt.delta.text });
            }
          } catch {
            // Skip partial JSON lines
          }
        }
      }

      if (!aborted) {
        sendSse(res, 'done', { fullText });
      }
      res.end();
      return;
    }

    // Route 3: Gemini Live API via @google/genai (server-side GEMINI_API_KEY)
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (!geminiKey) {
      sendSse(res, 'error', {
        error:
          'Direct API key is not configured on the server. Switch this thread to MCP Inbox mode to queue messages for your agent.',
      });
      res.end();
      return;
    }

    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const contents = [
      ...cleanHistory.map((h) => ({
        role: h.role === 'agent' ? 'model' : 'user',
        parts: [{ text: h.content }],
      })),
      { role: 'user', parts: [{ text: params.userMessage }] },
    ];

    const stream = await ai.models.generateContentStream({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction: systemPrompt,
      },
    });

    let fullText = '';
    for await (const chunk of stream) {
      if (aborted) break;
      const text = chunk.text ?? '';
      if (text) {
        fullText += text;
        sendSse(res, 'delta', { text });
      }
    }

    if (!aborted) {
      sendSse(res, 'done', { fullText });
    }
    res.end();
  } catch (err) {
    console.error('[DirectChat] Stream error:', err);
    if (!aborted) {
      sendSse(res, 'error', {
        error: err instanceof Error ? err.message : 'Unable to stream response.',
      });
    }
    res.end();
  }
}
