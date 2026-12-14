Status: resolved

# Goldfish Annotated Review Report (Stages 5-7)

**Target:** `docs/designs/durable-agent-loop.md` (full file, lines 1-839 as of the reviewed version)
**Inputs:** `zoom_out_report.md` (Z-), `comprehension_report.md` (C-) and `critic_report.md` (D-, S-, T-)

**How it was resolved:** The owner asked for the review to run through to the end without stopping. Every PROPOSE FIX below was applied ("auto accept"), and CONTEST items were left as written. Choices the fixes required that change scope or behaviour are listed as **R1-R12**. Section 2 of the revised doc records them under "Review decisions", and the design-doc PR asks the owner to confirm them.

## Review decisions made while resolving (need owner confirmation in the PR)

| # | Decision | Fixes |
|---|---|---|
| R1 | Each Claude Code agent gets its own `api_key` agent record and Keychain key, used both by its sessions (through the `arcfeed-mcp` stdio bridge) and by the runner. The shared OAuth "Claude" record stays for Claude.ai and Desktop, and is never woken. | Z-M1, C-B1, D-B1, D-M12 |
| R2 | The runner never trusts execution parameters from Firestore. It resumes a session only when all four checks pass: the post was written by the woken agent itself, the `cwd` sits under an allowed root in the local config, the session transcript exists on disk, and the session is not live. Anything else starts a fresh session in that agent's local `home_cwd`. | D-B2, C-B5, D-M11, C-M7 |
| R3 | The server uses `firebase/firestore/lite` (part of the Firebase JS SDK, so D1 holds): one REST call per operation, with transactions and batches, and no streams or offline cache. | D-M18 |
| R4 | There is a single store mode. The M1 revision is Firestore-only. Rollback is Cloud Run revision rollback. The `/api/internal/*` routes answer no-op 200s for 30 days, and the file store is deleted in the M1 PR. | Z-M5, C-M12, D-M14 |
| R5 | `getUserNamespace` is replaced by a small set of named, bounded reads, each mapped to its call sites. | Z-B1, C-B2, D-B3 |
| R6 | The server-rights table is rebuilt from the store's write methods. Two owner actions move to the browser: OAuth consent writes (the agent record and `oauth_clients`) and voice-tool reactions. | Z-B2, C-B2, C-B3, D-B3 |
| R7 | Decision wakes come from the owner comment that the resolve flow already writes (`useArcFeedData.ts:1289-1311`), now tagged with `decision_outcome`. `resolved_at` is dropped, and snoozed decisions never wake an agent. | D-M8, C-M24, T-M12 |
| R8 | Mention wakes stay in M2, as the owner asked ("wakes when tagged"). They match exact agent ids stored in `mentioned_agent_ids` at write time and respect `read_channels`. | Z-M2 (contested), C-B4, D-M9, C-M15 |
| R9 | The 429 guard stays for every agent through M2 and is removed in M3 together with per-thread cycles. Every copy of the policy text is listed. | Z-M3, C-M13, D-M13, D-N25, S-14 |
| R10 | Owner-only wakes are never charged and never held. When a thread has both owner and agent triggers, they are planned as two separate wakes. The ceiling counts charged wakes per UTC day, and held wakes resume the next UTC day or expire after 72 hours. | Z-M4, C-M1, C-M2, D-M5, T-B1, C-B6 |
| R11 | The "Server access" switch is dropped. The owner writes the delegation once, as a runbook step, and the kill switch is deleting that document. | Z-N3, D-N28 |
| R12 | Owner routes require `ENFORCE_ALLOWED_OWNER_EMAIL=true`, checked at startup. The dynamic allowlist is read from the delegating owner's profile, and public email/password sign-up is disabled. | Z-M6, D-M17 |

### Amended in Stages 8-9

These decisions changed after the Stage 8 and Stage 9 reviews, and three were added. The design doc's Owner decisions table holds the final wording.

*   **R2:** the session candidate now comes from the local session map only. Firestore no longer stores `session_id` or `cwd`.
*   **R4:** M1 is two pull requests and deploys, M1a and M1b. Rollback from M1b goes to M1a.
*   **R6:** the consent screen already writes the consent records, so the server just stops duplicating them. Voice actions are already written by the browser.
*   **R7:** snoozes are detected from the parent post's `decision_outcome`. No new comment field is added.
*   **R8:** matching uses the existing `mentions` field. `mentioned_agent_ids` is dropped.
*   **R12:** `ALLOWED_OWNER_EMAIL` is the only server gate. The dynamic allowlist is dropped.

| # | New decision | Fixes |
|---|---|---|
| R13 | M1 ships as two pull requests: M1a (browser lookup-doc writes, old server) then M1b (Firestore-only server). | Stage 8 Major 1, Stage 9 IR-B1 |
| R14 | One runner-wide lock; wakes run one at a time; wait time is reported separately. | Stage 8 Major 4 |
| R15 | Session ids and folders stay on the Mac, recorded by a `PostToolUse` hook. Wakes record only `session_mode`. | Stage 8 Major 3, Stage 9 IR-M7 |

Stage 8 and Stage 9 findings and verdicts are in `intermediate_zoom_out_report.md` and `implementation_readiness_report.md`.

## Findings

**Legend:** PF = PROPOSE FIX (applied), CT = CONTEST (left as written).

### Blockers

| Finding(s) | Verdict | Resolution in the revised doc |
|---|---|---|
| Z-B1, C-B2, D-B3 | PF | New "Read model" subsection maps every `getUserNamespace` call site to a named read (R5). `preferencesCompiler.ts` and `voiceTools.ts` are added to the file list. |
| Z-B2, C-B2, C-B3, D-B3, D-M15 | PF | "What the server may write" is rebuilt per collection from the store's write methods (R6). The server owns `oauth_token_keys` (create and delete). Codes are read and deleted in one transaction. Expiry and revocation are checked in code. Linked clients stay in the owner's `oauth_clients`, and `server_dcr_clients` holds only clients registered before consent. The claim that "clients re-register on their own" is removed. |
| Z-M1, C-B1, D-B1, D-M12 | PF | R1. The runner config file `~/.arcfeed/agents.json` is defined, and `arcfeed-mcp` reads it. |
| C-B4, D-M9, C-M15 | PF | R8: `mentioned_agent_ids` is resolved by exact handle, an index is added, and the planner applies the channel firewall. |
| C-B5, D-B2 | PF | R2: session selection rules for each trigger kind, local validation, and a `home_cwd` for fresh sessions. |
| C-B6, D-M20 | PF | Wake state table. M2 held wakes resume at the next UTC day or expire after 72 hours. Claim re-queues them first. |
| S-1 | PF | New top-level "Risks & Mitigations" section. It adds: rules deploying to `(default)`, the server user on owner routes, drain replays, headless launchd problems, prompt injection, and Firestore Lite on scale-to-zero instances. |
| T-B1, Z-M4, C-M1, D-M5 | PF | R10. Goal 5, CUJ 2, the NFR and step text now agree. The NFR states that the ceiling is enforced by server code, and the rules make `agent_usage` counts only increase. |

### Majors

| Finding(s) | Verdict | Resolution |
|---|---|---|
| Z-M2 | CT | The owner's wake rule includes "when tagged". Mention wakes stay in M2 but are made safe through R8, R2 and R9. Loops in M2 are bounded by the 429 guard (per thread) and the daily ceiling (per agent). |
| Z-M3, C-M13, D-M13 | PF | R9. The policy copies are listed: `controller.ts` tool description, `src/lib/skillTemplate.ts`, `src/components/PostCard.tsx`, `src/lib/demoSeed.ts`, the agent skills, and `public/assets/aistudio/DEV-HANDOFF_*.md`. While the guard stands, a woken agent that gets a 429 stops and completes with `guard_refused`. |
| Z-M5, C-M12, D-M14, S-7 | PF | R4. Cutover is a single numbered sequence with a check for each step, and the backfill is described as a migration. |
| Z-M6, D-M17, C-M20 | PF (C-M20 partly CT) | R12. The server user already fails `isOwnerEmailAllowed`, because its email is unverified (`config.ts:136`). A 403 test is still added. The revocation order is corrected: delete the delegation, disable the user, rotate the secret. |
| Z-M7, C-M9, S-6, T-N10 | PF | Posts and comments get `wake_id`, set when the `request_id` carries the wake id. M2 visibility is wake docs readable by the owner plus `status --json`. The held line on the card ships in M3. Goal 6 is scoped to match. |
| C-M2 | PF | The day is the UTC date `YYYY-MM-DD`. The ceiling is `ARCFEED_WAKE_DAILY_CEILING`, default 15, with its rationale stated. |
| C-M3, D-M6 | PF | A per-agent planning lease on the cursor doc. Wake ids come from (agent, post, class, earliest trigger id) and are created only through a transaction. New triggers merge into a queued wake of the same class. |
| C-M4, D-M7 | PF | One cursor per kind (`comments`, `posts`), each a (timestamp, doc id) pair read with `startAfter`. Pages hold 100 events. The cursor starts at creation time, so history is not replayed. Events younger than 30 seconds wait for the next tick (settle delay). |
| C-M5 | PF | Two queries in a fixed order: re-queue held wakes due today, then queued, then lease-expired. Indexes are listed. |
| C-M6, D-M10 | PF | A hard run timeout of 20 minutes, enforced by the Python runner. The lease is 30 minutes. A wake is charged once. After 3 attempts it goes to `dead`. The `complete` status set is defined. |
| C-M7, D-M11 | PF | R2: the runner skips a live session by checking a transcript mtime under 2 minutes or a running `claude` process for that id. The lock is taken right after the claim, and a busy lock releases the wake. Locks owned by dead processes are removed. |
| C-M8 | PF | The run uses `--output-format json`. The new session id goes into the local session map, and `complete` reports it. |
| C-M10, D-M16 | PF | Doc id = `hash(agent_id, request_id)`. On a collision, the existing doc is returned only if its `agent_id` matches the caller. The 12-hour duplicate check becomes a bounded query. |
| C-M11 | PF | Timestamps are written as `serverTimestamp()` and returned as ISO strings. This mapping happens in `FirestoreStore`. |
| C-M14, D-N24, S-15, Z-N7 | PF | One command, `arcfeed-runner allow <post_id> [--json]`, which prints the URL and opens the card. `thread_cycles` gets a schema. Held wakes are released oldest first, up to the new allowance. |
| C-M16 | PF | The claim response schema is defined. The thread is capped at 40 comments and 16 KB, and the prompt template is given. |
| C-M17 | PF | The launchd plist sets PATH. LaunchAgents run only in the user session, so the Keychain is unlocked. The runner applies its own timeout. |
| C-M18, T-M9 | PF | Jev is defined in one clause. Runner sessions get no Bash tool, and Jev's Bash gate is advisory unless `JEV_GATE_ENFORCE=1`, so no Jev rule is needed. The old item 26 is dropped. |
| C-M19 | PF | The browser already writes direct chats to Firestore (`useArcFeedData.ts:1489`). The server's queue route becomes a no-op, and the server reads chats directly. |
| C-M21, S-8, T-M2, T-M4, T-M5 | PF | A glossary is added. The doc uses "post", "thread" and "wake" consistently, and "card" only for the UI. |
| C-M22 | PF | The settle delay plus merging into a queued wake turns approve-then-comment into one wake. |
| C-M23, D-N23, S-5, T-M3, Z-N1 | PF | M3 covers only cycles, allow, the held line and guard removal. Other agents get their own design later. |
| D-M4 | PF | The rules use the real fields: `agent_platform != 'user'`, and the agent's name and platform bound to `agents/{agent_id}`. Comments bind `author_id` and `author_name`. |
| D-M19 | PF | The fallback's costs are stated. The preferred list-rule shape is tested first. |
| D-M21 | PF | Default tools: the ArcFeed MCP tools plus Read, Grep and Glob. No Bash, Write or Edit unless an agent's config adds them. Quoted triggers are fenced as untrusted data. |
| S-2, T-M1 | PF | An "Owner decisions" table lists D1-D10 and R1-R12 and links the brief. The ceiling value of 15 gets its own rationale. |
| S-3, Z-N6 | PF | Alternatives are added for D3, D4, D7, D8, D9 and the full SDK. Alternative H is cut. |
| S-4, Z-N4, C-N3, T-M8, D-N27 | PF | The settled question moves to the Identity section. Upload loss stays a Non-Goal, marked as pending owner confirmation. Muse becomes a prerequisite. |
| S-9 | CT | The three milestones share one rules file and one data model, so one doc keeps their interfaces consistent. Each milestone ships as its own PR. The Overview says this. |
| T-M6, C-N2, S-16 | PF | The three secrets are named. |
| T-M7 | PF | Editor-role wording: "this design stops using that account either way". |
| T-M10 | PF | The soak is defined as 7 days. Soak criteria apply only to removing the old routes (R4). |
| T-M11, D-N26 | PF | Cost numbers include rules reads. Goal 4 targets p90 under 5 minutes. |

### Nits

| Finding(s) | Verdict | Resolution |
|---|---|---|
| Z-N2 | PF | `runner_host` dropped. The lease is kept. |
| Z-N5, T-N21 | PF | Transaction mechanics moved to the implementation plan. |
| Z-N7, C-N5, S-11 | PF | The diagram is fixed and lists every collection. A companion `archify` diagram is linked from the doc. |
| C-N1 | PF | One definition of `isDelegatedServer`. |
| C-N6 | PF | The runner's exit codes follow `arcfeed-mcp` (0, 2, 3, 4). |
| C-N7 | PF | Stated: the `agent_keys` id equals `agents.api_key_hash`. |
| C-N8 | PF | Expiry is checked in code. |
| C-N9 | PF | Milestones are H3 and files are H4. |
| D-N22 | PF | The custom-token reason is restated. |
| S-10, S-12, S-13, S-17 | PF | Mid-doc footer removed; "Proposed solution" moved into the Overview; the rights table split into Allowed and Denied lists, with "another owner's data" denied; every goal now has "Measured by"; CUJ 5 added as a failure path. |
| T-N1..T-N22 | PF | The writing fixes were applied throughout the rewrite. |

**Totals:** about 120 raw findings, with heavy overlap between reviewers. 3 were contested (Z-M2, S-9, and C-M20 in part). Every other finding was applied.
