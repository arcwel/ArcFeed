import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  signInWithCredential,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

export interface PublicFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  firestoreDatabaseId?: string;
}

export interface RuntimeAppConfig {
  firebase: PublicFirebaseConfig;
  publicBaseUrl: string;
  ownerRestrictionEnabled: boolean;
  geminiVoiceAvailable: boolean;
  directChatCapabilities?: {
    geminiAvailable: boolean;
    anthropicAvailable: boolean;
    serverLocalAiAvailable: boolean;
  };
  /** Present only on local dev servers started against the Firebase emulator suite. */
  emulators?: { auth: string; firestore: string };
}

export let db: Firestore;
export let auth: Auth;
export let googleProvider: GoogleAuthProvider;

const RUNTIME_CONFIG_CACHE_KEY = 'arcfeed_runtime_config_v1';

let cachedRuntimeConfig: RuntimeAppConfig | null = null;
let initPromise: Promise<RuntimeAppConfig> | null = null;

export function getRuntimeConfig(): RuntimeAppConfig | null {
  return cachedRuntimeConfig;
}

function readCachedRuntimeConfig(): RuntimeAppConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(RUNTIME_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RuntimeAppConfig>;
    const fb = parsed.firebase;
    if (!fb || !fb.apiKey || !fb.authDomain || !fb.projectId || !fb.appId) return null;
    return {
      firebase: fb,
      publicBaseUrl: parsed.publicBaseUrl || window.location.origin,
      ownerRestrictionEnabled: Boolean(parsed.ownerRestrictionEnabled),
      geminiVoiceAvailable: Boolean(parsed.geminiVoiceAvailable),
      directChatCapabilities: parsed.directChatCapabilities,
      emulators: parsed.emulators,
    };
  } catch {
    return null;
  }
}

function writeCachedRuntimeConfig(config: RuntimeAppConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RUNTIME_CONFIG_CACHE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

function initializeSdkFromConfig(runtimeConfig: RuntimeAppConfig): void {
  const fb = runtimeConfig.firebase;
  const app: FirebaseApp = getApps().length
    ? getApp()
    : initializeApp({
        apiKey: fb.apiKey,
        authDomain: fb.authDomain,
        projectId: fb.projectId,
        appId: fb.appId,
        ...(fb.storageBucket ? { storageBucket: fb.storageBucket } : {}),
        ...(fb.messagingSenderId ? { messagingSenderId: fb.messagingSenderId } : {}),
      });

  const dbId =
    fb.firestoreDatabaseId && fb.firestoreDatabaseId !== '(default)'
      ? fb.firestoreDatabaseId
      : undefined;

  // Enable IndexedDB persistent local cache so PWA repeat opens render immediately from disk
  try {
    const cacheSettings = {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    };
    db = dbId ? initializeFirestore(app, cacheSettings, dbId) : initializeFirestore(app, cacheSettings);
  } catch {
    // Already initialized or IndexedDB unavailable (e.g. private browsing) — fall back safely
    db = dbId ? getFirestore(app, dbId) : getFirestore(app);
  }

  auth = getAuth(app);
  if (runtimeConfig.emulators) {
    const [host, port] = runtimeConfig.emulators.firestore.split(':');
    try {
      connectFirestoreEmulator(db, host, Number(port));
      connectAuthEmulator(auth, runtimeConfig.emulators.auth, { disableWarnings: true });
    } catch {
      // Already connected on a hot reload
    }
  }
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  // Complete any pending redirect sign-in (e.g. from iOS PWA standalone mode)
  void getRedirectResult(auth).catch(() => {});
  cachedRuntimeConfig = runtimeConfig;
}

async function fetchRemoteRuntimeConfig(): Promise<RuntimeAppConfig> {
  const resp = await fetch('/api/config', { cache: 'no-store' });
  const data = (await resp.json()) as Partial<RuntimeAppConfig> & { error?: string };

  if (!resp.ok || !data.firebase) {
    throw new Error(
      data.error ||
        'ArcFeed server did not return Firebase client configuration from /api/config.',
    );
  }

  const fb = data.firebase;
  if (!fb.apiKey || !fb.authDomain || !fb.projectId || !fb.appId) {
    throw new Error(
      'Incomplete Firebase config from /api/config. Set FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, and FIREBASE_APP_ID.',
    );
  }

  return {
    firebase: fb,
    publicBaseUrl: data.publicBaseUrl || window.location.origin,
    ownerRestrictionEnabled: Boolean(data.ownerRestrictionEnabled),
    geminiVoiceAvailable: Boolean(data.geminiVoiceAvailable),
    directChatCapabilities: data.directChatCapabilities,
    emulators: data.emulators,
  };
}

/**
 * Synchronous fast-path for repeat PWA launches: initializes Firebase immediately
 * from cached public config (0ms network wait) and refreshes /api/config in background.
 */
export function trySyncInitFirebase(): RuntimeAppConfig | null {
  if (cachedRuntimeConfig) return cachedRuntimeConfig;
  const cached = readCachedRuntimeConfig();
  if (!cached) return null;

  initializeSdkFromConfig(cached);

  // Refresh public metadata (e.g. geminiVoiceAvailable, ownerRestrictionEnabled) in background
  void fetchRemoteRuntimeConfig()
    .then((fresh) => {
      const sameProject =
        fresh.firebase.projectId === cached.firebase.projectId &&
        fresh.firebase.firestoreDatabaseId === cached.firebase.firestoreDatabaseId;
      writeCachedRuntimeConfig(fresh);
      if (sameProject) {
        cachedRuntimeConfig = fresh;
      }
    })
    .catch(() => {
      // Offline or cold-start delay — cached config keeps PWA running instantly
    });

  return cached;
}

export async function initFirebase(): Promise<RuntimeAppConfig> {
  if (cachedRuntimeConfig) return cachedRuntimeConfig;
  const syncReady = trySyncInitFirebase();
  if (syncReady) return syncReady;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const runtimeConfig = await fetchRemoteRuntimeConfig();
    writeCachedRuntimeConfig(runtimeConfig);
    initializeSdkFromConfig(runtimeConfig);

    // Non-blocking startup connectivity check (deferred so it never delays first paint)
    setTimeout(() => {
      void testConnection();
    }, 2000);

    return runtimeConfig;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function verifyOwnerAccess(
  user: User,
): Promise<{ allowed: boolean; error?: string }> {
  try {
    const idToken = await user.getIdToken();
    const resp = await fetch('/api/auth/verify', {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });
    if (resp.ok) {
      return { allowed: true };
    }
    const data = (await resp.json().catch(() => ({}))) as { error?: string };
    return {
      allowed: false,
      error:
        data.error ||
        'Access denied. This private ArcFeed instance is restricted to its configured owner.',
    };
  } catch {
    // Allow offline PWA cache access when already signed in and server is temporarily unreachable
    return { allowed: true };
  }
}

export function formatGoogleSignInError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  if (code === 'auth/unauthorized-domain') {
    return `Google sign-in is blocked on "${host}" because this hostname is not in Firebase Authorized Domains. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in window was closed before completing login. Try again.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In is disabled in Firebase Authentication. Enable the Google provider in Firebase Console → Authentication → Sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google Sign-In. Check your connection or ad/tracker blocker and try again.';
  }
  return err instanceof Error ? err.message : 'Unable to sign in with Google.';
}

/** Fixed test identity for the local auth emulator. Never used against a real project. */
const EMULATOR_TEST_USER = {
  sub: 'arcfeed-emulator-owner',
  email: 'owner@arcfeed.test',
  email_verified: true,
  name: 'Emulator Owner',
};

export async function signInWithGoogle() {
  if (cachedRuntimeConfig?.emulators) {
    return signInWithCredential(
      auth,
      GoogleAuthProvider.credential(JSON.stringify(EMULATOR_TEST_USER)),
    );
  }
  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (
      !isInIframe &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw new Error(formatGoogleSignInError(err));
  }
}

export async function logOut() {
  return signOut(auth);
}
