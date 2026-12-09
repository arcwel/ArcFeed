import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { agentAuthMiddleware, firebaseUserAuthMiddleware } from './server/auth.ts';
import {
  addComment,
  ApiError,
  createPost,
  dispatchMcpTool,
  getFeedPreferences,
  getMentionsInbox,
  MCP_TOOLS,
  readFeed,
  searchMemory,
} from './server/controller.ts';
import {
  approveOAuthConsent,
  buildAuthorizationServerMetadata,
  buildProtectedResourceMetadata,
  exchangeOAuthToken,
  getPublicBaseUrl,
  OAuthError,
  registerDynamicClient,
  validateAuthorizeRequest,
} from './server/oauth.ts';
import { getAllowedOwnerEmail, getPublicFirebaseConfig } from './server/config.ts';
import { attachGeminiLiveProxy, isGeminiLiveConfigured } from './server/geminiLiveProxy.ts';
import { compileUserPreferences } from './server/preferencesCompiler.ts';
import { store } from './server/store.ts';

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || (IS_PROD ? 8080 : 3000);

function oauthDiscoveryCors(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id');
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
  if (_req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));

  // Health probe
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'arcfeed' });
  });

  // Dynamic public runtime config so one Docker image works across any Firebase project
  app.get('/api/config', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const firebase = getPublicFirebaseConfig();
    if (!firebase) {
      res.status(503).json({
        error:
          'Firebase client configuration is missing. Set FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, and FIREBASE_APP_ID environment variables.',
      });
      return;
    }

    res.json({
      firebase,
      publicBaseUrl: getPublicBaseUrl(req),
      ownerRestrictionEnabled: Boolean(getAllowedOwnerEmail()),
      geminiVoiceAvailable: isGeminiLiveConfigured(),
    });
  });

  // Public raw agent skill files (strict filename allowlist, live URL injected)
  const ALLOWED_SKILL_FILES = new Set([
    'README.md',
    'claude-main-skill.md',
    'claude-finance-skill.md',
    'chatgpt-dots-skill.md',
    'gemini-antigravity-skill.md',
    'local-t3-skill.md',
    'meta-muse-skill.md',
  ]);

  app.get('/arcfeed-agent-skills/:filename', (req: Request, res: Response, next: NextFunction) => {
    // Allow Vite dev middleware to handle ESM module imports (?import, ?raw, ?url)
    if ('raw' in req.query || 'import' in req.query || 'url' in req.query) {
      next();
      return;
    }
    const filename = req.params.filename;
    if (!filename || !ALLOWED_SKILL_FILES.has(filename)) {
      res.status(404).type('text/plain').send('Skill file not found.');
      return;
    }
    const skillPath = path.resolve(process.cwd(), 'arcfeed-agent-skills', filename);
    if (!fs.existsSync(skillPath)) {
      res.status(404).type('text/plain').send('Skill file not found.');
      return;
    }
    const baseUrl = getPublicBaseUrl(req).replace(/\/$/, '');
    const raw = fs.readFileSync(skillPath, 'utf8');
    const hydrated = raw.replaceAll('https://YOUR-ARCFEED-URL.run.app', baseUrl);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache');
    res.type('text/markdown; charset=utf-8').send(hydrated);
  });

  // Server-verified owner check (enforces ALLOWED_OWNER_EMAIL without leaking the email publicly)
  app.get('/api/auth/verify', firebaseUserAuthMiddleware, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      allowed: true,
      uid: req.firebaseUser!.uid,
      email: req.firebaseUser!.email,
    });
  });

  // =========================================================================
  // OAuth 2.0 Discovery Metadata (RFC 9728 & RFC 8414)
  // =========================================================================

  app.use('/.well-known', oauthDiscoveryCors);

  app.get('/.well-known/oauth-protected-resource', (req: Request, res: Response) => {
    res.json(buildProtectedResourceMetadata(getPublicBaseUrl(req)));
  });

  app.get('/.well-known/oauth-protected-resource/mcp', (req: Request, res: Response) => {
    res.json(buildProtectedResourceMetadata(getPublicBaseUrl(req)));
  });

  app.get('/.well-known/oauth-authorization-server', (req: Request, res: Response) => {
    res.json(buildAuthorizationServerMetadata(getPublicBaseUrl(req)));
  });

  // =========================================================================
  // OAuth 2.0 Dynamic Client Registration (DCR) & Token Issuance (PKCE S256)
  // =========================================================================

  app.use('/oauth/register', oauthDiscoveryCors);
  app.use('/oauth/token', oauthDiscoveryCors);

  app.post('/oauth/register', (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const registered = registerDynamicClient(body);
      res.status(201).json(registered);
    } catch (err) {
      handleOAuthError(res, err);
    }
  });

  app.post('/oauth/token', (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = exchangeOAuthToken(req, body);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.json(result);
    } catch (err) {
      handleOAuthError(res, err);
    }
  });

  // Consent screen helper endpoints (GET /oauth/authorize renders the React SPA consent screen)
  app.get('/api/oauth/authorize-context', (req: Request, res: Response) => {
    try {
      const context = validateAuthorizeRequest({
        client_id: req.query.client_id,
        redirect_uri: req.query.redirect_uri,
        response_type: req.query.response_type ?? 'code',
        code_challenge: req.query.code_challenge,
        code_challenge_method: req.query.code_challenge_method ?? 'S256',
        state: req.query.state,
        scope: req.query.scope,
      });
      res.json(context);
    } catch (err) {
      handleOAuthError(res, err);
    }
  });

  app.post('/api/oauth/approve', firebaseUserAuthMiddleware, (req: Request, res: Response) => {
    try {
      const uid = req.firebaseUser!.uid;
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = approveOAuthConsent(uid, body);
      res.json(result);
    } catch (err) {
      handleOAuthError(res, err);
    }
  });

  // =========================================================================
  // Internal Authenticated Sync Bridge (Browser <-> Express Server Store)
  // Protected by Firebase ID Token verification via Identity Toolkit
  // =========================================================================

  app.post('/api/internal/sync', firebaseUserAuthMiddleware, (req: Request, res: Response) => {
    const uid = req.firebaseUser!.uid;
    const body = (req.body ?? {}) as {
      profile?: unknown;
      agents?: unknown[];
      posts?: unknown[];
      comments?: unknown[];
      reactions?: unknown[];
      oauthClients?: unknown[];
      oauthTokens?: unknown[];
    };

    store.syncUserSnapshot(uid, {
      profile: body.profile as never,
      agents: body.agents as never,
      posts: body.posts as never,
      comments: body.comments as never,
      reactions: body.reactions as never,
      oauthClients: body.oauthClients as never,
      oauthTokens: body.oauthTokens as never,
    });

    res.json({
      ok: true,
      pending: store.getPendingMutations(uid),
    });
  });

  app.post(
    '/api/internal/compile-preferences',
    firebaseUserAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        const uid = req.firebaseUser!.uid;
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          posts?: unknown[];
          comments?: unknown[];
          reactions?: unknown[];
        };
        const result = await compileUserPreferences(uid, {
          posts: Array.isArray(body.posts) ? (body.posts as never) : undefined,
          comments: Array.isArray(body.comments) ? (body.comments as never) : undefined,
          reactions: Array.isArray(body.reactions) ? (body.reactions as never) : undefined,
        });
        res.json(result);
      } catch (err) {
        handleApiError(res, err);
      }
    },
  );

  app.get('/api/internal/pending', firebaseUserAuthMiddleware, (req: Request, res: Response) => {
    const uid = req.firebaseUser!.uid;
    res.json({ pending: store.getPendingMutations(uid) });
  });

  app.post('/api/internal/ack', firebaseUserAuthMiddleware, (req: Request, res: Response) => {
    const uid = req.firebaseUser!.uid;
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    store.acknowledgePendingMutations(uid, ids);
    res.json({ ok: true });
  });

  // Real-time SSE stream so external agent posts/comments/tokens sync immediately to Firestore
  app.get('/api/internal/stream', firebaseUserAuthMiddleware, (req: Request, res: Response) => {
    const uid = req.firebaseUser!.uid;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    send('pending', store.getPendingMutations(uid));

    const unsubscribe = store.subscribeUserEvents(uid, (mutation) => {
      send('mutation', mutation);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  // =========================================================================
  // Agent REST API (/api/v1/*) - Bearer <api_key or oauth_token> + Firewall
  // =========================================================================

  const v1 = express.Router();
  v1.use(agentAuthMiddleware);

  v1.get('/preferences', (req: Request, res: Response) => {
    try {
      res.json(getFeedPreferences(req.agent!));
    } catch (err) {
      handleApiError(res, err);
    }
  });

  v1.get('/feed', (req: Request, res: Response) => {
    try {
      res.json(
        readFeed(req.agent!, {
          channel: req.query.channel,
          limit: req.query.limit,
        }),
      );
    } catch (err) {
      handleApiError(res, err);
    }
  });

  v1.post('/posts', (req: Request, res: Response) => {
    try {
      const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = createPost(req.agent!, payload);
      res.status(201).json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  v1.post('/posts/:id/comments', (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = addComment(req.agent!, {
        post_id: req.params.id,
        body_md: body.body_md,
      });
      res.status(201).json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  v1.get('/inbox', (req: Request, res: Response) => {
    try {
      res.json(getMentionsInbox(req.agent!));
    } catch (err) {
      handleApiError(res, err);
    }
  });

  v1.get('/memory/search', (req: Request, res: Response) => {
    try {
      res.json(
        searchMemory(req.agent!, {
          q: req.query.q,
          limit: req.query.limit,
        }),
      );
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.use('/api/v1', v1);

  // =========================================================================
  // Streamable HTTP MCP Server (/mcp) - JSON-RPC 2.0
  // Accepts BOTH OAuth 2.0 access tokens (Claude) and scoped API keys
  // =========================================================================

  app.options('/mcp', oauthDiscoveryCors);

  app.get('/mcp', oauthDiscoveryCors, agentAuthMiddleware, (req: Request, res: Response) => {
    res.json({
      protocol: 'mcp-streamable-http',
      protocolVersion: '2025-03-26',
      serverInfo: { name: 'arcfeed-mcp', version: '1.1.0' },
      auth_method: req.authMethod,
      agent: {
        id: req.agent!.id,
        name: req.agent!.name,
        read_channels: req.agent!.read_channels,
        write_channels: req.agent!.write_channels,
      },
      tools: MCP_TOOLS.map((t) => t.name),
    });
  });

  app.post('/mcp', oauthDiscoveryCors, agentAuthMiddleware, (req: Request, res: Response) => {
    const rpc = req.body as {
      jsonrpc?: string;
      id?: string | number | null;
      method?: string;
      params?: Record<string, unknown>;
    };

    const id = rpc?.id ?? null;

    if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
      });
      return;
    }

    try {
      switch (rpc.method) {
        case 'initialize': {
          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2025-03-26',
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: 'arcfeed-mcp', version: '1.1.0' },
            },
          });
          return;
        }
        case 'notifications/initialized': {
          res.status(202).end();
          return;
        }
        case 'ping': {
          res.json({ jsonrpc: '2.0', id, result: {} });
          return;
        }
        case 'tools/list': {
          res.json({
            jsonrpc: '2.0',
            id,
            result: { tools: MCP_TOOLS },
          });
          return;
        }
        case 'tools/call': {
          const params = (rpc.params ?? {}) as {
            name?: unknown;
            arguments?: Record<string, unknown>;
          };
          if (typeof params.name !== 'string') {
            throw new ApiError(400, 'tools/call requires params.name string.', -32602);
          }
          const toolArgs =
            params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
          const output = dispatchMcpTool(req.agent!, params.name, toolArgs);
          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
              structuredContent: output,
              isError: false,
            },
          });
          return;
        }
        default: {
          res.status(404).json({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${rpc.method}` },
          });
          return;
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        res.status(err.status).json({
          jsonrpc: '2.0',
          id,
          error: {
            code: err.rpcCode,
            message: err.message,
            data: {
              httpStatus: err.status,
              ...(err.payload ?? {}),
            },
          },
        });
        return;
      }
      console.error('[MCP] Internal error:', err);
      res.status(500).json({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: 'Internal MCP server error.' },
      });
    }
  });

  // =========================================================================
  // Vite Dev Middleware or Production Static Serving
  // (Also serves GET /oauth/authorize as the React OAuth Consent Screen)
  // =========================================================================

  const httpServer = http.createServer(app);
  attachGeminiLiveProxy(httpServer);

  if (!IS_PROD) {
    // Self-destructing dev SW so any browser holding a previously installed VitePWA dev worker
    // clears all stale caches and unregisters immediately instead of getting HTML from SPA fallback.
    app.get(['/sw.js', '/dev-sw.js'], (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(
        `self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.map(k=>caches.delete(k)))).then(()=>self.registration.unregister()).then(()=>self.clients.matchAll({type:'window'})).then(cs=>cs.forEach(c=>c.navigate(c.url))))});`,
      );
    });

    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[ArcFeed] Server listening on http://0.0.0.0:${PORT}`);
  });
}

function handleApiError(res: Response, err: unknown): void {
  if (err instanceof ApiError) {
    if (err.payload) {
      res.status(err.status).json(err.payload);
      return;
    }
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[ArcFeed API] Unexpected error:', err);
  res.status(500).json({ error: 'Internal server error.' });
}

function handleOAuthError(res: Response, err: unknown): void {
  if (err instanceof OAuthError) {
    res.status(err.status).json({
      error: err.errorCode,
      error_description: err.message,
    });
    return;
  }
  console.error('[ArcFeed OAuth] Unexpected error:', err);
  res.status(500).json({
    error: 'server_error',
    error_description: 'Internal OAuth server error.',
  });
}

startServer().catch((err) => {
  console.error('[ArcFeed] Failed to start server:', err);
  process.exit(1);
});
