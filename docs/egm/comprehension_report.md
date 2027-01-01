# Goldfish Review Report: Stage 6 (Comprehension Test)

**Target:** `docs/designs/durable-agent-loop.md` (FeatureRange 1-464, DetailedRange 465-839)
**Reviewer:** `egm-comprehension` (fresh context; GoldfishContext: `docs/egm/concepts_brief.md`)

**Verdict:** A newcomer could not re-implement the design from the text alone.

**Counts:** 6 Blockers, 24 Majors, 9 Nits.

**Checked against:** `server/store.ts`, `server/controller.ts`, `firestore.rules`, `scripts/arcfeed-mcp`, `scripts/arcfeed-deploy.mjs`, `package.json`, `server.ts`, `src/lib/skillTemplate.ts`

**Overlap with Stage 5** (`zoom_out_report.md`):
* C-B1 = Z-M1 (runner credential)
* C-B2 = Z-B1 + Z-B2 (read model and server rights)
* C-M1 = Z-M4 (ceiling contradiction)
* C-M9 = Z-M7 (Goal 6)
* C-M12 = Z-M5 (cutover)
* C-M13 = Z-M3 (429 guard)
* C-M23 = Z-N1 (agent list)

## Blockers

### C-B1. The runner has no credential for Claude Code, and the config it reads does not exist. - Severity: Blocker
* **Affected Scope:** lines 285-287, 721-724, 734-735
* **Discrepancy Description:** The runner claims wakes with "that agent's key" from the Keychain, and reads agents from "the same config `arcfeed-mcp` uses".
  * `arcfeed-mcp` has no config file. It hard-codes `KNOWN_AGENTS = ("t3", "gemini", "muse")` (line 28) and reads Keychain service `arcfeed-<agent>`.
  * Claude Code, the only agent M2 supports, signs in with OAuth, not a scoped key.
  * The doc gives no mapping from an ArcFeed `agent_id` to local Claude sessions.
* **Rationale & Recommendation:** Define:
  * the runner's credential for Claude Code agents (for example, a scoped key in the Keychain);
  * the runner config file (path, schema, per-agent `agent_id`, Keychain service, `allowedTools`);
  * any change to `arcfeed-mcp`.

### C-B2. The server's Firestore rights do not cover what the store does today. - Severity: Blocker
* **Affected Scope:** lines 229-241, 252-254, 482-506, 597-602
* **Discrepancy Description:** The planned rules don't let the server do any of the following:
  * `getUserNamespace` (controller.ts ×8, directChat.ts, voiceTools.ts, preferencesCompiler.ts) returns the profile, reactions, direct chats and messages, issue reports and OAuth clients. The server can't read any of these.
  * `addAgentDirectChatMessage` (store.ts:542-576) updates `direct_chats/{id}` and flips queued messages to `delivered`.
  * `linkDcrClientToAgent` (store.ts:349-381, oauth.ts:340) writes `oauth_clients`.
  * `addAgentIssueReport` and `setGithubIssue` write `issue_reports`.
  * `syncUserSnapshot` (preferencesCompiler.ts:42, 206) writes the profile. That file is not in item 10.
  * `getDynamicAllowedEmails` and `getDynamicAuthorizedDomains` (auth.ts:194) have no Firestore-mode source.
* **Rationale & Recommendation:**
  * List every `ServerStore` method with its Firestore-mode behaviour, the collections it touches and its rule branch.
  * Define or replace `getUserNamespace`.
  * Extend the server rights table to cover `users`, `reactions`, `direct_chats`, `oauth_clients` and `issue_reports`.

### C-B3. The plan has the server write `oauth_token_keys`, but the rules let only the owner write them. - Severity: Blocker
* **Affected Scope:** lines 247-248, 487-490, 600-601
* **Discrepancy Description:**
  * Item 1 says only the owner creates and deletes `oauth_token_keys`. Item 10 says `oauth.ts` writes them on every token issue and refresh. New and rotated tokens therefore can't be looked up.
  * Nothing deletes the old hash doc on refresh, so a stale refresh hash still resolves.
* **Rationale & Recommendation:**
  * Decide who writes and deletes `oauth_token_keys`, and add a server create/delete branch scoped by the delegation.
  * Rotation must delete the old access and refresh hash docs atomically with the token update. Say whether that is a transaction or a batch.

### C-B4. The doc never says how the planner finds @mentions. - Severity: Blocker
* **Affected Scope:** lines 288-291, 528-530, 699-701
* **Discrepancy Description:**
  * Today `mentions` holds raw handles (controller.ts:517, 587), matched fuzzily by id, name, slug and platform (608-631). So `@claude` matches every Claude agent.
  * The doc gives no query field, operator, exact-match rule or index.
  * It doesn't say whether owner comments written in the browser resolve agent ids.
* **Rationale & Recommendation:**
  * Write a `mentioned_agent_ids: string[]` field at create time, from both the server and the browser.
  * Define how a handle resolves to exactly one agent.
  * Add the index, and write out the planner query exactly.

### C-B5. A mention wake resumes the wrong session. - Severity: Blocker
* **Affected Scope:** lines 275-278, 306-309, 736-739
* **Discrepancy Description:**
  * `session_id` and `cwd` belong to the post's author. When agent A is mentioned on agent B's card, resuming the post's session runs B's session.
  * For a card with no session, a "fresh session" has no `cwd` and no lock name.
* **Rationale & Recommendation:**
  * Give the session-selection rule for each trigger kind: own card, mention elsewhere, resolved decision.
  * Define the `cwd` and lock name when the card has no session.
  * Or state that such wakes always start fresh, and in which directory.

### C-B6. Held wakes are never released, and M2 has no expiry. - Severity: Blocker
* **Affected Scope:** lines 298-305, 332-336, 703-706, 790-793
* **Discrepancy Description:**
  * `claimNext` only looks at queued or lease-expired wakes. A wake held by the daily ceiling never gets looked at again.
  * The 72-hour expiry exists only in M3.
  * In M3, nothing turns `held` back into `queued` after "Allow 3 more". The owner writes only `thread_cycles`.
* **Rationale & Recommendation:** Define the held-wake state machine for M2 and M3:
  * who re-checks held wakes, and when;
  * the transition back to `queued`;
  * the M2 expiry;
  * the `held_reason` values.

## Majors

### C-M1. The daily ceiling contradicts itself. - Severity: Major
* **Affected Scope:** lines 85-86, 141-144, 319-322, 454-455
* **Discrepancy Description:**
  * Goal 5 and the NFR cap every wake.
  * CUJ 2 says an owner approval wake counts against the ceiling.
  * D9 (line 319) charges only wakes with a trigger from someone other than the owner, which leaves owner-triggered wakes uncapped.
* **Rationale & Recommendation:** Pick one rule, then align Goal 5, CUJ 2 and the NFR with it.

### C-M2. The "day" and the ceiling setting are undefined. - Severity: Major
* **Affected Scope:** lines 85, 300-303, 705
* **Discrepancy Description:**
  * `agent_usage/{agentId}_{date}` has no date format, time zone or reset time.
  * "Default 15" implies a setting, but the doc never names it.
* **Rationale & Recommendation:** Give the date format, the time zone, the usage doc's fields and where the ceiling is configured.

### C-M3. Replanning can rewrite or duplicate wakes. - Severity: Major
* **Affected Scope:** lines 293-297, 701-702
* **Discrepancy Description:**
  * A crash after the wake is written but before the cursor advances means the next replan rewrites the wake. If it was already claimed or done, it goes back to `queued`.
  * If a new event arrives in between, the trigger set changes, so the hash changes and a second wake covers the same old triggers.
  * The JS SDK has no create-only write outside a transaction.
  * The doc doesn't state the hash.
  * The doc doesn't say how a new wake merges with an already queued one on the same thread.
* **Rationale & Recommendation:** Specify:
  * the hash: algorithm, input and length;
  * create-if-absent through a transaction;
  * merging into a queued wake on the same thread;
  * why triggers can't be duplicated.

### C-M4. The cursor is undefined. - Severity: Major
* **Affected Scope:** lines 288-291, 514-517, 634
* **Discrepancy Description:**
  * `AgentCursorRecord` has no fields.
  * Three trigger kinds sort by different timestamps (`created_at` vs `resolved_at`).
  * Events that share the boundary timestamp are skipped.
  * The doc gives no starting value for a new agent.
* **Rationale & Recommendation:** Give the schema, the per-kind fields, a tie-break (timestamp plus doc id) and the initial value.

### C-M5. `claimNext` can't run as one query on the declared index. - Severity: Major
* **Affected Scope:** lines 298-299, 689, 703-704
* **Discrepancy Description:** "Queued or lease-expired" is an OR across `state` and `lease_until`. The index (`agent_id`, `state`, `created_at`) doesn't cover `lease_until`.
* **Rationale & Recommendation:** Write the exact queries, their order and the indexes they need.

### C-M6. Lease, run length, retries and failure are undefined. - Severity: Major
* **Affected Scope:** lines 304, 311-315, 721-723, 736-741
* **Discrepancy Description:**
  * A run is bounded only by `--max-turns 12`, with no wall-clock limit, and macOS has no `timeout`. A long run loses its 15-minute lease and gets run a second time.
  * The doc doesn't say whether a re-claim charges again.
  * The `complete` status values aren't given.
  * The brief's dead-letter after 3 failures is missing.
* **Rationale & Recommendation:** Define:
  * the run timeout and how the run gets killed;
  * lease renewal, or a lease length tied to that timeout;
  * charge-once;
  * the `status` enum;
  * the retry count and a dead-letter state the owner can see.

### C-M7. The lock-file logic doesn't hold. - Severity: Major
* **Affected Scope:** lines 306, 736-741
* **Discrepancy Description:**
  * An interactive Claude Code session that the owner opens never takes the runner's lock file, so the runner can't see it.
  * The runner claims first and locks second. A skipped wake stays `claimed`, and maybe charged, for the full 15-minute lease.
  * The doc doesn't say how stale locks get cleaned up.
* **Rationale & Recommendation:**
  * Say how the runner detects a session the owner has open, or drop that claim.
  * Take the lock before claiming, or release the claim when the lock is busy.
  * Define how stale locks are handled.

### C-M8. New session ids from headless runs are not saved. - Severity: Major
* **Affected Scope:** lines 306-309, 633
* **Discrepancy Description:**
  * A headless `--resume` can return a new session id, so later wakes resume a stale one.
  * The doc doesn't say who sets `WakeRecord.session_id`.
* **Rationale & Recommendation:** Use `--output-format json`, and say where the new id is written (wake, post, or both) and through which API.

### C-M9. Goal 6 can't be met with this data model. - Severity: Major
* **Affected Scope:** lines 89-91, 630-633, 743-744
* **Discrepancy Description:**
  * Nothing links a wake to what it posted.
  * M2 has no UI for held wakes.
  * `status --json` reports held wakes, but the claim API returns only a wake or 204, so the runner has no source for that list.
* **Rationale & Recommendation:**
  * Add `wake_id` to posts and comments, or result ids to the wake.
  * Add a status endpoint for the runner.
  * Scope Goal 6 to match what M2 actually delivers.

### C-M10. Idempotent creates are underspecified and can return another owner's doc. - Severity: Major
* **Affected Scope:** lines 265-268, 585-588, 608-610, 766-767
* **Discrepancy Description:**
  * In the JS SDK, `setDoc` on an existing id is an update. The rules deny it with permission-denied, not already-exists.
  * Doc ids are global, so a colliding `request_id` could return another owner's or another agent's doc.
  * The `request_id` format, and how a woken run derives it, are not stated.
  * Item 9 applies request ids to chats and issue reports, but item 11 adds them only to posts and comments.
* **Rationale & Recommendation:**
  * Use a create-only transaction.
  * Check the owner and agent on the existing doc.
  * Use the `isValidId` format, derive the id from the wake id, and list the tools that accept it.

### C-M11. Timestamp types change between file and Firestore modes. - Severity: Major
* **Affected Scope:** lines 252-254, 585-588
* **Discrepancy Description:**
  * The rules require `created_at == request.time` (firestore.rules:418, 453), so the server must write `serverTimestamp()`. Today the records hold ISO strings.
  * The same applies to `last_active_at`.
* **Rationale & Recommendation:** Define the timestamp mapping and the API response format.

### C-M12. The cutover order is missing and contradicts itself. - Severity: Major
* **Affected Scope:** lines 251-261, 456-459, 467-468, 669-675
* **Discrepancy Description:**
  * No step drains the queue to zero before the mode flip.
  * `/api/internal/*` 404s for cached PWA clients.
  * The runbook writes `delegations` before the rules that allow it are deployed.
  * The `agent_keys` backfill waits for the owner's next sign-in.
  * "Rules first" is missing from the runbook.
* **Rationale & Recommendation:** Write one numbered cutover with checks:
  * rules and indexes;
  * the server user and secret;
  * the delegation;
  * the owner sign-in for the backfill;
  * drain to zero;
  * the mode flip;
  * no-op `/api/internal/*`.

### C-M13. The 429 guard removal is given three different timings. - Severity: Major
* **Affected Scope:** lines 324-328, 463, 613-614
* **Discrepancy Description:**
  * The doc says the guard goes "in M2", then "once live", then "after a week".
  * During that week, a woken agent's reply can be refused.
  * Copies of the policy at controller.ts:1143 and in `src/lib/skillTemplate.ts` are not listed.
* **Rationale & Recommendation:** State one rule, say what a woken agent does on a 429, and list every copy of the policy text.

### C-M14. "Allow 3 more" has no defined scope, data or command. - Severity: Major
* **Affected Scope:** lines 150-153, 332-336, 645-648, 731-746, 783-801
* **Discrepancy Description:**
  * The doc gives three command forms: `arcfeed allow <card> --more 3`, `arcfeed allow <post>`, and `arcfeed-runner allow` (which only opens a browser).
  * `allowMore(agentId, postId)` is per agent, but CUJ 3 implies per card.
  * `ThreadCycleRecord` has no fields, and the claim transaction never reads it.
* **Rationale & Recommendation:** Define:
  * one command;
  * its scope;
  * the `thread_cycles` schema;
  * where the per-cycle count lives;
  * the M3 transaction's read set.

### C-M15. The channel privacy rule is not applied to wakes. - Severity: Major
* **Affected Scope:** lines 288-291, 699-701
* **Discrepancy Description:**
  * `get_mentions_inbox` filters by `read_channels` (controller.ts:605, 637, 648), but the planner may not.
  * A mention in a channel the agent can't read would wake it and leak the content into its prompt.
* **Rationale & Recommendation:** Have the planner drop events in channels outside `read_channels`, and test it.

### C-M16. The claim response and the prompt are not specified. - Severity: Major
* **Affected Scope:** lines 306-309, 721-722
* **Discrepancy Description:**
  * The shapes of `thread` and `triggers` aren't given.
  * Thread size has no cap.
  * There is no prompt template.
* **Rationale & Recommendation:** Give the JSON schema, the size limits and the prompt template text.

### C-M17. The launchd prerequisites for headless runs are missing. - Severity: Major
* **Affected Scope:** lines 284, 736-742, 756-761
* **Discrepancy Description:** The brief lists five problems:
  * PATH without Homebrew;
  * Keychain locked before login;
  * `-p` mode denying prompts;
  * the Jev confirm gate;
  * no `timeout`.

  The doc covers only `--allowedTools`, and doesn't give its contents.
* **Rationale & Recommendation:** Give:
  * the plist `EnvironmentVariables` PATH;
  * how the Keychain behaves before login;
  * the `allowedTools` list;
  * the config format.

### C-M18. The Jev rule is undefined and targets the wrong command. - Severity: Major
* **Affected Scope:** lines 315-317, 771-776
* **Discrepancy Description:**
  * The doc never defines Jev.
  * The risk is that Jev's gate stops the woken agent's own MCP `create_post` and `add_comment` calls, but the rule only marks the runner command as allowed.
* **Rationale & Recommendation:** Define Jev, list the tool calls that must be allowed, and give the exact rule text and its location.

### C-M19. Queued direct chats are lost in Firestore mode. - Severity: Major
* **Affected Scope:** lines 252-258
* **Discrepancy Description:** `queueDirectChatMessage` (store.ts:531-540, called at server.ts:411) keeps chats only in memory and on disk, and they were never synced. The doc claims the server holds no other data of its own, which leaves these out.
* **Rationale & Recommendation:** Say where queued chats live in Firestore mode and which rules apply.

### C-M20. The server user is not kept out of owner routes. - Severity: Major
* **Affected Scope:** Technical Plan (whole)
* **Discrepancy Description:** When the allowlist is empty, the server user's token passes `firebaseUserAuthMiddleware` (brief section 1, Major 2).
* **Rationale & Recommendation:** Make the owner middleware reject server-principal uids, and add a 403 test.

### C-M21. "Card" means three different things, and the doc has no glossary. - Severity: Major
* **Affected Scope:** Throughout
* **Discrepancy Description:**
  * "Card", "post", "thread" and "card thread" are used as if they meant the same thing.
  * In the code, a card is a carousel slide (`PostRecord.cards`).
* **Rationale & Recommendation:** Add a glossary covering wake, charge unit, cycle, held, snooze and the other terms. Use "post" and "thread" in the rules.

### C-M22. CUJ 2 promises one wake but can produce two. - Severity: Major
* **Affected Scope:** lines 140-144
* **Discrepancy Description:** Approving and commenting are two separate writes. If a tick lands between them, the agent gets two wakes.
* **Rationale & Recommendation:** Merge them into the still-queued wake on that thread, or state that two wakes are expected.

### C-M23. The agent list is inconsistent. - Severity: Major
* **Affected Scope:** lines 27-29, 336-338, 806-809
* **Discrepancy Description:**
  * Codex appears in M3 without being introduced.
  * The Overview lists T3, Gemini CLI and Muse, while item 30 lists Codex and Gemini.
* **Rationale & Recommendation:** Use one agent list and define each agent on it.

### C-M24. Snooze and decision outcomes are not covered. - Severity: Major
* **Affected Scope:** lines 50-51, 288-291
* **Discrepancy Description:** The doc doesn't say whether snooze, reject or dismiss wakes the agent. Snooze sets the decision to `resolved` and never reactivates it.
* **Rationale & Recommendation:** List the `decision_outcome` and `status` values that wake the agent.

## Nits

* **C-N1** (lines 223-224 vs 478-481): `isDelegatedServer` is defined two ways. One version requires `server_principals` and the other doesn't. Use one.
* **C-N2** (lines 218, 442): Name the "three secrets", and say where `ARCFEED_SERVER_EMAIL` is set.
* **C-N3** (lines 118-119 vs 104-105): "Upload loss" appears as both an open question and a non-goal.
* **C-N4** (line 290): The `resolved_at` sentence reads as if the field already exists.
* **C-N5** (lines 174-203): The diagram is missing `agent_usage`, `oauth_codes`, `server_dcr_clients`, `oauth_token_keys` and `thread_cycles`.
* **C-N6** (line 732): The runner's exit codes (0/1/2) differ from `arcfeed-mcp`'s (0/2/3/4). Say whether that is intentional.
* **C-N7** (lines 247, 640): State that the `agent_keys` doc id is the same SHA-256 hex as `agents.api_key_hash`.
* **C-N8** (lines 491, 530): TTL deletion can lag 24 hours, so reads must also check `expires_at`.
* **C-N9** (lines 472-474, 677, 778): Milestone and file headings both use `####`.
