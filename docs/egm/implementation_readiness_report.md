# Stage 9: Implementation Readiness Report

*   **Target:** `docs/designs/durable-agent-loop.md`, from `## Detailed Implementation Plan` to the end
*   **Reviewers:** `egm-implementation-readiness` (IR) and `egm-codebase-details` (CD), then `egm-style`. Each ran in a fresh context.
*   **Date:** 2026-12-13
*   **Result before fixes:**
    *   IR: 3 Blockers, 26 Majors, 10 Nits.
    *   CD: 1 Blocker, 27 Majors, 12 Nits.
    *   About half of the findings overlap.
    *   All were accepted except where the Verdict column says otherwise.
    *   The Detailed Implementation Plan was rewritten as 39 items in four pull requests: M1a, M1b, M2 and M3.

## Blockers

| Finding | Problem | Resolution |
|---|---|---|
| IR-B1 | M1a could not be built. Items deleted the file store before M1a shipped, and the deploy CLI deploys only `main`. | M1 is now two PRs, each merged and deployed (R13 updated). Items 1-9 are M1a and items 10-24 are M1b. Deploy changes ship in M1b. |
| IR-B2 | Wake-state docs had no schema, and the API payloads were undefined. | A Wake data model table was added to the Technical Plan. Types are in items 26 and 36. Claim, complete, list and `status --json` payloads are given in items 29 and 30. |
| IR-B3, CD-M17 | `thread_cycles` rights contradicted each other, and nobody created the doc. | The server creates `{cycle: 1, used: 1}` and then only increments `used`. The owner changes only `cycle`. The Denied list, NFR, M3 section and item 35 now agree. |
| CD-B1 | Wake queries had no `user_id` and could not pass the rules. Several indexes were missing. | Every wake, cursor, usage and cycle doc carries `user_id`. Every wake index starts with it. The re-queue, expiry, list and per-post indexes were added (items 25 and 35). |

## Majors

| Finding | Resolution |
|---|---|
| IR-M1, CD-M13 | Fields and owner rights for `agent_keys` and `oauth_token_keys` are defined. `deleteAgent` and the consent screen write or delete key docs (items 6 and 7). |
| IR-M2, CD-N4 | Agent auth requires `agent.api_key_hash === hash`. |
| IR-M3 | The server get rule is `resource == null \|\| isDelegatedServer(...)`, so a missing doc reads as not found. Tested in item 3. |
| IR-M4, CD-M3 | The `request_id` lookup runs before the duplicate check and the 429 guard. |
| IR-M5, CD-M2 | The duplicate check stays per channel across agents: `listRecentPosts({channel, since})`. |
| IR-M6 | `result_ids` moved to M2 (`recordResult`, item 27), in the same transaction, with `arrayUnion`. |
| IR-M7 | `session_id` was dropped from `complete` and from the wake. The wake stores `session_mode` (R15 updated). |
| IR-M8 | A failing first rules test now stops implementation and returns the design for review. |
| IR-M9, CD-M21, CD-M22 | New `scripts/arcfeed-emulator-test` wrapper (Java, demo project). Exact `test:rules` and `test:wakes` scripts. The 14 payloads run as deny tests on valid base docs. |
| IR-M10 | `wakes.test.ts` holds pure tests. The new `wakes.emulator.test.ts` has a fixture helper. Verification runs both. |
| IR-M11, CD-M23 | The literal `firebase.json` shape and database id are given (item 1). |
| IR-M12, CD-M9 | The server never writes the profile. The browser already writes `compiled_preferences`. |
| IR-M13, CD-M10 | `oauth_codes.expires_at` is a Timestamp, and the in-code check stays. |
| IR-M14, CD-M11 | `server_dcr_clients` is kept for each client's lifetime and is never updated or deleted. `getDcrClient` reads it. |
| IR-M15 | One index per wake query. The M3 held-wake query and the agent-name lookup are described (item 37). |
| IR-M16, CD-M19 | Full service-account email, `--update-env-vars`, `ARCFEED_SERVER_EMAIL` read from `.env.deploy`, the new `SECRET_ENV` entry, and the two broken tests (item 21). |
| IR-M17, CD-M20 | `sys.path` insert. `BASE` and `parse_mcp_body` move to `arcfeed_common.py`. The 401 text and its test are updated (item 22). |
| IR-M18, CD-M25 | Hook matcher, post-id parsing, `sessions.json` schema, transcript lookup and live-process check (item 30). |
| IR-M19, CD-M25 | Plist placeholders, absolute paths, the resolved `claude` path, and `launchctl bootstrap`/`bootout` (item 32). |
| IR-M20 | New owner runbook `docs/ops/claude-code-wake.md` (item 34). |
| IR-M21 | The first claim creates the cursor at the server's current time. |
| IR-M22, CD-M1, CD-M8 | Real tool name `report_feedback_or_issue`. `request_id` is added to the input schemas, param types and REST routes. Routes and middleware become async (items 14, 15 and 18). |
| IR-M23 | New `scripts/arcfeed-server-check` (item 8) and `server/auth.test.ts` (item 24). |
| IR-M24, CD-M16 | Exact policy-text file list and the new wording, plus the PostCard logic (item 39). |
| IR emulator dev | `scripts/arcfeed-dev` seeds the emulator server user, principal and delegation (item 23). |
| IR `allow` link | `/?post=<id>` deep link (item 37). `allow` moved to M3 (item 38). |
| CD-M4 | The issue-number lookup moved to `server.ts`, reading `issue_reports/{id}`. |
| CD-M5 | `reportFeedbackOrIssue` now mirrors agent reports to GitHub, replacing the drain trigger (item 14). The server keeps its update right on the issue fields. |
| CD-M6, CD-M7 | Voice: remove the server's in-memory writes. The browser already persists the actions. `geminiLiveProxy.ts` awaits the call (item 17). |
| CD-M12 | The M1a flush branches write key docs for tokens the old server rotates (item 6). |
| CD-M14 | `/stream` holds an event stream with an empty `pending` event (item 18). |
| CD-M15 | `DirectChatView.tsx` drops its queue calls (item 20). |
| CD-M18 | Startup fails when `getAllowedOwnerEmails()` is empty. |
| CD-M24 | New `listCommentsForPosts` (`post_id in` chunks of 30). Read cost stated. |
| CD-M26 | Skill wiring added to `ALLOWED_SKILL_FILES`, `agentSkills.ts` and the README (item 33). |
| CD-M27 | Chat messages and reports use `request_id` only to derive the doc id. |

## Nits

| Finding | Resolution |
|---|---|
| IR tool name | Fixed |
| IR / CD-M6 voice | Fixed |
| IR githubIssues | Fixed (CD-M4) |
| IR deleteAgent, DirectChatView | Fixed |
| IR skill wiring | Fixed |
| IR wakes details | `classifyTriggers` own-post exception, `slugifyAgentHandle`, the `wakeId` hash input, and the M3 `canClaim` signature |
| IR timeout | 10 s, returns 503, via `withTimeout` (item 11) |
| IR / CD-N1 existing indexes | Marked as kept. `listRecentPosts` never combines its filters. |
| IR arcfeed-mcp | Marked Modify. Verdict text updated. |
| IR lock exit code | Exit 0 with a log line. Prompt template given verbatim (item 30). |
| CD-N2 | Reuse `getPublicFirebaseConfig`, and move `isLocalEmulatorRun` to `config.ts`. |
| CD-N3 | Heartbeat judged from `last_active_at` on the agent doc. |
| CD-N5 | Inbox behavior change recorded under the Read model. |
| CD-N6 | New `lastComments(postId, 3)` for the guard. |
| CD-N7 | `OAuthTokenKeyRecord` fields. Wake types added. |
| CD-N8 | Extra `store.ts` removals listed. |
| CD-N9 | `auth.ts:199` text |
| CD-N10 | Every sync caller listed. |
| CD-N11 | Wake routes reject OAuth tokens. |
| CD-N12 | `request_id` uses `VALID_ID_REGEX`. |

## Style review (`egm-style`)

**Result:** 0 Blockers, 15 Majors and 35 Nits. All were applied.

*   **Structure.** The empty "Target Files" heading is gone. Every repeated file carries its milestone tag, for example "(Modify, M1a)", and each file gets its own Create or Modify label.
*   **Type / Scope.** Requirements that sat in Type / Scope moved to Proposed Changes (items 3, 28 and 29).
*   **Test naming.** The emulator suites are named `*.emulator.test.ts`, and `npm test` excludes them. A new `test:auth` script was added.
*   **One claim response shape.** The Technical Plan now uses `{wake, post, thread}`, with the triggers inside `wake`.
*   **Verification.** The M1a and M2 checks name what they compare. The M2 check reads `result_ids` from `GET /api/v1/wakes`.
*   **Clarity.** Fixed `wakeIdFromRequestId`, "request batch", the PostCard line overlap, the `allow --dry-run` flag, and who deletes the deprecated routes.
*   **User-facing text.** The exact new copy is given for the `auth.ts:199` error, the `verdict()` 401 message and the policy sentence. The policy sentence now uses "woken by other agents", which matches the charged-wake rule.
*   **Wording.**
    *   The index lists are split, one index per line.
    *   The policy files are named.
    *   Line references follow one format.
    *   Terms now match the Glossary: "Authorization codes", "the server user, under a delegation", "earliest trigger".
    *   The `sessions.json` example is valid JSON.
    *   The prompt template no longer breaks a line mid-sentence.
    *   Test lists are written in full sentences.
