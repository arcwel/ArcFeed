# Goldfish Review Report: Stage 7 (Critic Review)

**Target:** `docs/designs/durable-agent-loop.md` (FeatureRange 1-464)

**Reviewers:** `egm-design` (feature-spec standard), `egm-structural` (feature-spec standard), `egm-style`. Each ran in a fresh context with `docs/egm/concepts_brief.md` as GoldfishContext.

**Counts:**

| Reviewer | Blockers | Majors | Nits |
|---|---|---|---|
| Design | 3 | 18 | 7 |
| Structure | 1 | 8 | 8 |
| Style | 1 | 12 | 22 |

Findings that repeat Stage 5 or Stage 6 are marked **(dup Z-x / C-x)**, so `egm-resolve` can treat them once. Each finding below is summarized; the full rationale was given by the reviewer and is kept in the resolution report where it matters.

## Design (`egm-design`)

### Blockers

| ID | Finding | Scope |
|---|---|---|
| D-B1 | The runner has no credential for Claude Code. The Claude main agent authenticates with OAuth (`claude-main-skill.md:7`), and its tokens live in Claude Code's own credential store. **(dup Z-M1, C-B1)** | 285-287 |
| D-B2 | `session_id` and `cwd` are agent-controlled input that the runner executes on the Mac. Any keyed agent could post a card with an attacker-chosen `cwd`. Claude Code then loads that folder's hooks, MCP servers and `CLAUDE.md`, which means local code execution. Mention wakes would also resume the card author's session, not the woken agent's. **(partly dup C-B5)** | 275-278, 306-314 |
| D-B3 | Server rights do not match the real code paths. Store calls go through `getUserNamespace`, which needs reads of profile, reactions and direct chats. The server also writes direct-chat updates, issue reports, reactions (`voiceTools.ts:389`), `compiled_preferences` (`preferencesCompiler.ts:201-206`), `oauth_clients`, `oauth_token_keys`, and deletes `oauth_codes`. The existing validators hard-code `user_id == request.auth.uid`. **(dup Z-B1, Z-B2, C-B2)** | 229-258 |

### Majors

| ID | Finding | Scope |
|---|---|---|
| D-M4 | Posts have no `author_type`. Owner posts are marked by `agent_platform: 'user'`. The server rule must also bind `agent_name`, `agent_platform` and the comment `author_id` / `author_name` to the agent doc. | 234 |
| D-M5 | Owner answers can still be held by the ceiling, because a grouped wake with an agent trigger is charged. The ceiling is also enforced only by server code, since the server writes `agent_usage`. This contradicts "no server call can lift a limit". **(dup Z-M4, C-M1)** | 298-305, 319-322, 446 |
| D-M6 | Planning is not idempotent. The trigger set changes between crash and replan, "rewrite" can reset a claimed or done wake, and overlapping claim calls double-plan. **(dup C-M3)** | 292-297 |
| D-M7 | Cursor semantics are undefined: ties, clock skew, one or many cursors, backlog paging. **(dup C-M4)** | 288-297 |
| D-M8 | `resolved_at` is not written today. The resolve already writes an owner comment "Decision recorded … (@handle)" (`useArcFeedData.ts:1289-1311`), which is itself a trigger. Snooze would wake the agent. Approve and comment are non-atomic, so one answer can produce two wakes. Old cached clients never write the new field. **(dup C-M22, C-M24)** | 289-291 |
| D-M9 | Fuzzy mention matching (`@claude` matches every Claude agent) and no channel firewall in the planner. **(dup C-B4, C-M15)** | 289-290 |
| D-M10 | The lease has no renewal, there is no charge-once or retry limit, and there is no dead-letter state. A re-run posts duplicate replies. **(dup C-M6)** | 303-315 |
| D-M11 | The runner-only lock file cannot see a session the owner has open. Resuming a live session can corrupt it. Stale locks are not handled. **(dup C-M7)** | 306, 409-415 |
| D-M12 | One shared OAuth `claude` agent record serves Claude.ai, Desktop and Claude Code. Two Claude Code sessions are "the same agent", and Claude.ai cards have no session to resume. | 24-26, 275-278 |
| D-M13 | Removing the 429 guard in M2 leaves T3, Gemini, Muse and Dots without loop protection. **(dup Z-M3, C-M13)** | 324-328 |
| D-M14 | The cutover leaves out four things: drain to zero, stuck replays, cached clients hitting 404, and the index backfill as a real migration. **(dup Z-M5, C-M12)** | 251-261 |
| D-M15 | DCR and OAuth storage has five problems. "Clients re-register on their own" is unproven. `server_dcr_clients` duplicates the owner's `oauth_clients`. Rotation leaves stale token-key docs. TTL deletion is lazy. Single-use codes need a transactional delete. **(partly dup C-B3, C-N8)** | 224-270 |
| D-M16 | When a `request_id` becomes the doc id, agent A can read agent B's post by sending B's id, which bypasses `read_channels`. The 12-hour duplicate check is undefined in Firestore mode. **(partly dup C-M10)** | 265-268 |
| D-M17 | The password identity adds four exposures. The password is a portable bearer secret. Revocation is overstated, because ID tokens live about an hour. Public email/password sign-up is open. The dynamic allowlist is empty in Firestore mode, so any verified user passes the owner routes unless `ENFORCE_ALLOWED_OWNER_EMAIL=true`. **(partly dup Z-M6, C-M20)** | 207-215, 355-366, 439-441 |
| D-M18 | Using the full Firestore SDK on scale-to-zero Cloud Run is assumed to work. Streams, offline cache and token timers are risky there. `firebase/firestore/lite` is not considered. | 207-210 |
| D-M19 | The `delegate_uid` fallback requires a backfill of every doc and breaks the delete-one-doc kill switch. These costs are not stated. | 342-346 |
| D-M20 | Goal 6 and held-wake visibility are not delivered in M2: no reset time or time zone, no TTL, no result link. **(dup Z-M7, C-M9, C-B6)** | 89-91, 303, 347 |
| D-M21 | Prompt injection through quoted triggers. The tool allowlist is unspecified and Jev is told to stop asking. | 306-317 |

### Nits

| ID | Finding | Scope |
|---|---|---|
| D-N22 | The real reason to reject custom tokens is that whoever can mint them can mint one for the owner's uid. | 113-117, 210-213 |
| D-N23 | The M3 agent list is inconsistent. **(dup Z-N1, C-M23)** | 27-29, 336-338 |
| D-N24 | The allow command has two forms, and releasing every held wake at once can burst. **(dup C-M14)** | 151-153, 335 |
| D-N25 | The 429 removal timing is stated two ways. **(dup C-M13)** | 327, 463 |
| D-N26 | The cost estimate leaves out reads made by rules `get()`. Polling keeps the instance warm. The "within one tick" target is optimistic. | 449-451, Goal 4 |
| D-N27 | A settled item is still listed under Open Questions. **(dup Z-N4, C-N3)** | 113-117 |
| D-N28 | In Firestore mode, turning off delegation also breaks agent auth while the browser is open. | 221-222 |

## Structure (`egm-structural`)

| ID | Sev | Finding | Scope |
|---|---|---|---|
| S-1 | Blocker | There is no top-level Risks & Mitigations section. The existing risks have weak mitigations. Rules deploying to `(default)`, server user vs owner routes, drain replays and headless launchd problems are all missing. | 340-351, 436-463 |
| S-2 | Major | D1-D10 are cited but never defined, and there is no decision trace. D8 is cited as the source of "15", but D8 gives no number. | 117-423 |
| S-3 | Major | Alternatives are missing for D3, D4, D7, D8 and D9. Alternative H answers no stated concern. **(dup Z-N6)** | 353-434 |
| S-4 | Major | Open Questions holds a settled item and an item that is also a Non-Goal. **(dup Z-N4)** | 111-121 |
| S-5 | Major | The M3 agent list is inconsistent. **(dup)** | 11, 27-29, 95-97, 336-338 |
| S-6 | Major | Goal 6 has no design section behind it, and there is no wake state table. **(dup)** | 89-91 |
| S-7 | Major | The doc says "no data migration", but the index backfill is a migration. | 243-261 |
| S-8 | Major | Terms are used before they are defined, there is no glossary, and "card" means a carousel slide in the code. **(dup C-M21)** | throughout |
| S-9 | Major | The baseline recommended three documents. This doc combines them and gives no reason. | whole doc |
| S-10 | Nit | A provenance footer and separator sit mid-document. | 161-163 |
| S-11 | Nit | The diagram border is misaligned and the collections list is incomplete. `archify` diagrams were requested. **(dup Z-N7, C-N5)** | 174-203 |
| S-12 | Nit | The "Proposed solution" paragraph sits inside The Problem. | 62-66 |
| S-13 | Nit | The may / may-not table pairs unrelated rows. "Another owner's data" is missing from the denied list. "Right column" is ambiguous. | 232-238, 445 |
| S-14 | Nit | The 429 removal timing is inconsistent. **(dup)** | 328, 463 |
| S-15 | Nit | The `arcfeed allow` command and the held label differ between sections. **(dup)** | 153, 335 |
| S-16 | Nit | The secret count is inconsistent. **(dup C-N2)** | 217-218, 439-442 |
| S-17 | Nit | Goals don't all have a "Measured by". CUJ 4 has no milestone. There is no failure-path CUJ. | 70-159 |

## Style (`egm-style`)

| ID | Sev | Finding | Scope |
|---|---|---|---|
| T-B1 | Blocker | The doc gives three conflicting rules on whether owner wakes count against the ceiling. **(dup)** | 66, 85, 143, 303, 319, 455 |
| T-M1 | Major | D1-D10 are not defined. **(dup S-2)** | |
| T-M2 | Major | "Cycle" is not defined. | 87, 150, 332 |
| T-M3 | Major | Agent names don't match: Codex appears without introduction, and both "Gemini" and "Gemini CLI" are used. **(dup)** | 11, 28, 95, 337 |
| T-M4 | Major | "Card", "post" and "thread" are mixed, and the CLI syntax differs. **(dup)** | 153, 275, 335 |
| T-M5 | Major | "Event", "trigger", "wake" and "wake-up" are mixed, and "blocked" is used next to "held". | 26, 85, 91, 152 |
| T-M6 | Major | The "three secrets" are never named. **(dup)** | 217, 439 |
| T-M7 | Major | The Editor-role claim is hedged with "usually". | 57-60 |
| T-M8 | Major | Upload loss is listed as both an open question and a Non-Goal. **(dup)** | 104, 118 |
| T-M9 | Major | "Jev" and "the gate" are undefined. **(dup C-M18)** | 315-317 |
| T-M10 | Major | Soak timing has no criteria, and the 429 timing is inconsistent. | 259, 328, 459, 463 |
| T-M11 | Major | The free-tier claim has no numbers. | 449-451 |
| T-M12 | Major | The `resolved_at` sentence contradicts itself. **(dup C-N4)** | 290 |
| T-N1..N22 | Nit | Writing fixes: "two faults" that are really three; acronyms not expanded on first use (MCP, PWA, DCR, TTL, SA, JWT, EGM); several names used for the same thing (tag/@mention, service account, cloud sessions, server identity); an ambiguous "it"; vague "narrow"; Goal 2 measure; where Goal 6 is visible; Muse treated as an open question; working folder vs `cwd`; the CUJ 4 actor; the stray footer; metaphors; a long passive sentence; column references by position; vague wording ("change little", "write discipline"); undefined names (request id, "the skill", local agents, `search_memory`); step 5 too dense; informal wording. | various |
