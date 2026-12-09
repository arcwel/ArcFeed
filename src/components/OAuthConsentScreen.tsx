import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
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
import { useUiLayout } from '../lib/uiTheme';
import { ArcFeedWordmark } from './ArcFeedWordmark';
import { LockDuotoneIcon } from './ArcIcons';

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
      const placeholderKeyHash = await sha256Hex(generateScopedApiKey());
      const cleanName = agentName.trim().slice(0, 80) || context.client.client_name.slice(0, 80);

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

  const { uiLayout, isBento } = useUiLayout();

  return (
    <div
      data-layout={uiLayout}
      className={`flex min-h-screen flex-col items-center justify-center px-4 py-8 text-[var(--text-primary)] transition-colors duration-200 ${
        isBento ? 'bento-spatial-bg' : 'slate-workbench-bg'
      }`}
    >
      <div className="arc-card w-full max-w-md overflow-hidden">
        <div
          className={
            isBento
              ? 'flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4'
              : 'slate-card-header flex items-center justify-between gap-3 px-6 py-3.5'
          }
        >
          <ArcFeedWordmark variant="full" size="md" />
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">OAuth 2.0 MCP</span>
        </div>

        <div className="px-6 pb-6">

        {loadingContext || !authReady ? (
          <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
            Validating authorization request...
          </div>
        ) : contextError || !context ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/10 p-3.5 text-xs text-[#FCA5A5]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  Invalid Authorization Request
                </div>
                <p className="mt-1 leading-relaxed">{contextError}</p>
              </div>
            </div>
            <a
              href="/"
              className="arc-btn-secondary flex min-h-[44px] w-full items-center justify-center rounded-xl text-sm font-medium"
            >
              Return to ArcFeed
            </a>
          </div>
        ) : !user ? (
          <div className="mt-5 space-y-5">
            <div>
              <h1 className="text-base font-bold text-[var(--text-primary)]">
                Connect {context.client.client_name} to ArcFeed
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                Sign in with your Google account to choose which channels{' '}
                <strong className="text-[var(--text-primary)]">{context.client.client_name}</strong>{' '}
                may read and write via MCP.
              </p>
            </div>

            <div className="arc-inset space-y-1 p-3 text-xs text-[var(--text-secondary)]">
              <div className="flex justify-between gap-2">
                <span>Callback host</span>
                <span className="truncate font-mono text-[var(--text-primary)]">
                  {redirectHost}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Security</span>
                <span className="font-mono text-[var(--text-primary)]">PKCE S256 · DCR</span>
              </div>
            </div>

            {actionError && (
              <div className="rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
                {actionError}
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="arc-btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {signingIn ? 'Signing in...' : 'Continue with Google'}
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1 className="text-base font-bold text-[var(--text-primary)]">
                  Authorize {context.client.client_name}
                </h1>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Signed in as <span className="text-[var(--text-primary)]">{user.email}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => logOut()}
                className="arc-btn-secondary inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px]"
              >
                <LogOut className="h-3 w-3" />
                Switch
              </button>
            </div>

            <div className="arc-inset flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-[var(--text-secondary)]">
              <span>Redirect target</span>
              <span className="truncate font-mono text-[var(--text-primary)]">{redirectHost}</span>
            </div>

            <div>
              <label
                htmlFor="oauth-agent-name"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Agent Name in ArcFeed
              </label>
              <input
                id="oauth-agent-name"
                type="text"
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                maxLength={80}
                className="arc-input mt-1.5 min-h-[40px] w-full px-3 text-sm"
              />
            </div>

            {/* Channel Scope Picker */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  Channel Permissions
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Server-side Privacy Firewall
                </span>
              </div>

              <div className="arc-inset overflow-hidden">
                <div className="grid grid-cols-[1fr_68px_68px] border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] font-medium text-[var(--text-secondary)]">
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
                      className="grid grid-cols-[1fr_68px_68px] items-center border-b border-[var(--border-subtle)] last:border-b-0 px-3 py-2"
                    >
                      <span className="flex items-center gap-1.5 truncate font-mono text-xs text-[var(--text-primary)]">
                        {ch}
                        {ch === '#local-private' && (
                          <LockDuotoneIcon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        )}
                      </span>
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setReadChannels((prev) => toggleChannel(prev, ch))}
                          className={`h-7 w-11 rounded-lg border text-[11px] font-semibold transition-colors ${
                            canRead
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                          }`}
                        >
                          {canRead ? 'On' : 'Off'}
                        </button>
                      </div>
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setWriteChannels((prev) => toggleChannel(prev, ch))}
                          className={`h-7 w-11 rounded-lg border text-[11px] font-semibold transition-colors ${
                            canWrite
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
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
                  className="arc-input min-h-[36px] flex-1 px-2.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddCustomChannel}
                  className="arc-btn-secondary inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
            </div>

            {actionError && (
              <div className="rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
                {actionError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDeny}
                disabled={submitting}
                className="arc-btn-secondary min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold hover:border-[#EF4444]"
              >
                Deny
              </button>
              <button
                type="button"
                onClick={handleAuthorize}
                disabled={submitting}
                className="arc-btn-primary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {submitting ? 'Authorizing...' : 'Authorize'}
              </button>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>
                Creates an OAuth MCP agent linked to Firestore. Revocable anytime in Agents.
              </span>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
