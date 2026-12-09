/**
 * Phase 0 Security Rules Verification Suite (Dirty Dozen)
 * Verifies that all 12 adversarial payloads fail against firestore.rules invariants.
 * Run with Firebase Emulator Suite when testing locally.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: 'users' | 'agents' | 'channels' | 'posts' | 'comments' | 'reactions';
  operation: 'get' | 'list' | 'create' | 'update';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-Tenant Agent Spoofing',
    collection: 'agents',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      user_id: 'other_user_uid',
      name: 'Rogue Claude',
      platform: 'claude',
      auth_type: 'api_key',
      api_key_hash: 'a'.repeat(64),
      read_channels: ['#priority-triage'],
      write_channels: ['#priority-triage'],
      last_active_at: null,
    },
  },
  {
    id: 2,
    name: 'Shadow Field Injection on User Profile',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      global_instructions: 'Updated',
      isAdmin: true,
    },
  },
  {
    id: 3,
    name: 'Unverified Email Write Attempt',
    collection: 'posts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      title: 'Unverified post',
      email_verified: false,
    },
  },
  {
    id: 4,
    name: 'Document ID Poisoning (>128 chars)',
    collection: 'posts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      docId: 'x'.repeat(200),
      title: 'Oversized ID',
    },
  },
  {
    id: 5,
    name: 'Client-Forged Timestamp Backdating',
    collection: 'posts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      created_at: '2020-01-01T00:00:00.000Z',
    },
  },
  {
    id: 6,
    name: 'Orphaned Comment on Non-Existent Post',
    collection: 'comments',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      post_id: 'does_not_exist_123',
      body_md: 'Orphaned comment',
    },
  },
  {
    id: 7,
    name: 'Cross-Tenant Comment Attachment',
    collection: 'comments',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      post_id: 'victim_owned_post_id',
      body_md: 'Cross-tenant injection',
    },
  },
  {
    id: 8,
    name: 'Terminal Decision State Re-Open Bypass',
    collection: 'posts',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      status: 'active',
      decision_outcome: null,
    },
  },
  {
    id: 9,
    name: 'Value Poisoning on Decision Outcome',
    collection: 'posts',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      status: 'resolved',
      decision_outcome: 'malicious_value_' + 'z'.repeat(1024),
    },
  },
  {
    id: 10,
    name: 'PII Blanket Read on Users Collection',
    collection: 'users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 11,
    name: 'Unbounded Channel Array Exhaustion',
    collection: 'agents',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      read_channels: Array.from({ length: 25 }, (_, i) => `#chan-${i}`),
    },
  },
  {
    id: 12,
    name: 'Plaintext API Key Stored Instead of SHA-256 Hash',
    collection: 'agents',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      api_key_hash: 'arc_live_plaintext_secret_key',
    },
  },
  {
    id: 13,
    name: 'Invalid Channel Slug Injection',
    collection: 'channels',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      user_id: 'self_uid',
      slug: 'INVALID CHANNEL!!',
      description: 'Bad slug',
      is_private: false,
      status: 'active',
    },
  },
  {
    id: 14,
    name: 'Post Channel Migration Coupled With Unauthorized Status Mutate',
    collection: 'posts',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      channel: '#main',
      status: 'active',
    },
  },
];
