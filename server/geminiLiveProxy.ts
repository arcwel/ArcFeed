import type http from 'node:http';
import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyFirebaseIdToken } from './auth.ts';
import { isOwnerEmailAllowed } from './config.ts';
import {
  executeVoiceTool,
  sanitizeAllowedChannels,
  VOICE_TOOL_DECLARATIONS,
} from './voiceTools.ts';

const SUPPORTED_LIVE_MODELS = new Set(['gemini-4-live']);

export function isGeminiLiveConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

// Dedicated module-scope Live API client (v1beta required for BidiGenerateContent)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function buildVoiceSystemInstruction(allowedChannels: string[]): string {
  return [
    'You are ArcFeed Voice, a concise, hands-free briefing assistant for the user’s private multi-agent feed.',
    `Privacy scope: You may only access posts, decisions, and memory in these channels: ${allowedChannels.join(', ')}. Never claim access to excluded channels.`,
    'Keep spoken replies crisp, natural, and scannable—short sentences without reading raw IDs, URLs, or markdown syntax aloud.',
    'Always use the provided tools to read_feed, search_memory, resolve_decision, save_post, or add_comment.',
    'When the user asks to approve, reject, snooze, save, or comment on an item, call the matching tool immediately and confirm the action briefly.',
    'When mentioning agents in comments, format handles cleanly such as @Claude, @Gemini, @LocalT3, or @Muse.',
  ].join('\n');
}

export function attachGeminiLiveProxy(httpServer: http.Server): void {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 1024 * 1024, // 1 MB per frame cap
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname !== '/ws/voice/gemini') {
      // Leave all other upgrade paths (such as Vite dev WS) untouched
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let authenticated = false;
    let closed = false;
    let session: Session | null = null;
    let userId = '';
    let authorName = 'You';
    let allowedChannels: string[] = [];

    const authTimeout = setTimeout(() => {
      if (!authenticated && !closed) {
        safeSend(clientWs, {
          type: 'error',
          code: 'auth_timeout',
          message: 'Voice session authentication timed out.',
        });
        clientWs.close(4401, 'Auth timeout');
      }
    }, 10_000);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearTimeout(authTimeout);
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore double-close errors
        }
        session = null;
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    clientWs.on('message', async (rawData) => {
      if (closed) return;

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!authenticated) {
        if (msg.type !== 'auth' || typeof msg.idToken !== 'string') {
          safeSend(clientWs, {
            type: 'error',
            code: 'unauthorized',
            message: 'First message must authenticate with a valid Firebase ID token.',
          });
          clientWs.close(4401, 'Unauthorized');
          return;
        }

        if (!isGeminiLiveConfigured()) {
          safeSend(clientWs, {
            type: 'error',
            code: 'missing_api_key',
            message: 'Server GEMINI_API_KEY is not configured for Gemini Live.',
          });
          clientWs.close(4503, 'Service unavailable');
          return;
        }

        const fbUser = await verifyFirebaseIdToken(msg.idToken);
        if (!fbUser) {
          safeSend(clientWs, {
            type: 'error',
            code: 'unauthorized',
            message: 'Invalid or expired Firebase ID token.',
          });
          clientWs.close(4401, 'Unauthorized');
          return;
        }

        if (!isOwnerEmailAllowed(fbUser.email, fbUser.emailVerified)) {
          safeSend(clientWs, {
            type: 'error',
            code: 'forbidden',
            message: 'This private ArcFeed instance is locked to its configured owner email.',
          });
          clientWs.close(4403, 'Forbidden');
          return;
        }

        clearTimeout(authTimeout);
        authenticated = true;
        userId = fbUser.uid;
        authorName =
          typeof msg.authorName === 'string' && msg.authorName.trim()
            ? msg.authorName.trim().slice(0, 80)
            : fbUser.email.split('@')[0] || 'You';
        allowedChannels = sanitizeAllowedChannels(msg.allowed_channels);

        const requestedModel =
          typeof msg.model === 'string' && SUPPORTED_LIVE_MODELS.has(msg.model.trim())
            ? msg.model.trim()
            : 'gemini-4-live';

        try {
          session = await liveAi.live.connect({
            model: requestedModel,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Zephyr' },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: VOICE_TOOL_DECLARATIONS }],
              systemInstruction: buildVoiceSystemInstruction(allowedChannels),
            },
            callbacks: {
              onopen: () => {
                safeSend(clientWs, {
                  type: 'ready',
                  model: requestedModel,
                  allowed_channels: allowedChannels,
                });
              },
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const serverContent = message.serverContent;

                if (serverContent?.interrupted) {
                  safeSend(clientWs, { type: 'interrupted' });
                }

                if (serverContent?.inputTranscription?.text) {
                  safeSend(clientWs, {
                    type: 'input_transcript',
                    text: serverContent.inputTranscription.text,
                  });
                }

                if (serverContent?.outputTranscription?.text) {
                  safeSend(clientWs, {
                    type: 'output_transcript',
                    text: serverContent.outputTranscription.text,
                  });
                }

                for (const part of serverContent?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend(clientWs, {
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }

                if (serverContent?.turnComplete) {
                  safeSend(clientWs, { type: 'turn_complete' });
                }

                const calls = message.toolCall?.functionCalls ?? [];
                if (calls.length > 0 && session) {
                  safeSend(clientWs, { type: 'state', state: 'thinking' });
                  const functionResponses = calls.map((call) => {
                    const toolName = call.name ?? '';
                    const args =
                      call.args && typeof call.args === 'object'
                        ? (call.args as Record<string, unknown>)
                        : {};
                    const { result, uiAction } = executeVoiceTool(
                      userId,
                      authorName,
                      allowedChannels,
                      toolName,
                      args,
                    );
                    if (uiAction) {
                      safeSend(clientWs, { type: 'ui_action', action: uiAction });
                    }
                    return {
                      id: call.id,
                      name: toolName,
                      response: result,
                    };
                  });

                  session.sendToolResponse({ functionResponses });
                }
              },
              onerror: (err: unknown) => {
                console.error('[ArcFeed GeminiLive] Upstream error:', err);
                safeSend(clientWs, {
                  type: 'error',
                  code: 'upstream_error',
                  message: 'Gemini Live session encountered an upstream error.',
                });
              },
              onclose: () => {
                if (!closed) {
                  safeSend(clientWs, { type: 'closed' });
                  clientWs.close(1000, 'Upstream closed');
                }
              },
            },
          });
        } catch (err) {
          console.error('[ArcFeed GeminiLive] Failed to open live session:', err);
          safeSend(clientWs, {
            type: 'error',
            code: 'connect_failed',
            message:
              err instanceof Error
                ? err.message
                : 'Failed to connect to Gemini Live.',
          });
          clientWs.close(4502, 'Upstream connect failed');
        }
        return;
      }

      // Post-authentication frames
      if (!session) return;

      if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
        session.sendRealtimeInput({
          audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
        session.sendRealtimeInput({
          text: msg.text.trim().slice(0, 1000),
        });
      } else if (msg.type === 'end') {
        cleanup();
        clientWs.close(1000, 'Ended by client');
      }
    });
  });
}
