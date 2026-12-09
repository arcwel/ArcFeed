import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Lock,
  LogIn,
  LogOut,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { DEFAULT_CHANNELS, isValidChannel } from '../../shared/types';
import {
  auth,
  db,
  getRuntimeConfig,
  handleFirestoreError,
  logOut,
  OperationType,
  signInWithGoogle,
  verifyOwnerAccess,
} from '../firebase';
import { generateDocId, generateScopedApiKey, sha256Hex } from '../lib/crypto';
import { ArcFeedWordmark } from './ArcFeedWordmark';

interface AuthorizeContextResponse {
  client: {
    client_id: string;
    client_name: string;
    redirect_uris: string[];
    grant_types: string[];
    response_types: string[];
    token_endpoint_auth_method: string;
  };
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: 'S256';
  state: string;
  scope: string;
}

export const OAuthConsentScreen: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [context, setContext] = useState<AuthorizeContextResponse | null>(null);
  const [contextError, setContextError] = useState<string | null>(null);
  const [loadingContext, setLoadingContext] = useState(true);

  const [agentName, setAgentName] = useState('Claude');
  const [availableChannels, setAvailableChannels] = useState<string[]>([...DEFAULT_CHANNELS]);
  const [readChannels, setReadChannels] = useState<string[]>([
    '#priority-triage',
    '#work-projects',
  ]);
  const [writeChannels, setWriteChannels] = useState<string[]>([
    '#priority-triage',
    '#work-projects',
  ]);
  const [customChannel, setCustomChannel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (!u) {
        if (active) {
          setUser(null);
          setAuthReady(true);
        }
        return;
      }

      if (getRuntimeConfig()?.ownerRestrictionEnabled) {
        const verdict = await verifyOwnerAccess(u);
        if (!active) return;
        if (!verdict.allowed) {
          setActionError(
            verdict.error ||
              'Access denied. This private ArcFeed instance is restricted to its configured owner.',
          );
          setUser(null);
          setAuthReady(true);
          await logOut().catch(() => {});
          return;
        }
      }

      if (active) {
        setUser(u);
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const resp = await fetch(`/api/oauth/authorize-context${window.location.search}`);
        const data = await resp.json();
        if (!active) return;
        if (!resp.ok) {
          setContextError(data.error_description || data.error || 'Invalid OAuth authorization request.');
        } else {
          const parsed = data as AuthorizeContextResponse;
          setContext(parsed);
          setAgentName(parsed.client.client_name || 'Claude');
        }
      } catch (err) {
        if (active) {
          setContextError(
            err instanceof Error ? err.message : 'Unable to reach OAuth server.',
          );
        }
      } finally {
        if (active) setLoadingContext(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const toggleChannel = (list: string[], ch: string) =>
    list.includes(ch) ? list.filter((c) => c !== ch) : [...list, ch];

  const handleAddCustomChannel = () => {
    const normalized = customChannel.trim().toLowerCase();
    const withHash = normalized.startsWith('#') ? normalized : `#${normalized}`;
    if (!isValidChannel(withHash)) {
      setActionError('Channel must start with # and use lowercase letters, numbers, or hyphens.');
      return;
    }
    setActionError(null);
    if (!availableChannels.includes(withHash)) {
      setAvailableChannels((prev) => [...prev, withHash]);
    }
    setCustomChannel('');
  };

  const handleSignIn = async () => {
    setSigningIn(true);
    setActionError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleAuthorize = async () => {
    if (!user || !context) return;
    setSubmitting(true);
    setActionError(null);

    try {
      const agentId = generateDocId('agent');
      // OAuth MCP agents authenticate via oauth_tokens; store a non-exposed random hash to satisfy schema
      const placeholderKeyHash = await sha256Hex(generateScopedApiKey());
      const cleanName = agentName.trim().slice(0, 80) || context.client.client_name.slice(0, 80);

      // 1. Create linked Agent document in Cloud Firestore (platform: "claude", auth_type: "oauth_mcp")
      const agentDocPayload = {
        user_id: user.uid,
        name: cleanName,
        platform: 'claude' as const,
        auth_type: 'oauth_mcp' as const,
        api_key_hash: placeholderKeyHash,
        read_channels: readChannels.slice(0, 20),
        write_channels: writeChannels.slice(0, 20),
        last_active_at: null,
        created_at: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'agents', agentId), agentDocPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `agents/${agentId}`);
      }

      // 2. Store OAuth Client document in Cloud Firestore linked to the new agent_id
      const oauthClientPayload = {
        user_id: user.uid,
        client_id: context.client.client_id,
        client_name: context.client.client_name.slice(0, 120),
        redirect_uris: context.client.redirect_uris.slice(0, 10),
        grant_types: context.client.grant_types.slice(0, 5),
        response_types: context.client.response_types.slice(0, 5),
        token_endpoint_auth_method: context.client.token_endpoint_auth_method.slice(0, 40),
        agent_id: agentId,
        created_at: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'oauth_clients', context.client.client_id), oauthClientPayload);
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `oauth_clients/${context.client.client_id}`,
        );
      }

      // 3. Mint single-use PKCE authorization code on server & redirect back to client
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/oauth/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          client_id: context.client.client_id,
          redirect_uri: context.redirect_uri,
          code_challenge: context.code_challenge,
          code_challenge_method: context.code_challenge_method,
          state: context.state,
          scope: context.scope,
          agent: {
            id: agentId,
            name: cleanName,
            platform: 'claude',
            auth_type: 'oauth_mcp',
            api_key_hash: placeholderKeyHash,
            read_channels: readChannels,
            write_channels: writeChannels,
          },
        }),
      });

      const result = await resp.json();
      if (!resp.ok || !result.redirect_to) {
        throw new Error(result.error_description || result.error || 'Authorization approval failed.');
      }

      window.location.assign(result.redirect_to);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to complete authorization.');
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (!context) return;
    const url = new URL(context.redirect_uri);
    url.searchParams.set('error', 'access_denied');
    url.searchParams.set('error_description', 'The user denied the authorization request.');
    if (context.state) {
      url.searchParams.set('state', context.state);
    }
    window.location.assign(url.toString());
  };

  let redirectHost = '';
  if (context?.redirect_uri) {
    try {
      redirectHost = new URL(context.redirect_uri).host;
    } catch {
      redirectHost = context.redirect_uri;
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0A0A0A] px-4 py-8 text-[#F5F5F5]">
      <div className="w-full max-w-md rounded-2xl border border-[#356CF6] bg-[#141414] p-6">
        <div className="flex items-center justify-between gap-3 border-b border-[#242424] pb-4">
          <ArcFeedWordmark variant="full" size="md" />
          <span className="font-mono text-[11px] text-[#A3A3A3]">OAuth 2.0 MCP</span>
        </div>

        {loadingContext || !authReady ? (
          <div className="py-10 text-center text-sm text-[#A3A3A3]">
            Validating authorization request...
          </div>
        ) : contextError || !context ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-[#EF4444] bg-[#0A0A0A] p-3.5 text-xs text-[#FCA5A5]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-[#F5F5F5]">Invalid Authorization Request</div>
                <p className="mt-1 leading-relaxed">{contextError}</p>
              </div>
            </div>
            <a
              href="/"
              className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#356CF6] bg-[#0A0A0A] text-sm font-medium text-[#F5F5F5] hover:bg-[#356CF6] hover:text-white transition-colors"
            >
              Return to ArcFeed
            </a>
          </div>
        ) : !user ? (
          <div className="mt-5 space-y-5">
            <div>
              <h1 className="text-base font-semibold text-[#F5F5F5]">
                Connect {context.client.client_name} to ArcFeed
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">
                Sign in with your Google account to choose which channels{' '}
                <strong className="text-[#F5F5F5]">{context.client.client_name}</strong> may read
                and write via MCP.
              </p>
            </div>

            <div className="rounded-lg border border-[#262626] bg-[#0A0A0A] p-3 text-xs text-[#A3A3A3] space-y-1">
              <div className="flex justify-between gap-2">
                <span>Callback host</span>
                <span className="font-mono text-[#F5F5F5] truncate">{redirectHost}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Security</span>
                <span className="font-mono text-[#F5F5F5]">PKCE S256 · DCR</span>
              </div>
            </div>

            {actionError && (
              <div className="rounded-lg border border-[#EF4444] bg-[#0A0A0A] p-3 text-xs text-[#FCA5A5]">
                {actionError}
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#356CF6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2958D8] disabled:opacity-50 transition-colors"
            >
              <LogIn className="h-4 w-4" />
              {signingIn ? 'Signing in...' : 'Continue with Google'}
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1 className="text-base font-semibold text-[#F5F5F5]">
                  Authorize {context.client.client_name}
                </h1>
                <p className="mt-0.5 text-xs text-[#A3A3A3]">
                  Signed in as <span className="text-[#F5F5F5]">{user.email}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => logOut()}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#2A2A2A] px-2 text-[11px] text-[#A3A3A3] hover:text-[#F5F5F5] shrink-0"
              >
                <LogOut className="h-3 w-3" />
                Switch
              </button>
            </div>

            <div className="rounded-lg border border-[#262626] bg-[#0A0A0A] px-3 py-2 text-[11px] text-[#A3A3A3] flex items-center justify-between gap-2">
              <span>Redirect target</span>
              <span className="font-mono text-[#F5F5F5] truncate">{redirectHost}</span>
            </div>

            <div>
              <label
                htmlFor="oauth-agent-name"
                className="block text-xs font-medium text-[#A3A3A3]"
              >
                Agent Name in ArcFeed
              </label>
              <input
                id="oauth-agent-name"
                type="text"
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                maxLength={80}
                className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-sm text-[#F5F5F5] focus:border-[#356CF6] focus:outline-none"
              />
            </div>

            {/* Channel Scope Picker */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D4D4D4]">Channel Permissions</span>
                <span className="text-[11px] text-[#737373]">Server-side Privacy Firewall</span>
              </div>

              <div className="overflow-hidden rounded-lg border border-[#262626] bg-[#0A0A0A]">
                <div className="grid grid-cols-[1fr_68px_68px] border-b border-[#1F1F1F] px-3 py-2 text-[11px] font-medium text-[#A3A3A3]">
                  <span>Channel</span>
                  <span className="text-center">Read</span>
                  <span className="text-center">Write</span>
                </div>
                {availableChannels.map((ch) => {
                  const canRead = readChannels.includes(ch);
                  const canWrite = writeChannels.includes(ch);
                  return (
                    <div
                      key={ch}
                      className="grid grid-cols-[1fr_68px_68px] items-center border-b border-[#1A1A1A] last:border-b-0 px-3 py-2"
                    >
                      <span className="flex items-center gap-1.5 font-mono text-xs text-[#F5F5F5] truncate">
                        {ch}
                        {ch === '#local-private' && (
                          <Lock className="h-3 w-3 text-[#737373] shrink-0" />
                        )}
                      </span>
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setReadChannels((prev) => toggleChannel(prev, ch))}
                          className={`h-7 w-11 rounded border text-[11px] font-medium transition-colors ${
                            canRead
                              ? 'border-[#356CF6] bg-[#356CF6] text-white'
                              : 'border-[#2E2E2E] bg-[#141414] text-[#737373]'
                          }`}
                        >
                          {canRead ? 'On' : 'Off'}
                        </button>
                      </div>
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setWriteChannels((prev) => toggleChannel(prev, ch))}
                          className={`h-7 w-11 rounded border text-[11px] font-medium transition-colors ${
                            canWrite
                              ? 'border-[#356CF6] bg-[#356CF6] text-white'
                              : 'border-[#2E2E2E] bg-[#141414] text-[#737373]'
                          }`}
                        >
                          {canWrite ? 'On' : 'Off'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customChannel}
                  onChange={(e) => setCustomChannel(e.target.value)}
                  placeholder="Add custom #channel"
                  className="min-h-[36px] flex-1 rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-2.5 font-mono text-xs text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#356CF6] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomChannel}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#2E2E2E] bg-[#0A0A0A] px-2.5 text-xs font-medium text-[#F5F5F5] hover:border-[#356CF6]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
            </div>

            {actionError && (
              <div className="rounded-lg border border-[#EF4444] bg-[#0A0A0A] p-3 text-xs text-[#FCA5A5]">
                {actionError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDeny}
                disabled={submitting}
                className="min-h-[44px] rounded-lg border border-[#2E2E2E] bg-[#0A0A0A] px-4 py-2 text-xs font-semibold text-[#D4D4D4] hover:border-[#EF4444] hover:text-white transition-colors"
              >
                Deny
              </button>
              <button
                type="button"
                onClick={handleAuthorize}
                disabled={submitting}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#356CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2958D8] disabled:opacity-50 transition-colors"
              >
                <Check className="h-4 w-4" />
                {submitting ? 'Authorizing...' : 'Authorize'}
              </button>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[#737373]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#356CF6] shrink-0" />
              <span>Creates an OAuth MCP agent linked to Firestore. Revocable anytime in Agents.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
