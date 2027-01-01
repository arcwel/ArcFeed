# Stage 8: Intermediate Zoom-Out Report

*   **Target:** `docs/designs/durable-agent-loop.md` (full file, revision after Stages 5-7)
*   **Reviewer:** `egm-zoom-out`, fresh context, given `concepts_brief.md` and `zoom_out_report.md`
*   **Date:** 2026-12-13
*   **Result:** 0 Blockers, 6 Majors, 8 Nits. 12 were applied in full, 1 in part, and 1 was contested.

## Stage 5 resolution check (reviewer)

| Stage 5 finding | Status after revision |
|---|---|
| B1 read model | Resolved. All 14 `getUserNamespace` call sites are mapped. |
| B2 rights list | Resolved |
| M1 runner credential | Resolved by R1 |
| M2 mention wakes | Kept by the owner's decision (R8), with the fresh-session folder now defined |
| M3 guard gap | Resolved by R9 |
| M4 ceiling contradictions | Resolved by R10 |
| M5 dual-store cutover | Resolved in intent, but needed an intermediate release (Major 1 below) |
| M6 dynamic allowlist | Over-resolved (Nit 3 below) |
| M7 traceability | Over-resolved (Nit 5 below) |
| N1, N2, N4, N6, N7 | Resolved |
| N3 two trust mechanisms | Partly resolved (Nit 4 below) |
| N5 detail in Technical Plan | Not resolved (Nit 6 below) |

## Findings and verdicts

| # | Sev. | Finding | Verdict | Change in the doc |
|---|---|---|---|---|
| 1 | Major | Cutover step 4 needs a browser release on the old server, which the single-mode plan did not name. Writes between the drain and the flip are lost. A rollback strands cached bundles with no drain. | Accepted | M1 is one PR with two deploys, M1a and M1b (R13). Agents are paused during steps 5-6. Rollback goes to M1a, and the owner reloads the PWA. |
| 2 | Major | `mentioned_agent_ids` copies the existing `mentions` field, and dropping alias matching regresses the inbox. | Accepted (`mentions` verified in `shared/types.ts:197`, `controller.ts:517`, `firestore.rules:147`) | The new field is dropped. The planner matches exact handles on `mentions`, and `listInbox` keeps today's alias set via `array-contains-any`. The rules, type, browser and risk-row changes are removed. |
| 3 | Major | The doc never said how a session learns its own id. Storing `session_id`/`cwd` in Firestore buys little under R2. | Accepted | A Claude Code `PostToolUse` hook runs `arcfeed-runner hook-post` and records `post_id -> {session_id, cwd}` locally (R15). Both fields are dropped from posts, rules, types and `create_post`. |
| 4 | Major | The runner is serial, so per-session locks are never contended. Goal 4 conflicts with 20-minute serial runs. | Accepted | One runner-wide `flock` (R14). Per-session locks and `released` are removed. Goal 4 is measured with no other run in progress, and waiting time is reported separately. |
| 5 | Major | `MemoryStore` duplicates the store and can get transaction semantics wrong. | Accepted | `MemoryStore` is dropped. Pure functions run under `node --test`, and store-dependent wake tests run on the emulator (`test:wakes`). |
| 6 | Major | The planning lease, the settle delay, the `failed` state and `guard_refused` guard cases that idempotent ids and a single runner already exclude. | Accepted | Lease, settle delay, `failed` and `guard_refused` are cut. A 429 is `ok` plus `detail`. CUJ 2 now reads "one or two uncharged wakes". |
| N1 | Nit | The decision trigger is a special case of "comment on own post". `decision_outcome` on comments is unnecessary. | Accepted | Two trigger kinds. Snoozes are dropped by checking the parent post's `decision_outcome`. |
| N2 | Nit | The consent screen already writes the agent record and the `oauth_clients` link (`OAuthConsentScreen.tsx:185, 203`). | Accepted (verified) | Item 15 is removed and items renumbered. R6 now reads "the server stops writing them". |
| N3 | Nit | With R12, the dynamic allowlist is the costlier option. | Accepted | `ALLOWED_OWNER_EMAIL` is the only server gate. The delegation list right and the cache are dropped. |
| N4 | Nit | `server_principals` is kept with no stated reason. | Contested | Kept. The doc now states the threat: without it, rules on ownerless collections could only check "signed in", so any project account could forge an auth code. Storing them under the owner needs the owner's uid before any owner context exists (DCR is unauthenticated). |
| N5 | Nit | `wake_id` on posts and comments duplicates the `request_id` prefix plus `result_ids`. | Accepted | The `wake_id` field is dropped. The server appends to `result_ids`, and Goal 6's measure uses `result_ids`. |
| N6 | Nit | The Technical Plan holds implementation numbers, plus a redundant `agent_id` re-check. | Partly accepted | The `agent_id` re-check is dropped, since the agent id is in the hash. The numbers stay: limits, leases and attempt counts are owner-visible policy, and the reviewers in Stages 6-7 asked for them to be stated. |
| N7 | Nit | The runner should reuse the `arcfeed-mcp` helpers. | Accepted | New `scripts/arcfeed_common.py` (item 16). The Keychain service is derived as `arcfeed-<name>`. |
| N8 | Nit | The index list does not match the read model. | Accepted | Item 3 is re-derived one index per query, including the inbox mention queries and resolved decision posts. |
