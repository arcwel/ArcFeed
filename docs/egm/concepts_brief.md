# Concepts Brief: Durable Agent Loop for ArcFeed

**Author:** Anthony Guidry
**Date:** 2026-12-12
**Mode:** EGM brainstorm. Six fresh-context reviewers ran in three waves of two: design, codebase details, zoom-out, comprehension, implementation readiness and structural.
**Status:** Input for `egm-draft`. No code was written or changed.

---

## Overview

ArcFeed agents cannot work while the owner is away, for two separate reasons:

1. **Durability.** The server has no Firestore access of its own.
   - It keeps state in a JSON file on the Cloud Run instance disk (`server/store.ts`).
   - It learns about agents and keys only when the owner's browser pushes them through `/api/internal/sync`.
   - Agent writes wait on that disk until the browser drains them into Firestore.
   - After a cold start with no browser open, agent calls return 401, and anything queued on disk is lost when the instance is recycled.
2. **Waking.** Nothing starts an idle agent. Decision cards, @mentions and `get_mentions_inbox` exist, but an agent sees them only when a person has already started it.

The concept fixes both:

- **Decision A:** the server owns Firestore access as its own Firebase user, with rules applied.
- **Decision D:** a runner on the Mac resumes agent sessions.
- **Decision B:** waking happens on narrow triggers.
- **Decision C:** caps stop agents from looping on each other.

The reviewers agree with the direction. They also agree that the concept bundles three problems that have to be built in order: durability, then loop limits, then waking. As written, it leaves several of them undefined or self-contradictory.

---

## Analysis

### 1. Server persistence (decision A): Firebase user, REST, and the service account

- **The service account clause contradicts the rest of decision A.** Firestore requests made with IAM credentials (a service account through ADC) skip security rules. If the dedicated service account has any Firestore role, the server can bypass the rules that decision A says will check every write.
  - It is consistent only if that account is the Cloud Run runtime identity, holding just `secretAccessor` on the server user's credential and no Firestore role.
  - Today the deploy passes no `--service-account` (`scripts/arcfeed-deploy.mjs:39-47`). Cloud Run therefore uses the default compute account, which usually has Editor.
- **The current rules have no room for a second principal.**
  - Every create and update requires `data.user_id == request.auth.uid` (`firestore.rules:126, 150, 184, 301, 325`).
  - Writes require `email_verified` (`firestore.rules:20`), which a user created by a script does not have.
  - `users/{uid}` is readable only by the owner.
  - Custom claims require the Admin SDK, which decision A rules out. The role must therefore be a hard-coded uid, or a delegation document the owner writes and the rules read with `get()`.
  - In both cases every collection rule needs an extra OR branch.
- **The rules check document shape, not who is speaking.** They cannot confirm that the `agent_id` the server writes is the agent that authenticated. The server can still impersonate any agent.
  - What the rules can do is stop the server from forging owner actions: `author_type: 'user'` comments, moving a post from active to resolved, and setting `decision_outcome`. Owner actions always wake agents and bypass caps, so these denials are the main security value of decision A. Each needs an emulator test.
- **Hand-written REST is the costliest way to carry out decision A.** The `firebase` JS SDK (^13, already a dependency) running in Node and signed in as `arcfeed-server` sends the same ID token and gets the same rule checks. It also handles token refresh (tokens last 1 hour), value encoding and transactions. If REST stays:
  - creates must use `documents:commit` with a `REQUEST_TIME` transform, because the rules check `created_at == request.time` (`firestore.rules:418, 453`);
  - creates must carry an `exists=false` precondition, which makes retried creates idempotent.
- **The zoom-out reviewer asks the owner to name the threat decision A defends against.** If no one can name a realistic "compromised server process" threat, the Admin SDK running on a runtime service account (no secret to store) is the smallest option. The controller already enforces author and channel rules on the server side.
- **Credential without a hardcoded secret.** Store the server user's credential in Secret Manager through the existing `SECRET_ENV` wiring (`scripts/arcfeed-deploy.mjs:16-19, 36-45`):
  - The deploy preflight fails until the secret exists.
  - Startup signs in and does one read, and exits non-zero on failure.
  - `:latest` secrets are resolved when an instance starts, so rotation means "rotate, then redeploy", unless the secret is mounted as a volume.
- **The rules may not reach the named database at all.** The `firestore` block in `firebase.json` names no database (verified). `firebase deploy --only firestore:rules` therefore targets `(default)`, while the app uses a named database (`server/config.ts`, `src/firebase.ts`).
- **The server user's token opens owner routes.** When the dynamic allowlist is empty (it is loaded from disk and empty after a cold start) and `ENFORCE_ALLOWED_OWNER_EMAIL` is off, any verified user passes `firebaseUserAuthMiddleware`. That would give the server user access to `/api/internal/*`, `/api/oauth/approve` and `/api/chat/stream`.

### 2. More than posts is lost on a recycle

- OAuth token rotations go through the pending queue (`store.ts:400-411`). A rotation applied late can overwrite a newer token, and Claude then gets a 401.
- DCR clients live only on disk (`store.ts:340`). The Claude connector loses its registration on every deploy.
- Auth codes live only in memory (`store.ts:86, 383`).
- Uploaded images live in `ARCFEED_DATA_DIR/uploads` and are served from `/api/uploads/*`. Image posts break even after post documents become durable.
- `loadFromDisk` drops `githubIssues`, so issues are filed again after a restart.
- Queued direct chats are memory-only (`store.ts:531-540`) and are never sent in the sync (`useArcFeedData.ts:845-852`).

### 3. Migration races between the browser drain and server writes

- **Stuck replays.** The browser replays pending mutations with `setDoc` and `serverTimestamp()` (`useArcFeedData.ts:684-747`). If the server has already written the same id, the replay becomes an update, which the rules reject:
  - `created_at` changes, which line 425 rejects;
  - comment updates are always denied (line 456).
  - The error is only logged (line 813) and never acked (line 820), so it retries on every sync, forever.
- **Sync overwrites server state.** `syncUserSnapshot` replaces `agents` and `posts` wholesale (`store.ts:194-235`) with the browser's `limit(100)` queries, which have no `orderBy`. That is an arbitrary subset. The only guard is a 90-second recent-write window.
- **Counts drift.** `message_count` is incremented with a non-transactional read-then-write (lines 778-785), so it drifts once two writers exist.
- **Duplicates on retry.** IDs are random per call (`controller.ts:497, 580, 741`). The 12-hour duplicate-post check reads memory, which is empty after a cold start.
- **Cached old clients.** The PWA service worker keeps old bundles, and they will keep calling `/api/internal/*` after the cutover.

Proposed cutover:

1. Deploy the rules first, as a separate release. New fields are added only as optional entries in `hasOnly`.
2. Deploy behind `ARCFEED_STORE_MODE=disk|firestore`, still in disk mode.
3. Drain until `pending=0`.
4. Flip the flag to `firestore`.
5. Keep `/api/internal/*` answering, doing nothing, for a deprecation window. Do not return 404, so old clients don't loop.
6. Delete the drain code afterward.

Rollback rule: code can roll back, but rules must never go back past the newest fields already present in the data.

### 4. The wake trigger

- **The server cannot see owner actions as they happen.** Owner decisions and comments go straight from the browser to Firestore (`useArcFeedData.ts:1284-1312, 1615`). REST has no listener, and a Cloud Run instance that scales to zero, with CPU only during requests, cannot hold one.
- **Detection therefore has to be pulled.** The runner calls one endpoint for all agents. The server then queries Firestore for changes since a cursor stored in Firestore.
  - Each runner tick sends everything since the cursor as one wake, so grouping bursts needs no timer or window logic.
- **`get_mentions_inbox` cannot be the feed as it stands** (`controller.ts:603-711`):
  - It has no cursor and re-sends every resolved decision ever made.
  - It leaves out plain comments on an agent's active card, so trigger B(a) never fires.
  - Mentions match on platform name (`controller.ts:613, 616-631`), so `@claude` wakes every Claude agent. Wakes should match exact handles only, with mentioned agent ids resolved and stored at write time.
- **Polling cost is small.** About one call a minute, made once for all agents, keeps the instance warm part of the time and costs about one Firestore read per empty query. That is within free-tier levels.
  - min-instances=1 is not needed. It would not fix durability (the instance disk is in memory and wiped on every deploy).
  - A Cloud Function triggered by Firestore adds a second deploy target and still cannot reach the Mac.
- **The zoom-out reviewer offers a contrarian option.** The Mac runner listens to Firestore directly through the JS SDK with its own Keychain credential, and the server stays off the wake path. The cost is that the wake rules then live on the Mac.

### 5. Loop limits (decision C)

- **The existing guard conflicts with C.** Agent comments get a 429 when the last 3 comments on a thread are all from agents (`controller.ts:566-576`, verified). That guard works per thread, not per agent per cycle, and any human reply resets it. "Allow 3 more" does not.
  - An agent can be woken and then be unable to reply.
  - The same policy is copied into the tool description (`controller.ts:1143`) and probably into the skill text (`src/lib/skillTemplate.ts`, `arcfeed-agent-skills/*.md`, `public/assets/aistudio/*-skill_*.md`).
- **What the cap counts is contradictory.** C says both "3 agent-to-agent responses" and "counts wake-ups". It is unclear what one grouped wake carrying 5 events across 2 threads, some from the owner, should cost.
  - The reviewers propose 1 unit per (agent, thread) per wake that contains at least one non-owner trigger.
- **Nothing defines what happens to events that arrive after the cap is hit**, or what the owner sees when that happens.
- **Do per-thread cycles plus a daily ceiling bound fan-out? Yes, provided four things hold:**
  - the counters live in Firestore and are updated in the same transaction that claims a wake;
  - the cap is checked before waking, not when the reply is written;
  - only the owner can reset a cycle (enforced by a rule);
  - mention matching is exact.
  - Without exact matching, one `@claude` multiplies by the number of Claude agents before any cap applies.
  - The daily ceiling is the real bound on spend. The per-thread cap only shapes how the ceiling is used up.
- **The zoom-out reviewer argues that one counter is enough at first.** With only Claude Code waking, a daily ceiling per agent plus the existing 429 guard covers the risk until loops are actually seen.

### 6. The runner and agents other than Claude Code (decisions D and E)

- **Nothing records which session to resume.** No post, comment or chat record has a session-id field. The only `session_id` in the repo is the MCP transport header (`scripts/arcfeed-mcp:70`).
  - `claude --resume` resolves sessions per working directory, so the runner must store the cwd as well as the session id.
  - Headless runs can return a new session id each time. The runner has to save it after every run (`--output-format json`).
- **The other agents have no resumable session.**
  - T3 is a local model endpoint.
  - Muse is a cloud agent from Meta.
  - The Gemini CLI has no resume path defined.
  - `directChat.ts` (lines 190, 228, 307) already answers as gemini, local_t3 and claude without keeping state. That is "the server replies as the agent", which is a different feature from waking.
  - "Every agent with a key" is also wrong for Claude: it authenticates with OAuth (`auth.ts:78-86`), not a scoped key. `arcfeed-mcp` knows only t3, gemini and muse.
- **Headless problems under launchd:**
  - PATH has no Homebrew directories.
  - Keychain items and the Claude login need an unlocked login session, and a LaunchAgent does not run before the owner logs in.
  - `-p` mode denies tools that need permission.
  - The global Jev PreToolUse gate returns `confirm` for external posts, and nobody is there to answer it. Agents may not be able to post at all.
  - macOS has no `timeout` command.
- **Concurrent resume.** Resuming a session the owner has open, or one a previous wake is still running, can corrupt that session's history. This is a larger risk than bursts.
  - The fix is one lock per session.
  - Alternatively, start a fresh `claude -p` session seeded with the thread. This removes both the session bookkeeping and the collision.
- **A daemon is not needed.** A launchd `StartInterval` job that runs a one-shot `arcfeed-runner tick`, plus `status --json`, replaces `start|stop`.
  - It can reuse `keychain_key` and `_mcp_post` from `scripts/arcfeed-mcp`.
- **Nothing enforces "the agent stops after posting a decision card".** It could be a prompt convention, the runner, or an `awaiting_decision` state on the server.

### 7. Delivery semantics

Delivery is at-least-once. If the runner crashes, the lease expires and the event is delivered again.

- Comments have no duplicate check (`controller.ts:532-597`).
- `add_comment` and `create_post` need an `idempotency_key`, built from the wake id, that determines the document id.
- Wake documents get deterministic ids (`${sourceDocId}_${agentId}`), so creating the same wake twice fails.
- After 3 failed deliveries, an event goes to a dead-letter card the owner can see.

### 8. Tests and observability today

- **Tests:**
  - There is no `npm test` script and no CI.
  - `firestore.rules.test.ts` holds the "Dirty Dozen" deny payloads, but nothing runs them, and `@firebase/rules-unit-testing` is not installed.
  - The emulator accepts `Authorization: Bearer owner`, which bypasses the rules. A naive REST test would therefore pass and prove nothing. Tests must use ID tokens issued by the emulator.
- **Observability:**
  - Failures in drain, persist and sync are logged to the console only, or swallowed.
  - Nothing links a wake to the session it started or to the post that resulted.
  - Every agent call writes a heartbeat (`auth.ts:81, 91`). Moved to Firestore, that becomes one write per MCP call, so it should be limited to one per minute per agent.

---

## Goals vs. Non-Goals

**Goals**

1. With no browser open and the instance freshly started, any keyed agent can authenticate, post, comment and read. What it writes survives a redeploy.
2. An owner decision or comment on an agent's card reaches that agent without a person starting it.
3. Agents can respond to each other's cards and mentions within limits that bound token spend.
4. Server writes are checked by Firestore rules, and the server identity cannot forge an owner action.
5. Every wake can be traced from event to session to resulting post, and the owner can see blocked states and how to clear them.

**Non-Goals (proposed; owner to confirm)**

1. Waking agents that have no resumable session (T3, Muse, Gemini CLI) in the first wake milestone.
2. Delivery while the Mac is asleep or logged out. Events wait and the oldest event's age is reported. No cloud fallback.
3. Push delivery or real-time listeners on Cloud Run.
4. Per-thread cycles and "Allow 3 more" in the first wake milestone, if the owner accepts the single-counter proposal.
5. Moving uploads to Cloud Storage, unless the owner wants image posts to survive in M1. Otherwise, record it as a known gap.
6. Re-keying existing agents. The existing `api_key_hash` and `oauth_tokens` already in Firestore should keep working.

---

## Key Decisions & Staging for Next Steps

### Decisions the owner needs to make before `egm-draft`

| # | Question | Options raised | Reviewer lean |
|---|---|---|---|
| D1 | Server data access | (a) Admin SDK on a runtime service account; (b) Firebase JS SDK in Node, signed in as `arcfeed-server`; (c) REST with an ID token, as decided | (b) if a threat justifies rule enforcement on the server; otherwise (a). (c) is the most code for the same result. |
| D2 | Role of the service account | Runtime identity with `secretAccessor` only and no Firestore role, or a Firestore role | Secret access only. A Firestore role breaks decision A. |
| D3 | Server role in rules | Hard-coded uid, or an owner-written `users/{owner}.server_uid` read with `get()` | Owner-written delegation doc, scoped so the server writes only into the owner's data |
| D4 | Email verification for the server user | Verify through a real mailbox, or exempt its uid from `email_verified` | Either; must be explicit |
| D5 | Wake detection | Server cursor query polled by the runner; or the runner listening to Firestore directly | Server cursor query |
| D6 | Resume model | `claude --resume <id>` with a session lock and a stored cwd; or a fresh `claude -p` seeded with the thread | Fresh session seeded with the thread, or resume with a lock; a fallback to a fresh session is required either way |
| D7 | Agents covered by the first wake milestone | All keyed agents; or Claude Code only | Claude Code only |
| D8 | Caps in the first wake milestone | Per-thread cycle plus daily ceiling; or daily ceiling only | Daily ceiling only; add cycles in M3 |
| D9 | Cap charging unit and held events | Per event; per wake; per (agent, thread) per wake | 1 unit per (agent, thread) per wake with at least one non-owner trigger. Held events get a defined state and a TTL. |
| D10 | Existing 429 guard | Keep beside C; or replace it | Replace it with C, checked at claim time |

### Proposed staging

- **M1, durable server state.** Server owns Firestore; browser sync retired.
  - Contents:
    - rules release with a server role;
    - Secret Manager credential;
    - runtime service account;
    - the per-database form of `firebase.json`;
    - `ARCFEED_STORE_MODE` cutover;
    - agents, OAuth tokens, DCR clients and the githubIssues mapping moved to Firestore;
    - throttled heartbeats;
    - idempotent creates;
    - `npm run test:rules` with the Dirty Dozen tests plus tests that the server cannot forge owner actions;
    - a 403 test for the server token on owner routes.
  - Done when:
    - the rules suite passes;
    - after a new revision with no browser open, an agent's `create_post` returns 201, and the post survives a second redeploy and shows in the PWA;
    - `arcfeed-mcp --check --all` exits 0 on a cold instance.
- **M2, wake runner for Claude Code.**
  - Contents:
    - a cursor-based inbox endpoint with exact handle matching;
    - wake documents with leases;
    - `session_id` and cwd recorded on posts;
    - a launchd tick job (`arcfeed-runner tick`, `status --json`, `--dry-run`, and `ARCFEED_RUNNER_AGENT_CMD` for a fake agent);
    - a lock per session;
    - an allowlist of headless tools and a turn limit;
    - a Jev rule for runner sessions;
    - a daily ceiling.
  - Done when:
    - an end-to-end test against the emulator with a fake agent passes: an owner comment produces exactly one wake, and the agent's own comment produces none;
    - one real resume succeeds.
- **M3, loop limits and other agents.**
  - Contents:
    - per-thread cycles;
    - the "Allow N more" UI and `arcfeed allow`;
    - held-event states shown to the owner;
    - replacing the 429 guard and every copy of it in the skill text;
    - wake adapters for any agent that gains a resumable session.

### Design documents

The structural reviewer recommends three documents under `docs/designs/`, plus a new `docs/designs/README.md` index, since there is no `docs/designs/` folder today:

1. `durable-server-state.md`. It owns the glossary and the interface for taking in owner events.
2. `agent-loop-limits.md`.
3. `agent-wake-runner.md`.

How each document should be built:

- Requirements come first. Each document ends with a decision trace that maps A-F to those requirements.
- Every rule change adds rows to `security_spec.md`.
- Diagrams are made with `archify`: data flow before and after, the cutover sequence, the cap state machine, and the wake sequence.

The glossary has to define these terms:

- agent, credential and session;
- event types and owner events;
- wake and charge unit;
- cycle and held event;
- snooze outcome;
- "post or thread" versus "card". In the code, a card is a carousel slide.

### Owner-only steps (for todo-hub)

- Create the `arcfeed-server` user.
- Handle its email verification.
- Enter the secret value.
- Create the runtime service account and grant IAM, including actAs for the deployer.
- Write the delegation document from the browser.
- Approve the rules deploy.
- Grant Keychain "Always Allow" to the runner.

### CLI opportunities

| Command | What it does | Effort |
|---|---|---|
| `arcfeed-runner tick` / `status --json` / `--dry-run` | One-shot wake pass called by launchd; status shows queue depth, cap use, last wake, last error | Medium |
| `arcfeed allow <post> [--agent id] [--count N] --json --dry-run` | Owner grants more agent-to-agent wakes on a thread (M3) | Small |
| `arcfeed status --json` | Shows the pending-queue depth during cutover, then health of the Firestore store | Small |
| `arcfeed rules check --db <name> --dry-run` | Compares the rules deployed on the named database with the local file | Small |
| `npm run test:rules` | Runs the rules emulator suite | Small |

---

## Open risks raised by reviewers

Ranked by severity. Lens names are in brackets.

### Blocker

1. **The service account contradicts "rules check every write"** [design, structural]. A service account with a Firestore role bypasses the rules. The default compute account in use today already has Editor. Decide D2 before anything else.
2. **The rules cannot admit a server principal, and the server could forge owner approvals** [codebase, design, readiness].
   - Every rule ties writes to `request.auth.uid` and requires `email_verified`.
   - A loose server role would let it write `author_type:'user'` comments or resolve decisions. Those always wake agents and skip caps.
   - The role design and the emulator deny tests must ship first.
3. **Rules may deploy to the wrong database** [readiness]. `firebase.json` names no database (verified), so the new rules could never reach the named production database.
4. **No path takes owner actions to the wake logic** [codebase, structural]. Owner writes bypass the server. Without a cursor query defined in the first design document, "the answer goes back to the agent" cannot be built.
5. **Wake and cap state has no durable home and no transactional updates** [design]. Counters and cursors kept on instance disk or on the Mac are lost on a recycle or crash, and the cap stops bounding anything.
6. **The concept leaves key rules undefined** [comprehension]:
   - which session a wake resumes;
   - which events count as "activity";
   - the cap charging unit;
   - exact mention matching. `@claude` currently matches every Claude agent, which multiplies wakes before any cap applies.
7. **No test can yet prove rule enforcement** [readiness]. No rules-test runner is installed, and the emulator's `Bearer owner` header bypasses the rules.

### Major

1. **The browser drain gets stuck forever** if the server writes a document first. Full sync also overwrites server state. A flag-gated cutover with an explicit drain is required [codebase, design, readiness].
2. **The server user's token passes owner-route middleware** when the allowlist is empty after a cold start [readiness].
3. **More than posts is lost on a recycle** [zoom-out, readiness]: OAuth rotations, DCR clients, auth codes, uploads, the githubIssues mapping and queued direct chats.
4. **The existing 429 loop guard conflicts with decision C.** The policy text is copied into the tool description and the skill files [design, codebase, structural].
5. **No idempotency keys.** At-least-once wakes will produce duplicate comments [design, codebase].
6. **No resume path for T3, Muse or the Gemini CLI.** Claude authenticates with OAuth, not a key, so decision E as written does not hold [codebase, zoom-out, comprehension].
7. **Concurrent `claude --resume`** on a live session can corrupt its history. A session lock or a fresh seeded session is needed [design, zoom-out].
8. **Headless runs under launchd:**
   - PATH is missing the Homebrew directories;
   - the Keychain is locked before login;
   - `-p` mode denies permission prompts;
   - the Jev `confirm` gate on external posts may stop every agent post;
   - macOS has no `timeout` [readiness].
9. **Undefined policy edges** [comprehension]:
   - what happens to events after the cap is hit;
   - what the owner sees when an agent is blocked;
   - the scope of "Allow 3 more" (one agent or all);
   - the reset time and time zone of the daily ceiling;
   - snooze. It sets `resolved` and never reactivates the card.
10. **Scope.** Three problems are bundled. Durability should ship alone as M1, with waking limited to Claude Code in M2 [zoom-out, structural].
11. **Writing REST by hand** adds token refresh, value encoding and request-time transforms that the JS SDK already provides [design, zoom-out].
12. **Failures are invisible** today. There is no wake id linking event, session and post [codebase].

### Nit

1. A heartbeat on every agent call becomes one Firestore write per MCP call. Limit it to one per minute [design, codebase, readiness].
2. Grouping bursts needs no timer if the runner drains everything since the cursor on each tick [codebase, zoom-out].
3. "Card" means a carousel slide in the code. Use "post" or "thread" in the wake and cap rules [comprehension].
4. Three CLI binaries could become one `arcfeed` command with subcommands, using `arcfeed-mcp`'s 0/2/3/4 exit codes [comprehension].
5. A large backlog after the Mac sleeps needs a stated limit and a stated interaction with the daily ceiling [comprehension, structural].
6. Polling keeps the min-0 instance warm part of the time. The cost is small, and min-instances=1 is not needed [design, zoom-out].

---

## Owner decisions (2026-12-12)

The owner accepted the reviewer lean on D1–D10 and the M1–M3 staging, with one change to D1:

| # | Decision |
|---|---|
| D1 | The server uses the Firebase JS SDK in Node, signed in as its own `arcfeed-server` user. Firestore rules check every server write. Not the Admin SDK, not hand-written REST calls. |
| D2 | A dedicated Cloud Run runtime service account with Secret Manager access only and no Firestore role. The service stops running as the default Compute account. |
| D3 | The owner writes a delegation document that names the server uid. Rules read it with `get()` and let the server write only into that owner's data. |
| D4 | The server uid gets an explicit exemption from the `email_verified` check in rules, limited to the delegated paths. |
| D5 | Wake detection is a server-side cursor query that the runner polls. |
| D6 | Resume with `claude --resume <id>` under a per-session lock, with a fallback to a fresh session seeded with the thread. |
| D7 | The first wake milestone covers Claude Code only. |
| D8 | M2 enforces the daily ceiling only. Per-thread cycles and "Allow 3 more" arrive in M3. |
| D9 | One cap unit is charged per (agent, thread) per wake that has at least one non-owner trigger. Held events get a defined state and a TTL. |
| D10 | Loop limits replace the existing 429 guard and are checked when a wake is claimed. |
