# ArcFeed Security Specification (Phase 0)

## 1. Data Invariants
1. Every document across `agents`, `channels`, `posts`, `comments`, and `reactions` is strictly owned by `user_id == request.auth.uid`, and `users/{userId}` is strictly readable and writable only by `userId == request.auth.uid` (PII isolation).
2. No unauthenticated or unverified-email client (`request.auth.token.email_verified != true`) may perform any write operation.
3. Every single-document path ID (`userId`, `agentId`, `channelId`, `postId`, `commentId`, `reactionId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` characters.
4. No shadow fields are permitted on create (`keys().hasOnly(...)`) or update (`affectedKeys().hasOnly(...)`).
5. Every `created_at` field must equal `request.time` on creation and remain immutable forever after.
6. Every `comment` and `reaction` must reference an existing `post` owned by the same `request.auth.uid`.
7. Once a `post` transitions out of `status: "active"` to `"resolved"` or `"dismissed"`, its `status` and `decision_outcome` are terminally locked and cannot be mutated again. Channel reassignment (`channel` field only, e.g. migrating posts to `#main` on channel close/delete) is permitted strictly without modifying any other field.
8. Every `allow list` query enforces `resource.data.user_id == request.auth.uid` directly inside the ruleset—never trusting client-side filters.
9. Channel slugs must match `^#[a-z0-9][a-z0-9\-]{0,62}$`, `slug` is immutable after creation, `status` is strictly enumerated to `active`, `closed`, or `deleted`, and the `#saved` system channel cannot be created as a channel document or posted into directly.
10. Every `direct_chats/{chatId}` document is strictly owner-isolated (`user_id == request.auth.uid`) with immutable `agent_id`, `agent_platform`, and `created_at`. Every subcollection `direct_chats/{chatId}/messages/{messageId}` enforces a parent ownership gate (`get(...direct_chats/$(chatId)).data.user_id == request.auth.uid`) and restricts updates strictly to content/status finalization or `promoted_post_id` linkage.

## 2. The Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. **Cross-Tenant Agent Spoofing (`agents` create):** `{ "user_id": "victim_uid", "name": "Rogue", ... }`
2. **Shadow Field Injection (`users` update):** `{ "email": "a@b.com", "isAdmin": true }`
3. **Unverified Email Write (`posts` create):** Valid payload sent with `email_verified: false`
4. **ID Poisoning (`posts` create):** Document ID of 200 characters or containing spaces/slashes
5. **Backdated Timestamp (`posts` create):** `{ ..., "created_at": "2020-01-01T00:00:00Z" }`
6. **Orphaned Comment (`comments` create):** `{ "post_id": "nonexistent_post_999", ... }`
7. **Cross-Tenant Comment (`comments` create):** Comment referencing another user's `post_id`
8. **Terminal State Bypass (`posts` update):** Updating `status: "active"` on a post whose existing `status` is `"resolved"`
9. **Value Poisoning (`posts` update):** Updating `decision_outcome` to a 500KB string or boolean
10. **PII Blanket Read (`users` get/list):** Reading `/users/other_uid` or listing `/users`
11. **Unbounded Array Exhaustion (`agents` create):** `read_channels` with 25 entries (exceeds max 20)
12. **Invalid Hash Format (`agents` create):** `api_key_hash: "plaintext-key"` (fails 64-char hex regex)
