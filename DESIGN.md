# Design: ArcFeed
Status (2026-12-10): The owner's AI Studio brief is BINDING: docs-brief-ai-studio.md.
It overrides the anti-slop defaults wherever they disagree (precedence: user's explicit instructions first).
The 2026-12-09 "unslop" direction below was rejected; keep it only for its defect list.

Brand guide: docs-brief-ai-studio.md
Colors (brief, HEX): canvas #0B0B0D · surface #141414 · primary #3A3BFF · intake extras #356CF6, #9D2EFF (aurora and beam tints)
Type: Chivo Variable (intake preference) / Chivo Mono Variable for times and counts
Motion (brief): ambient aurora drift tinted by channel, scroll entrance + glowing header progress bar, swipe right Approve/Save and left Snooze 4h with spring-back, urgent edge beam, spring micro-actions; transform/opacity only; manual Reduce motion toggle
Navigation (brief): phone tabs Feed / Chat / + Card / Settings, floating mic above the tab bar
Agents (brief roster): Claude (Main), Claude Finance, ChatGPT Dots, Gemini / Antigravity, Local AI (T3), Meta Muse
Check-in rule: show a rendered screen before building the rest.

---
## Rejected 2026-12-09 direction (reference only)

Status: APPROVED by the owner 2026-12-09 ("Approve, build it"). Prototype: arcfeed.html.
Earlier five-direction brief was rejected; it lives in DESIGN.rejected-five-directions.md for reference only.

Audience: one operator running seven AI agents, checking the feed on a phone 60%+ of the time, often a foldable, sometimes one-handed or by voice.
Impression: the agents' work is under control; what needs me is obvious in two seconds.
Remember: open it, see the one decision waiting, answer it with a thumb.
References: 1) a GitHub pull-request review: the agent asks, you approve or request changes, the evidence sits right above the buttons. 2) git log / terminal scrollback: who, when, one line of what, scannable at speed. 3) the iOS lock-screen notification stack: urgent things on top, the rest collapsed by app.
Direction: ArcFeed as it is today (feed, Decisions, Channels, Chat, Settings, Talk to Feed), with its defects fixed and its AI-made styling removed. Same product, same structure, no new metaphor.
Signature move: a "Needs you" rail pinned at the top of the feed: each waiting decision is one compact row with its evidence line and Approve / Reject / Snooze in thumb reach; it collapses to a single count line when empty. Everything else is the feed below it.
Builder: unslop (existing UI that looks AI-made). The live app's source is not on this Mac, so the prototype rebuilds its real screens in one HTML file; if the AI Studio source is exported, unslop applies to it directly.
Brand guide: none
Intake: design-intake.json (2026-12-10) · mode both · font preference Chivo
Type: display Chivo variable 750-850, tight tracking (Fontsource) / text Chivo 400-500, 1.55 leading (Fontsource) / data Chivo Mono with tabular numerals for times, counts, agent ids (Fontsource)
Colors (user, HEX): primary #356CF6 · secondary #3C39FF · accent #9D2EFF
Color system: dominant primary #356CF6 (actions, selected tab, links) · secondary #3C39FF only for focus rings and the active channel · accent #9D2EFF only on the Needs-you rail and decision badges, flat, never in a gradient · neutral ramp tinted toward blue (OKLCH hue ~262), light and dark themes from the same ramp
Tokens: tokens.css (same values are inlined in arcfeed.html so the prototype stays one file)
Not this: 1) the current aurora glow, glass and bento tiles (reads as generated); 2) themed costumes (tickets, newspaper, flight strips, dispatch, card catalog; rejected 2026-12-09); 3) a generic shadcn dashboard with KPI tiles.

## Fixes carried from the review (REVIEW.md)
- First post visible without scrolling: the ~30 filter chips become one filter line that opens a sheet.
- Four tabs (Feed, Decisions, Channels, Chat); compose, notifications and Settings in the header; Talk to Feed lives in the header and the Needs-you rail, never a floating button over the dock.
- Active tab and header title always match the screen.
- Toasts sit above the tab bar, never over the header.
- One agent list (the 7 connected agents) everywhere.
- Settings split into 7 groups (Alerts, Agents and keys, Voice, What agents see, Appearance, Access, Developer); the notification prompt appears once.
- Foldables: one column on the cover screen; two panes from 600px or a vertical hinge (feed | open post); tabletop puts the post above the hinge and the rail plus voice below it.

## Unslop direction (five lines)
- Product: one inbox where seven AI agents post briefs and ask for decisions, for the one person who runs them.
- Character: exact, calm, on call.
- World: a developer's evening review: pull requests waiting, a terminal log scrolling, the phone on the desk.
- Moments: the evidence inside a waiting decision, drawn as a before/after bar (p99 41 ms vs 14 ms) in the primary blue; nothing else on the screen gets color.
- Signature: the Needs-you rail (see Signature move); agent kind (MCP / Live / Local) shown as a quiet outlined tag in Chivo (sloplint gate 64 keeps mono for figures), never a colored pill.
- Weight note: unslop caps weights at 600; screen and post titles at 31px and up use 650 to honour the approved "heavy headings", body stays 400/500.
