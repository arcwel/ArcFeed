# Goldfish Review Report: Stage 5 (Initial Zoom Out)

**Target:** `docs/designs/durable-agent-loop.md` (lines 1-839)
**Reviewer:** `egm-zoom-out` (fresh context; GoldfishContext: `docs/egm/concepts_brief.md`)

**Verdict:** The direction is right and matches owner decisions D1-D10. M1 has the right shape but does not design how the server reads data, and its list of server rights is incomplete. M2 and M3 each carry scope that can be cut or deferred.

**Counts:** 2 Blockers, 7 Majors, 7 Nits.

## Prioritized Findings (Blockers -> Major -> Nits)

### B1. M1 never designs how the server reads data. That is most of the M1 work. - Severity: Blocker
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Technical Plan > M1 "Cutover" (lines 251-261); Detailed Plan #8, #9, #10 (lines 566-602)
* **Discrepancy Description:**
  * The design says the store "keeps its current method names", so `controller.ts`, `oauth.ts` and `directChat.ts` "change little".
  * The main read call is `store.getUserNamespace(userId)`. It returns the owner's whole in-memory namespace: posts, comments, reactions, direct chats, messages and profile.
  * It has 13 call sites:
    * controller.ts lines 77, 214, 251, 287, 546, 604, 731 and 832
    * directChat.ts lines 58 and 143
    * preferencesCompiler.ts line 38
    * voiceTools.ts line 208
  * The callers filter those maps in memory. Examples: the inbox, the 12-hour duplicate check, the 429 guard, comments per post, and the preference compiler (which also calls `syncUserSnapshot`).
  * `FirestoreStore` (#9) covers only key lookups and writes. It does not mention `getUserNamespace` or `syncUserSnapshot`, and `preferencesCompiler.ts` is not in the file list.
  * In Firestore mode the server must either load the owner's whole dataset on every request or rewrite each call site as a bounded query. The design picks neither, so M1's size is undefined and its main risk is hidden.
* **Rationale & Recommendation:**
  * Add a short "read model" section to M1. Replace `getUserNamespace` with a few named reads, one per real access pattern (get post, list comments for a post, list recent posts in some channels, list queued chats for an agent).
  * Map each of the 13 call sites to one of those reads, and add `preferencesCompiler.ts` to the file list.
  * Add the matching server read rights to the rules table.
  * The list-query rules risk (lines 342-346) applies to every one of these reads, not just the wake planner. Test them all first.

### B2. The server-rights table is not built from what the server actually writes. - Severity: Blocker
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** "What the server may and may not do" (lines 229-241); Detailed Plan #1 (lines 474-506); #10 (lines 597-602)
* **Discrepancy Description:** The table covers posts, comments, agent heartbeats, OAuth tokens and wake state. Today the store also:
  * writes `direct_chats/{id}/messages` and updates the parent chat's `last_message_at` (`addAgentDirectChatMessage`);
  * creates `issue_reports` (`addAgentIssueReport`), and updates `github_issue_number` and `github_issue_url` on them (`setGithubIssue`);
  * writes an `agents` record and an `oauth_clients` record during OAuth consent (`linkDcrClientToAgent`, oauth.ts:340). The table forbids server writes to agents and does not mention `oauth_clients`;
  * reads `reactions`, `direct_chats` and the profile, which the table also leaves out.
  * The design also contradicts itself. #1 says only the owner creates `oauth_token_keys` and the server may only `get` them, but #10 says `oauth.ts` writes them on token issue and refresh. As written, token issuance fails in Firestore mode.
  * The test plan proves "every right in the table". The suite would pass while direct-chat replies, issue reports, Claude connector consent and token refresh all fail.
* **Rationale & Recommendation:**
  * Build the rights table from the store's write methods. There are about 12, in store.ts lines 340-600. For each one, either give the server a narrow right or move the write to the browser on purpose.
  * Consent is the obvious write to move, because the owner's browser is present at that moment.
  * Decide who owns OAuth token lookup docs. The server issues tokens, so one collection that only the server writes is simpler than a browser-written index plus a browser backfill.

### M1. The M2 runner has no credential for the only agent M2 supports. - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Technical Plan > M2 step 2 (lines 285-287); #22 (lines 734-735)
* **Discrepancy Description:**
  * The runner claims wakes "with that agent's key" from the Keychain, "through the existing `arcfeed-mcp` bridge".
  * But `arcfeed-mcp` only knows `t3`, `gemini` and `muse` (`KNOWN_AGENTS`, scripts/arcfeed-mcp line 28).
  * Claude authenticates with OAuth, not a scoped key (auth.ts lines 65-86).
  * M2 is Claude Code only (D7). The brief raised this (section 6, Major 6), and the design does not resolve it.
* **Rationale & Recommendation:** Name the runner's identity. Either give each Claude Code agent a scoped API key (agent records already support `api_key_hash`) and add `claude` to the bridge, or give the runner one credential and have the claim endpoint cover all of the owner's Claude Code agents. Remove the claim that the bridge works unchanged.

### M2. Mention wakes on cards with no session make M2 bigger and vaguer for little benefit. - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Goal 4 (lines 81-84); M2 "Posts remember where they came from" (lines 275-278); step 3 (lines 288-291); #22
* **Discrepancy Description:**
  * M2 wakes an agent for three things:
    * owner activity on its own cards;
    * comments on its own cards;
    * @mentions on any card.
  * CUJ 2 needs only the first.
  * A mention on a card with no `session_id` or `cwd` starts a "fresh session". The design never says which folder that session runs in or what it can usefully do.
  * Mentions from other agents are the only route to agent-to-agent loops. Those loops are why M2 needs the ceiling, the charge logic and the 429 replacement.
* **Rationale & Recommendation:** In M2, wake an agent only for activity on cards it posted that carry `session_id` and `cwd`. Move @mention wakes and the fresh-session path to M3, next to per-thread cycles. CUJ 2 still works, loop risk in M2 drops to nearly zero, and the ceiling becomes a backstop.

### M3. Removing the 429 guard in M2 leaves a gap in loop protection. - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** "Replacing the 429 guard" (lines 324-328); #11 (lines 613-614); NFR (line 463); Alternative G
* **Discrepancy Description:**
  * The guard works per thread. M2 replaces it only with a per-agent daily ceiling, and that ceiling applies only to runner wakes.
  * Agents outside the runner lose all per-thread protection: T3, Gemini, Muse, and sessions run by hand that poll the inbox.
  * The real replacement, per-thread cycles, does not arrive until M3.
  * The policy text is also copied in `src/lib/skillTemplate.ts` and two `public/assets/aistudio/DEV-HANDOFF_*.md` files. None of these are in the file list.
* **Rationale & Recommendation:** Remove the guard in M3, together with cycles. List every copy of the policy text in the files to change.

### M4. Goal 5, CUJ 2 and the cost section contradict each other about the ceiling. - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Goal 5 (lines 85-88); CUJ 2 (line 144); step 5 (lines 302-305); "What counts toward the limit" (lines 319-322); NFR (lines 454-455)
* **Discrepancy Description:**
  * Goal 5 says no agent is woken more than its daily ceiling. But owner answers are never charged, so owner-triggered wakes have no limit. Goal 5 and the NFR claim ("caps the worst case at 15 runs per agent per day") are both false.
  * Under D9, a grouped wake with both owner and agent triggers is charged. Once the ceiling is reached, that wake is held, which blocks the owner's answer and breaks CUJ 2.
  * Step 5 does not say whether uncharged wakes skip the ceiling check.
* **Rationale & Recommendation:** Reword Goal 5 and the NFR as "the ceiling bounds charged (agent-triggered) wakes". State that uncharged wakes always bypass the ceiling. Plan owner triggers and agent triggers as separate wakes, so the owner's part is never held.

### M5. The dual-store cutover is heavier than needed, and it still breaks old cached PWA clients. - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** "Cutover" (lines 251-261); NFR Rollout (lines 457-459); #6, #8, #12, #14
* **Discrepancy Description:**
  * The plan keeps two store implementations behind `ARCFEED_STORE_MODE`, adds `store_mode` to `/api/config`, and makes the browser decide whether to drain. The only purpose of all this is rollback.
  * Cloud Run revision rollback already does the same job: the old revision serves the old server and bundle, with file mode and the drain intact.
  * In Firestore mode, #12 stops registering `/api/internal/*`. The brief warned that old bundles cached by the service worker keep calling those routes and would loop on a 404. The brief's step 5 said to keep the routes answering and doing nothing.
* **Rationale & Recommendation:**
  * Drain until the queue is empty, then deploy a Firestore-only revision, with revision rollback as the escape hatch.
  * Keep `/api/internal/*` answering with a no-op 200 for a deprecation window.
  * This removes the mode flag, the `/api/config` field, the browser's conditional drain and the "file store gets no fixes" period.
  * Keep the `ServerStore` interface only if B1's read model needs it.

### M6. The dynamic owner allowlist silently disappears in Firestore mode. - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Not addressed anywhere (relevant: #12 sync removal; Non-Goals)
* **Discrepancy Description:**
  * `getDynamicAllowedEmails` and `getDynamicAuthorizedDomains` (store.ts lines 616-644) read `profile.access_control` from every synced user. `firebaseUserAuthMiddleware` depends on them (auth.ts line 194).
  * Once sync is gone, both lists are always empty, because the rules do not let the server user read other users' `users/{uid}` profiles.
  * "Settings > Access Control" stops working without any warning.
* **Rationale & Recommendation:** README says one deployment serves one owner, through `ALLOWED_OWNER_EMAIL`. In M1, pick one: make `ALLOWED_OWNER_EMAIL` the only gate and remove the dynamic list, or read the delegating owner's profile through the delegation.

### M7. Goal 6 (traceable wakes) has no milestone that delivers it and no measure. - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Goal 6 (lines 89-91); `WakeRecord` (lines 630-633); #22 `status --json`; #29 (M3)
* **Discrepancy Description:**
  * `WakeRecord` has no field that links a wake to what it posted.
  * M2 has no view for the owner. The only ways to see wakes are `status --json` on the Mac and, in M3, a held line on the card.
  * So the goal's "can see … what it posted" cannot be met.
* **Rationale & Recommendation:** Have the runner put the wake id in the prompt, and have the skill use it as the `request_id` prefix on replies. Outputs can then be found by id, with no new field or UI. Scope Goal 6 to "wake docs plus `status --json`" in M2, and move the card-level display to M3.

### N1. M3 bundles a speculative feature with loop limits. - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Overview M3 (lines 27-29); M3 (lines 336-338); #29; #30 (lines 803-809)
* **Discrepancy Description:**
  * "Wake support for T3, Gemini CLI, Muse and cloud sessions" depends on resumable sessions. Non-Goal 1 (line 95) says those do not exist.
  * #30 adds a Codex adapter, but Codex appears nowhere else in the doc or the brief.
  * The PostCard example names Muse, an agent that cannot be woken.
* **Rationale & Recommendation:** Cut M3 down to cycles, holds and guard removal. Defer the other agents to their own design, and use a Claude Code agent in the example.

### N2. Leases and `runner_host` assume more than one runner. - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Step 5 (lines 302-305); `WakeRecord` (line 633)
* **Discrepancy Description:** M2 has exactly one runner, and launchd does not start a second copy of a job that is still running. The lease is still needed so a crashed run can be claimed again. `runner_host` only matters when several runners compete.
* **Rationale & Recommendation:** Keep the lease. Drop `runner_host`, or mark it diagnostic only.

### N3. Two server-trust mechanisms plus a UI switch is more than one owner needs. - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Delegation (lines 221-227); #1 helpers; #14 `setServerDelegation`; #15 AgentsView switch
* **Discrepancy Description:**
  * The design uses two trust mechanisms: `server_principals`, written by hand in the console, and `delegations`, written by the owner.
  * The AgentsView switch adds UI, and turning it off would quietly stop overnight posting.
* **Rationale & Recommendation:** Keep D3's delegation doc, written once as a runbook step, and drop the switch. If DCR clients and auth codes can be stored under the delegating owner, drop `server_principals` too.

### N4. Open Questions disagree with the rest of the doc. - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Open Questions (lines 111-121)
* **Discrepancy Description:**
  * "Server user credential at rest" is listed under Open Questions but marked settled.
  * "Upload loss" is listed as undecided, but Non-Goal 4 (lines 104-105) and Risks (lines 350-351) already put it out of scope.
* **Rationale & Recommendation:** Remove both, or change the non-goal to "pending owner confirmation".

### N5. The Technical Plan drops into implementation detail. - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Steps 4-5 (lines 292-305)
* **Discrepancy Description:** The architecture section explains why there is no query inside a transaction, how ids are hashed, and the 15-minute lease. These are implementation details.
* **Rationale & Recommendation:** Move them to #19. Keep "planning is idempotent; claim is a transaction against the per-day counter".

### N6. Alternative H is a straw man. - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Alternative H (lines 425-434)
* **Discrepancy Description:** Neither the brief nor the owner raised browser encryption.
* **Rationale & Recommendation:** Cut it.

### N7. Minor inconsistencies. - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** Diagram (lines 179-181); #22 (line 745)
* **Discrepancy Description:**
  * The diagram leaves out `agent_usage`, `oauth_codes`, `oauth_token_keys`, `server_dcr_clients` and `thread_cycles`, and it shows `delegations` and `server_principals` as peers of the data collections.
  * `arcfeed-runner allow` only opens a URL.
* **Rationale & Recommendation:** Fix the diagram. For `allow`, drop it or make it print the URL with `--json`.

## Files the reviewer checked
`server/store.ts`, `server/controller.ts`, `server/auth.ts`, `server/oauth.ts`, `server/preferencesCompiler.ts`, `scripts/arcfeed-mcp`, `firestore.rules`, `README.md`, `src/lib/skillTemplate.ts`, `public/assets/aistudio/DEV-HANDOFF_*.md`
