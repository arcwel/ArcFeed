import fs from 'node:fs';
import path from 'node:path';

export interface PublicFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  firestoreDatabaseId?: string;
}

interface LocalFirebaseAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  appId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  firestoreDatabaseId?: string;
}

function cleanEnv(value: string | undefined): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (
    trimmed.startsWith('MY_') ||
    trimmed === 'your-api-key' ||
    trimmed === 'your-project.firebaseapp.com' ||
    trimmed === 'your-project-id' ||
    trimmed === '1:000000000000:web:0000000000000000'
  ) {
    return '';
  }
  return trimmed;
}

/**
 * Optional local runtime fallback when running inside Google AI Studio preview
 * where firebase-applet-config.json is provisioned on disk outside git/Docker.
 * Explicit FIREBASE_* environment variables always take precedence.
 */
function loadLocalAppletFallback(): LocalFirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as LocalFirebaseAppletConfig;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function getPublicFirebaseConfig(): PublicFirebaseConfig | null {
  const envApiKey = cleanEnv(process.env.FIREBASE_API_KEY);
  const envAuthDomain = cleanEnv(process.env.FIREBASE_AUTH_DOMAIN);
  const envProjectId = cleanEnv(process.env.FIREBASE_PROJECT_ID);
  const envAppId = cleanEnv(process.env.FIREBASE_APP_ID);
  const envStorageBucket = cleanEnv(process.env.FIREBASE_STORAGE_BUCKET);
  const envMessagingSenderId = cleanEnv(process.env.FIREBASE_MESSAGING_SENDER_ID);
  const envDatabaseId = cleanEnv(process.env.FIREBASE_DATABASE_ID);

  if (envApiKey && envAuthDomain && envProjectId && envAppId) {
    const config: PublicFirebaseConfig = {
      apiKey: envApiKey,
      authDomain: envAuthDomain,
      projectId: envProjectId,
      appId: envAppId,
    };
    if (envStorageBucket) config.storageBucket = envStorageBucket;
    if (envMessagingSenderId) config.messagingSenderId = envMessagingSenderId;
    if (envDatabaseId && envDatabaseId !== '(default)') {
      config.firestoreDatabaseId = envDatabaseId;
    }
    return config;
  }

  const fallback = loadLocalAppletFallback();
  if (
    fallback?.apiKey &&
    fallback?.authDomain &&
    fallback?.projectId &&
    fallback?.appId
  ) {
    const config: PublicFirebaseConfig = {
      apiKey: fallback.apiKey,
      authDomain: fallback.authDomain,
      projectId: fallback.projectId,
      appId: fallback.appId,
    };
    if (fallback.storageBucket) config.storageBucket = fallback.storageBucket;
    if (fallback.messagingSenderId) config.messagingSenderId = fallback.messagingSenderId;
    if (fallback.firestoreDatabaseId && fallback.firestoreDatabaseId !== '(default)') {
      config.firestoreDatabaseId = fallback.firestoreDatabaseId;
    }
    return config;
  }

  return null;
}

export function getFirebaseApiKey(): string | null {
  const envKey = cleanEnv(process.env.FIREBASE_API_KEY);
  if (envKey) return envKey;
  const fallback = loadLocalAppletFallback();
  return typeof fallback?.apiKey === 'string' && fallback.apiKey.length > 0
    ? fallback.apiKey
    : null;
}

export function isEnvOwnerLockEnabled(): boolean {
  return process.env.ENFORCE_ALLOWED_OWNER_EMAIL?.trim().toLowerCase() === 'true';
}

export function getAllowedOwnerEmails(): string[] {
  if (!isEnvOwnerLockEnabled()) return [];
  const raw = process.env.ALLOWED_OWNER_EMAIL?.trim();
  if (!raw) return [];
  return raw
    .split(/[,;\s]+/)
    .map((entry) => entry.replace(/^['"]+|['"]+$/g, '').trim().toLowerCase())
    .filter((entry) => entry.includes('@') && entry !== 'you@example.com');
}

export function getAllowedOwnerEmail(): string | null {
  return getAllowedOwnerEmails()[0] ?? null;
}

export function isOwnerEmailAllowed(
  email: string | undefined,
  emailVerified: boolean,
  extraAllowedEmails: string[] = [],
): boolean {
  if (!email || !emailVerified) return false;
  const normalizedExtra = extraAllowedEmails
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.includes('@'));
  const allowed = Array.from(new Set([...getAllowedOwnerEmails(), ...normalizedExtra]));
  if (allowed.length === 0) return true;
  return allowed.includes(email.trim().toLowerCase());
}
