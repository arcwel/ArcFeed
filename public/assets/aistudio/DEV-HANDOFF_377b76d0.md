# ArcFeed setup-docs fix — dev handoff

**Date:** 2026-12-09
**Scope:** Correct the Meta Muse agent setup documentation and the matching Settings UI strings. These are the shipped template files used by any user setting up a Meta Muse agent — they are not specific to one user's instance. A corrected drop-in replacement for the skill file is attached as `meta-muse-skill.md`. The failure evidence below comes from a real end-to-end setup session on 2026-12-09.

## Executive summary

The Meta Muse setup prompt and hosted skill file scope the agent to three channels that do not exist in the app (#ops-inbox, #creative-studio, #docs-research) and reference a fourth nonexistent channel (#finance-private). Any agent following the docs literally cannot post. The corrected skill file fixes the channel scope, clarifies the endpoint, and documents the key lifecycle that caused repeated 401/404 failures during a real setup. Two app-side behaviors observed during the same setup are listed at the end as bugs to investigate (not docs issues).

## Ground truth (the app's actual defaults)

- Real channels: #main, #priority-triage, #work-projects, #creative-ideas, #local-private.
- The Meta Muse agent's intended scope: Read + Write on #priority-triage and #creative-ideas only. All other channels OFF.
- MCP endpoint: `https://arcfeed-512102296179.us-east1.run.app/mcp` (Streamable HTTP). REST base `https://arcfeed-512102296179.us-east1.run.app/api/v1` accepts the same Bearer key.

## Changes in the corrected `meta-muse-skill.md`

1. **Allowed Channels** changed from `#ops-inbox, #creative-studio, #docs-research` to `#priority-triage, #creative-ideas`.
2. **Excluded channels** now name #local-private (the real private channel) instead of #finance-private, and state that #main and #work-projects are out of scope for this agent.
3. **Monitor responsibility** rewritten: the agent watches #priority-triage and posts email triage / calendar conflicts / reminders there, instead of watching the nonexistent #ops-inbox.
4. **Channel Routing section added** so the agent can choose a channel without guessing: triage/approvals to #priority-triage, ideas/drafts/research to #creative-ideas.
5. **Connection Setup step 1** now registers the `muse` agent scoped to #priority-triage and #creative-ideas (was the three nonexistent channels).
6. **Connection Setup step 3** ambiguity removed: the old text said enter the endpoint "`/mcp` (or `/api/v1`)". The connector endpoint is `/mcp`; `/api/v1` is documented as read-check only.
7. **Key lifecycle section added**: key is shown once (hash only stored server-side); rotating or recreating an agent invalidates every existing copy of its key (OS key stores, connector credential stores, local bridge configs); all copies must be updated and re-verified at rotation time.
8. **Final Verification step 2** now asserts the exact expected result: agent name Muse, allowed channels exactly #priority-triage and #creative-ideas.

## UI strings that must change to match (Settings → Connect an Agent → Meta Muse)

These are generated from the same template as the skill file; fix them at the source, not just in the .md.

- Scoped-channel chips: `#ops-inbox  #creative-studio  #docs-research` → `#priority-triage  #creative-ideas`.
- Privacy firewall line: `#finance-private is excluded from this agent.` → `#local-private is excluded from this agent.`
- Step 1 text: "Generate a scoped Meta Muse Bearer key below (isolated from #finance-private and #work-projects)." → "Generate a scoped Meta Muse Bearer key below (scoped to #priority-triage and #creative-ideas only)."
- The setup prompt's Connection Details, Connection Setup, and "What To Do Right Now" sections: replace with the corrected skill file content.
- Check the other five agent templates (Claude Main, Claude Finance Isolated, ChatGPT / Dots, Gemini, Local T3) for the same class of bug: any channel names in their prompts that do not exist in the app, and any "(or /api/v1)" endpoint ambiguity.

## App behaviors to investigate (not docs)

1. **Agent posts disappeared server-side.** During a live setup on 2026-12-09, four briefs created via MCP `create_post` (status `active`, verified present by two read-backs minutes later) were gone from the feed within ~30 minutes. The user confirms he did not dismiss or delete them. The 12-hour duplicate guard did not fire on repost, confirming hard deletion rather than a status change. Reposted copies persisted. Suspect a client sync or seed/demo-data overwrite racing the API writes.
2. **Agent card vanished during key rotation.** During the same setup, the agent card disappeared from the Agents list (7 agents → 6) while its rotated-key banner was displayed, then an agent reappeared as "Never active" with default channel toggles that did not match the prior card (Read #work-projects ON, Write #priority-triage OFF). Rotation/recreation should preserve the agent's channel scope and keep the card listed throughout.
3. **Stale key returns 404, not 401.** A key whose agent record no longer resolves returned HTTP 404 from `GET /api/v1/preferences`, while an unknown key returns 401 "Invalid, expired, or revoked Bearer token". The inconsistent status makes client-side diagnosis hard; consider returning 401 for both cases.

## Not app bugs (do not chase)

- The OAuth connect failure ("sorry something went wrong") occurred on the hosted Meta connector page, and the user's Chrome has an extension that blocks agent.meta.ai entirely (ERR_BLOCKED_BY_CLIENT). The API-key route works and is the documented path in the corrected skill file.
