import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AgentRecord } from '../shared/types.ts';
import { getFirebaseApiKey, isOwnerEmailAllowed } from './config.ts';
import { getPublicBaseUrl } from './oauth.ts';
import { store } from './store.ts';

export interface AuthenticatedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      agent?: AgentRecord;
      authMethod?: 'oauth_mcp' | 'api_key';
      firebaseUser?: AuthenticatedFirebaseUser;
    }
  }
}

const tokenCache = new Map<string, { user: AuthenticatedFirebaseUser; expiresAt: number }>();

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 && token.length <= 4096 ? token : null;
}

function sendUnauthorized(req: Request, res: Response, message: string): void {
  const isMcp = req.path === '/mcp' || req.baseUrl === '/mcp';
  const baseUrl = getPublicBaseUrl(req);
  // RFC 9728 WWW-Authenticate header enables Claude / MCP clients to auto-discover OAuth
  res.setHeader(
    'WWW-Authenticate',
    `Bearer realm="arcfeed", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
  );

  if (isMcp) {
    res.status(401).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32001,
        message,
      },
    });
    return;
  }
  res.status(401).json({ error: message });
}

/**
 * Shared Auth Middleware for both REST (/api/v1/*) and MCP (/mcp).
 * Accepts BOTH:
 *  1) OAuth 2.0 Access Tokens (for Claude / Claude Duet Custom Connector)
 *  2) Scoped Bearer API Keys (for Gemini, Local AI / T3, and Meta Muse)
 * Updates `last_active_at` and attaches `req.agent`.
 */
export function agentAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  const rawToken = extractBearerToken(req);
  if (!rawToken) {
    sendUnauthorized(req, res, 'Missing Authorization: Bearer <token> header.');
    return;
  }

  const hashHex = hashApiKey(rawToken);

  // 1. Check OAuth 2.0 access token first (linked to an oauth_mcp agent record)
  const oauthMatch = store.findAgentByOAuthAccessTokenHash(hashHex);
  if (oauthMatch) {
    const updatedAt = store.recordAgentHeartbeat(oauthMatch.agent);
    req.agent = { ...oauthMatch.agent, last_active_at: updatedAt };
    req.authMethod = 'oauth_mcp';
    next();
    return;
  }

  // 2. Fallback to Scoped Bearer API key (agents.api_key_hash)
  const apiKeyAgent = store.findAgentByApiKeyHash(hashHex);
  if (apiKeyAgent) {
    const updatedAt = store.recordAgentHeartbeat(apiKeyAgent);
    req.agent = { ...apiKeyAgent, last_active_at: updatedAt };
    req.authMethod = 'api_key';
    next();
    return;
  }

  sendUnauthorized(req, res, 'Invalid, expired, or revoked Bearer token.');
}

/**
 * Verifies a Firebase Auth ID token via Firebase Identity Toolkit `accounts:lookup`.
 * Works on both Starter Tier and User-Owned Firebase projects without IAM.
 */
/**
 * Local emulator runs only: tokens from the Auth emulator are checked against the emulator.
 * Requires a demo-* project id, which Firebase reserves for emulator-only projects, so a
 * stray FIREBASE_AUTH_EMULATOR_HOST can never switch a real deployment to unsigned tokens.
 */
export function isLocalEmulatorRun(env: Record<string, string | undefined> = process.env): boolean {
  const host = env.FIREBASE_AUTH_EMULATOR_HOST?.trim();
  const projectId = env.FIREBASE_PROJECT_ID?.trim() ?? '';
  return Boolean(host && projectId.startsWith('demo-') && /^(127\.0\.0\.1|localhost):\d+$/.test(host));
}

function identityToolkitBase(): string {
  return isLocalEmulatorRun()
    ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST!.trim()}/identitytoolkit.googleapis.com`
    : 'https://identitytoolkit.googleapis.com';
}

export async function verifyFirebaseIdToken(
  idToken: string,
): Promise<AuthenticatedFirebaseUser | null> {
  const cacheKey = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const apiKey = getFirebaseApiKey();
  if (!apiKey) return null;

  try {
    const resp = await fetch(
      `${identityToolkitBase()}/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );

    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };

    const record = data.users?.[0];
    if (!record?.localId) return null;

    const user: AuthenticatedFirebaseUser = {
      uid: record.localId,
      email: record.email ?? '',
      emailVerified: Boolean(record.emailVerified),
    };

    tokenCache.set(cacheKey, { user, expiresAt: Date.now() + 60_000 });
    if (tokenCache.size > 200) {
      const now = Date.now();
      for (const [k, v] of tokenCache.entries()) {
        if (v.expiresAt <= now) tokenCache.delete(k);
      }
    }

    return user;
  } catch (err) {
    console.error('[ArcFeedAuth] Firebase token verification error:', err);
    return null;
  }
}

export async function firebaseUserAuthMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const idToken = extractBearerToken(req);
  if (!idToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const user = await verifyFirebaseIdToken(idToken);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
    return;
  }

  if (!isOwnerEmailAllowed(user.email, user.emailVerified, store.getDynamicAllowedEmails())) {
    const emailLabel = user.email || 'this account';
    res.status(403).json({
      error: !user.emailVerified
        ? `Access denied: ${emailLabel} is not a verified email address.`
        : `Access denied for ${emailLabel}. This instance restricts login via ALLOWED_OWNER_EMAIL—update ALLOWED_OWNER_EMAIL in your environment/secrets (comma-separated emails supported) or add this email in Settings → Access Control.`,
      code: 'owner_email_mismatch',
    });
    return;
  }

  req.firebaseUser = user;
  next();
}
