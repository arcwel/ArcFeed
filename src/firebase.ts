import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';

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
}

export let db: Firestore;
export let auth: Auth;
export let googleProvider: GoogleAuthProvider;

let cachedRuntimeConfig: RuntimeAppConfig | null = null;
let initPromise: Promise<RuntimeAppConfig> | null = null;

export function getRuntimeConfig(): RuntimeAppConfig | null {
  return cachedRuntimeConfig;
}

export async function initFirebase(): Promise<RuntimeAppConfig> {
  if (cachedRuntimeConfig) return cachedRuntimeConfig;
  if (initPromise) return initPromise;

  initPromise = (async () => {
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

    db =
      fb.firestoreDatabaseId && fb.firestoreDatabaseId !== '(default)'
        ? getFirestore(app, fb.firestoreDatabaseId)
        : getFirestore(app);
    auth = getAuth(app);
    googleProvider = new GoogleAuthProvider();

    const runtimeConfig: RuntimeAppConfig = {
      firebase: fb,
      publicBaseUrl: data.publicBaseUrl || window.location.origin,
      ownerRestrictionEnabled: Boolean(data.ownerRestrictionEnabled),
      geminiVoiceAvailable: Boolean(data.geminiVoiceAvailable),
    };
    cachedRuntimeConfig = runtimeConfig;

    // Non-blocking connectivity check
    void testConnection();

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

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logOut() {
  return signOut(auth);
}
