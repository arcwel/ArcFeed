import crypto from 'node:crypto';
import type { Request } from 'express';
import {
  isValidChannel,
  VALID_ID_REGEX,
  type AgentRecord,
  type OAuthTokenRecord,
} from '../shared/types.ts';
import { hashApiKey } from './auth.ts';
import { store, type RegisteredDcrClient } from './store.ts';

export class OAuthError extends Error {
  status: number;
  errorCode: string;

  constructor(status: number, errorCode: string, message: string) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
  }
}

export function getPublicBaseUrl(req: Request): string {
  const candidates = [process.env.PUBLIC_BASE_URL?.trim(), process.env.APP_URL?.trim()];
  for (const envUrl of candidates) {
    if (
      envUrl &&
      envUrl !== 'MY_APP_URL' &&
      envUrl !== 'https://your-arcfeed-instance.run.app' &&
      (envUrl.startsWith('https://') || envUrl.startsWith('http://'))
    ) {
      return envUrl.replace(/\/+$/, '');
    }
  }

  const forwardedProto = req.headers['x-forwarded-proto'];
  const rawProto =
    typeof forwardedProto === 'string' && forwardedProto.length > 0
      ? forwardedProto.split(',')[0].trim().toLowerCase()
      : (req.protocol || 'https').toLowerCase();
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';

  const forwardedHost = req.headers['x-forwarded-host'];
  const rawHost =
    typeof forwardedHost === 'string' && forwardedHost.length > 0
      ? forwardedHost.split(',')[0].trim()
      : req.get('host') || `localhost:${process.env.PORT || (process.env.NODE_ENV === 'production' ? 8080 : 3000)}`;
  const host = rawHost.replace(/[^a-zA-Z0-9.:-]/g, '');

  return `${proto}://${host}`.replace(/\/+$/, '');
}

export function isAllowedRedirectUri(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * RFC 9728 Protected Resource Metadata (/.well-known/oauth-protected-resource)
 */
export function buildProtectedResourceMetadata(baseUrl: string) {
  return {
    resource: `${baseUrl}/mcp`,
    authorization_servers: [baseUrl],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp:read', 'mcp:write', 'feed:read', 'feed:write'],
    resource_documentation: `${baseUrl}/`,
  };
}

/**
 * RFC 8414 Authorization Server Metadata (/.well-known/oauth-authorization-server)
 */
export function buildAuthorizationServerMetadata(baseUrl: string) {
  return {
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/oauth/authorize`,
    token_endpoint: `${baseUrl}/oauth/token`,
    registration_endpoint: `${baseUrl}/oauth/register`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['mcp:read', 'mcp:write', 'feed:read', 'feed:write'],
  };
}

/**
 * RFC 7591 Dynamic Client Registration (POST /oauth/register)
 */
export function registerDynamicClient(body: Record<string, unknown>) {
  const rawRedirectUris = body.redirect_uris;
  if (!Array.isArray(rawRedirectUris) || rawRedirectUris.length === 0 || rawRedirectUris.length > 10) {
    throw new OAuthError(
      400,
      'invalid_redirect_uri',
      'redirect_uris must be a non-empty array of 1–10 valid HTTPS (or localhost) URIs.',
    );
  }

  const redirectUris: string[] = [];
  for (const uri of rawRedirectUris) {
    if (!isAllowedRedirectUri(uri)) {
      throw new OAuthError(
        400,
        'invalid_redirect_uri',
        'Every redirect_uri must use https:// (or http://localhost for local testing).',
      );
    }
    redirectUris.push(uri.trim());
  }

  const clientName =
    typeof body.client_name === 'string' && body.client_name.trim().length > 0
      ? body.client_name.trim().slice(0, 120)
      : 'Claude MCP Client';

  const authMethod =
    typeof body.token_endpoint_auth_method === 'string' &&
    ['none', 'client_secret_post', 'client_secret_basic'].includes(body.token_endpoint_auth_method)
      ? body.token_endpoint_auth_method
      : 'none';

  const grantTypes =
    Array.isArray(body.grant_types) && body.grant_types.length > 0
      ? body.grant_types
          .filter((g): g is string => typeof g === 'string' && ['authorization_code', 'refresh_token'].includes(g))
          .slice(0, 5)
      : ['authorization_code', 'refresh_token'];

  if (grantTypes.length === 0) {
    grantTypes.push('authorization_code', 'refresh_token');
  }

  const responseTypes =
    Array.isArray(body.response_types) && body.response_types.length > 0
      ? body.response_types
          .filter((r): r is string => typeof r === 'string' && r === 'code')
          .slice(0, 5)
      : ['code'];

  if (responseTypes.length === 0) {
    responseTypes.push('code');
  }

  const scope =
    typeof body.scope === 'string' && body.scope.trim().length > 0
      ? body.scope.trim().slice(0, 500)
      : 'mcp:read mcp:write';

  const clientId = `oauth_cli_${crypto.randomBytes(8).toString('hex')}`;
  const rawSecret =
    authMethod !== 'none' ? `arc_ocs_${crypto.randomBytes(24).toString('hex')}` : null;
  const nowIso = new Date().toISOString();

  const record: RegisteredDcrClient = {
    client_id: clientId,
    client_secret_hash: rawSecret ? hashApiKey(rawSecret) : null,
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: grantTypes,
    response_types: responseTypes,
    token_endpoint_auth_method: authMethod,
    scope,
    user_id: null,
    agent_id: null,
    created_at: nowIso,
  };

  store.saveDcrClient(record);

  const response: Record<string, unknown> = {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: grantTypes,
    response_types: responseTypes,
    token_endpoint_auth_method: authMethod,
    scope,
  };

  if (rawSecret) {
    response.client_secret = rawSecret;
    response.client_secret_expires_at = 0;
  }

  return response;
}

/**
 * Validates GET /oauth/authorize query parameters for the React consent screen.
 */
export function validateAuthorizeRequest(params: {
  client_id?: unknown;
  redirect_uri?: unknown;
  response_type?: unknown;
  code_challenge?: unknown;
  code_challenge_method?: unknown;
  state?: unknown;
  scope?: unknown;
}) {
  const clientId = typeof params.client_id === 'string' ? params.client_id.trim() : '';
  if (!clientId || !VALID_ID_REGEX.test(clientId)) {
    throw new OAuthError(400, 'invalid_request', 'Missing or invalid client_id.');
  }

  const client = store.getDcrClient(clientId);
  if (!client) {
    throw new OAuthError(
      400,
      'invalid_client',
      'Unknown OAuth client_id. Register dynamically via POST /oauth/register first.',
    );
  }

  const redirectUri = typeof params.redirect_uri === 'string' ? params.redirect_uri.trim() : '';
  if (!redirectUri || !client.redirect_uris.includes(redirectUri)) {
    throw new OAuthError(
      400,
      'invalid_redirect_uri',
      'redirect_uri does not match any URI registered for this client.',
    );
  }

  const responseType = typeof params.response_type === 'string' ? params.response_type.trim() : '';
  if (responseType !== 'code') {
    throw new OAuthError(400, 'unsupported_response_type', 'Only response_type=code is supported.');
  }

  const codeChallenge =
    typeof params.code_challenge === 'string' ? params.code_challenge.trim() : '';
  const codeChallengeMethod =
    typeof params.code_challenge_method === 'string'
      ? params.code_challenge_method.trim()
      : 'S256';

  if (!codeChallenge || codeChallenge.length < 43 || codeChallenge.length > 128) {
    throw new OAuthError(
      400,
      'invalid_request',
      'PKCE code_challenge (43–128 chars) is required.',
    );
  }
  if (codeChallengeMethod !== 'S256') {
    throw new OAuthError(
      400,
      'invalid_request',
      'Only PKCE code_challenge_method=S256 is supported.',
    );
  }

  const state = typeof params.state === 'string' ? params.state.slice(0, 512) : '';
  const scope =
    typeof params.scope === 'string' && params.scope.trim().length > 0
      ? params.scope.trim().slice(0, 500)
      : client.scope || 'mcp:read mcp:write';

  return {
    client: {
      client_id: client.client_id,
      client_name: client.client_name,
      redirect_uris: client.redirect_uris,
      grant_types: client.grant_types,
      response_types: client.response_types,
      token_endpoint_auth_method: client.token_endpoint_auth_method,
    },
    redirect_uri: redirectUri,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256' as const,
    state,
    scope,
  };
}

/**
 * Called by the Firebase-authenticated ArcFeed Consent Screen when user clicks Authorize.
 * Links the DCR client to the user's new Claude OAuth agent and mints a single-use auth code.
 */
export function approveOAuthConsent(
  userId: string,
  payload: Record<string, unknown>,
): { redirect_to: string; code: string } {
  const validated = validateAuthorizeRequest({
    client_id: payload.client_id,
    redirect_uri: payload.redirect_uri,
    response_type: 'code',
    code_challenge: payload.code_challenge,
    code_challenge_method: payload.code_challenge_method ?? 'S256',
    state: payload.state,
    scope: payload.scope,
  });

  const agentInput = payload.agent as Partial<AgentRecord> | undefined;
  if (!agentInput || typeof agentInput.id !== 'string' || !VALID_ID_REGEX.test(agentInput.id)) {
    throw new OAuthError(400, 'invalid_request', 'Valid linked agent record is required.');
  }

  const readChannels = Array.isArray(agentInput.read_channels)
    ? agentInput.read_channels.filter(isValidChannel).slice(0, 20)
    : [];
  const writeChannels = Array.isArray(agentInput.write_channels)
    ? agentInput.write_channels.filter(isValidChannel).slice(0, 20)
    : [];

  const linkedAgent: AgentRecord = {
    id: agentInput.id,
    user_id: userId,
    name:
      typeof agentInput.name === 'string' && agentInput.name.trim().length > 0
        ? agentInput.name.trim().slice(0, 80)
        : validated.client.client_name.slice(0, 80),
    platform: 'claude',
    auth_type: 'oauth_mcp',
    api_key_hash:
      typeof agentInput.api_key_hash === 'string' && /^[a-f0-9]{64}$/.test(agentInput.api_key_hash)
        ? agentInput.api_key_hash
        : hashApiKey(crypto.randomBytes(24).toString('hex')),
    read_channels: readChannels,
    write_channels: writeChannels,
    last_active_at: null,
    created_at: new Date().toISOString(),
  };

  store.linkDcrClientToAgent(validated.client.client_id, userId, linkedAgent);

  const code = `arc_code_${crypto.randomBytes(24).toString('hex')}`;
  store.saveAuthCode({
    code,
    client_id: validated.client.client_id,
    user_id: userId,
    agent_id: linkedAgent.id,
    redirect_uri: validated.redirect_uri,
    code_challenge: validated.code_challenge,
    code_challenge_method: 'S256',
    scope: validated.scope,
    expires_at: Date.now() + 5 * 60 * 1000, // 5 minutes
  });

  const redirectUrl = new URL(validated.redirect_uri);
  redirectUrl.searchParams.set('code', code);
  if (validated.state) {
    redirectUrl.searchParams.set('state', validated.state);
  }

  return { redirect_to: redirectUrl.toString(), code };
}

function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  if (codeVerifier.length < 43 || codeVerifier.length > 128) return false;
  const computed = crypto
    .createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(expectedChallenge, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractClientCredentials(
  req: Request,
  body: Record<string, unknown>,
): { clientId: string; clientSecret: string | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && /^Basic\s+/i.test(authHeader)) {
    try {
      const decoded = Buffer.from(authHeader.replace(/^Basic\s+/i, '').trim(), 'base64').toString(
        'utf8',
      );
      const colonIdx = decoded.indexOf(':');
      if (colonIdx > 0) {
        return {
          clientId: decodeURIComponent(decoded.slice(0, colonIdx)),
          clientSecret: decodeURIComponent(decoded.slice(colonIdx + 1)),
        };
      }
    } catch {
      // Fallback to body
    }
  }
  const clientId = typeof body.client_id === 'string' ? body.client_id.trim() : '';
  const clientSecret = typeof body.client_secret === 'string' ? body.client_secret : null;
  return { clientId, clientSecret };
}

function verifyConfidentialClientSecret(
  client: RegisteredDcrClient,
  clientSecret: string | null,
): void {
  if (client.token_endpoint_auth_method === 'none' || !client.client_secret_hash) {
    return;
  }
  if (!clientSecret) {
    throw new OAuthError(401, 'invalid_client', 'client_secret is required for this client.');
  }
  const incomingBuf = Buffer.from(hashApiKey(clientSecret), 'hex');
  const storedBuf = Buffer.from(client.client_secret_hash, 'hex');
  if (incomingBuf.length !== 32 || storedBuf.length !== 32 || !crypto.timingSafeEqual(incomingBuf, storedBuf)) {
    throw new OAuthError(401, 'invalid_client', 'Invalid client_secret.');
  }
}

const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour

/**
 * OAuth 2.0 Token Endpoint (POST /oauth/token)
 * Supports authorization_code (with mandatory PKCE S256) and refresh_token grants.
 */
export function exchangeOAuthToken(req: Request, body: Record<string, unknown>) {
  const grantType = typeof body.grant_type === 'string' ? body.grant_type.trim() : '';
  const { clientId, clientSecret } = extractClientCredentials(req, body);

  if (grantType === 'authorization_code') {
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri.trim() : '';
    const codeVerifier = typeof body.code_verifier === 'string' ? body.code_verifier.trim() : '';

    if (!code || !codeVerifier) {
      throw new OAuthError(
        400,
        'invalid_request',
        'code and code_verifier (PKCE S256) are required.',
      );
    }

    const authCode = store.consumeAuthCode(code);
    if (!authCode) {
      throw new OAuthError(400, 'invalid_grant', 'Authorization code is invalid, expired, or already used.');
    }

    const effectiveClientId = clientId || authCode.client_id;
    if (effectiveClientId !== authCode.client_id) {
      throw new OAuthError(400, 'invalid_grant', 'client_id does not match authorization code.');
    }

    const client = store.getDcrClient(authCode.client_id);
    if (!client) {
      throw new OAuthError(401, 'invalid_client', 'Unknown OAuth client.');
    }
    verifyConfidentialClientSecret(client, clientSecret);

    if (redirectUri && redirectUri !== authCode.redirect_uri) {
      throw new OAuthError(400, 'invalid_grant', 'redirect_uri mismatch.');
    }

    if (!verifyPkceS256(codeVerifier, authCode.code_challenge)) {
      throw new OAuthError(400, 'invalid_grant', 'PKCE S256 code_verifier verification failed.');
    }

    const accessToken = `arc_oat_${crypto.randomBytes(24).toString('hex')}`;
    const refreshToken = `arc_ort_${crypto.randomBytes(24).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();

    const tokenRecord: OAuthTokenRecord = {
      id: `otok_${crypto.randomBytes(8).toString('hex')}`,
      user_id: authCode.user_id,
      client_id: authCode.client_id,
      agent_id: authCode.agent_id,
      access_token_hash: hashApiKey(accessToken),
      refresh_token_hash: hashApiKey(refreshToken),
      scope: authCode.scope,
      expires_at: expiresAt,
      revoked: false,
      created_at: nowIso,
    };

    store.saveOAuthToken(tokenRecord, false);

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: authCode.scope,
    };
  }

  if (grantType === 'refresh_token') {
    const rawRefresh = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';
    if (!rawRefresh) {
      throw new OAuthError(400, 'invalid_request', 'refresh_token is required.');
    }

    const existing = store.findOAuthTokenByRefreshHash(hashApiKey(rawRefresh));
    if (!existing) {
      throw new OAuthError(400, 'invalid_grant', 'Refresh token is invalid or revoked.');
    }

    if (clientId && clientId !== existing.client_id) {
      throw new OAuthError(400, 'invalid_grant', 'client_id mismatch.');
    }

    const client = store.getDcrClient(existing.client_id);
    if (client) {
      verifyConfidentialClientSecret(client, clientSecret);
    }

    const newAccessToken = `arc_oat_${crypto.randomBytes(24).toString('hex')}`;
    const newRefreshToken = `arc_ort_${crypto.randomBytes(24).toString('hex')}`;
    const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();

    const rotated: OAuthTokenRecord = {
      ...existing,
      access_token_hash: hashApiKey(newAccessToken),
      refresh_token_hash: hashApiKey(newRefreshToken),
      expires_at: expiresAt,
    };

    store.saveOAuthToken(rotated, true);

    return {
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: newRefreshToken,
      scope: existing.scope,
    };
  }

  throw new OAuthError(
    400,
    'unsupported_grant_type',
    'Supported grant_types: authorization_code, refresh_token.',
  );
}
