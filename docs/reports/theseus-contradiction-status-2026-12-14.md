# USS Theseus contradiction repair status

- **For:** Chief Security Officer, ship records
- **Classification:** Routine; not flagged urgent
- **Status:** Engineering and deployment incomplete; not a release or shadow-readiness certification
- **As of:** 2026-12-27

## Scope and interpretation

This report covers the 40-item sidecar rewrite analysis audit. Ten items have a resolved repair; 15 more were verified or clarified against current code and documentation. The latter are not all new repairs. The remaining 15 are partial, blocked, or pending. A code-level result is not proof of deployment or live operation.

The existing finance allow-list remains active. The proposed deny-list is forcibly returned to allow-list mode; paid-call admission must not be enabled on catalog estimates. The agreed migration requires at least one week of genuine shadowing, Q review, a one-agent canary, and explicit ship-wide approval. None of those steps is certified complete here.

## Resolved or verified items: 25

1. **C2 — Calendar boundaries (resolved):** Ledger and strict finance use America/Phoenix calendar day, Monday-start week, and month. Boundary cases are covered by ledger and strict-finance tests.
2. **C7 — Treasurer authority (verified):** The portal treasurer is a separate local adviser; treasury status is read-only and budget proposals go to Q rather than granting spending authority. Live roster assignment was not verified.
3. **C8 — Commander identity (verified):** Slack clearance reserves Commander identity for agent `agent`, and an agent named Q cannot claim human Level 0. Live identity assignment was not verified.
4. **C12 — Slack authorization bootstrap (verified):** Explicitly confirmed local authorization and disconnected journal review can bootstrap or recover without an existing Slack authorization; actual connection and sending still enforce standing authorization.
5. **C13 — Task deletion approval (resolved):** The task removal boundary requires a claimable one-use Q Slack approval for the specific task. This finding does not establish coverage of every deletion surface.
6. **C14 — Per-agent budget warnings (resolved):** Threshold events identify the agent and fire at 80% and at the cap; the event contract and floor notification support those fields.
7. **C17 — Hierarchy separators (resolved):** The hierarchy parser handles hyphens, en dashes, and em dashes, while retaining unique-Level-0 checks.
8. **C18 — Week/month scopes (resolved):** The governor implements weekly and monthly pools backed by Phoenix calendar totals, with threshold, blocking, resume, and boundary tests. Live cap overrides and end-to-end Slack approval are not established.
9. **C19 — Loop versus Q authority (verified):** Maintainer-loop repository workflow and station-agent directives are separate; neither grants missing capabilities or merge/release authorization.
10. **C21 — Telegram and Slack consent (verified):** Telegram supports once/session/always/deny; paired-owner Slack permission decisions are one-use and clearance-bound. The documented timeout and extension apply.
11. **C22 — Pairing versus TOFU (verified):** Host channel admission uses pairing codes for Telegram, Discord, and generic channels. Historical TOFU comments are not the current admission mechanism; live pairing was not checked.
12. **C24 — Matrix DM classification (verified):** The Matrix adapter explicitly emits DM classification and applies owner admission; the normalized shape is tested.
13. **C25 — Discord start (verified):** Discord connection and saved-configuration/environment auto-start wiring exists. This does not assert a live Discord connection.
14. **C27 — Conveyor merge status (verified):** The checkout wires `chainRunner` into cron, channels, and host routes; the chain test passes. Historical merge-state documents are not live-deployment proof.
15. **C28 — Quest inventory and completion (verified):** Current contracts, station inventory, and durable quest listing are documented; quest-store, sweep, tool, and injection tests passed.
16. **C29 — Loop repair scope (resolved):** Loop documentation distinguishes L11 finding repair from small in-lane fixes and retains the stricter L9/L10 product-fix prohibition and tooling exception.
17. **C30 — Test-count drift (resolved):** Stale fast/HTTP suite counts were replaced with references to the current manifests; historical reports remain dated snapshots.
18. **C31 — Guardian smoke freshness (resolved):** Guardian records HTTP integration gate timing and skips; readiness requires fresh, successful, candidate-bound HTTP evidence including a mocked-provider sidecar smoke. No current real Guardian readiness receipt is claimed.
19. **C32 — Finding handoff (resolved):** Loop documentation describes explicit manual handoff and deduplication between tracked QA bugs and the machine-local L11 ledger. Automatic import is not claimed.
20. **C33 — Loop guard order (verified):** Cancellation, iteration, spend, and compute guards precede compaction; cancellation and spend are checked again before provider attempts. This is not a guaranteed provider-charge bound.
21. **C34 — Documentation index (verified):** Referenced architecture and runbook examples exist; the one removed raw output is identified as removed. The stale approximate file count was corrected.
22. **C35 — Harness architecture reference (verified):** The architecture document exists and is readable; it describes a target, not live-runtime proof.
23. **C36 — Slack approval distinctions (verified):** Connector authorization, one-use permission decisions, budget approvals, and exact-draft Q publication approval are distinct. No live approval or publication is asserted.
24. **C38 — Readiness authority (verified):** READY and candidate-bound PRODUCT PERFECT are distinct, and neither authorizes release. Product-perfect evidence explicitly says publication is not authorized.
25. **C39 — Full Power physical input (resolved):** Stale comments were corrected; native desktop is projected only under host-minted Full Power or authorized remote-owner desktop, with dispatch-time checks. The proposed migration D3 is separate from active policy.

## Remaining contradictions: 15

1. **C1 — Daily cap conflict (partial):** Candidate defaults are $1/run, $50/day, $500/week, $1,000/month. Last read-only live status showed older $0/run and $25/day defaults without week/month pools. Deploy and verify only through the agreed rollout.
2. **C3 — Slack local-only exception (partial):** Status/UI disclose that authorized Slack charges are unverified and outside strict $0 reservations. Live authorization and charges remain unverified.
3. **C4 — Reservations and coverage (partial):** Strict $0 reservations, managed-wallet holds, and proposed paid-call reservations are distinguished. Main-loop and auxiliary paths now wire unique per-call receipts, settlement, and aggregate-ledger offsets, but real paid dispatch remains unavailable: the catalog quote is explicitly unverified and the finance migration remains in allow-list mode. Complete surface coverage is not established.
4. **C5 — Managed credits (blocked):** The old allow-list still blocks managed credits by design. Reversible enforcement, a canary, and approved rollout are not complete.
5. **C6 — F-00 precedence (partial):** Direct activation is refused and Q deployment review is the activation route. Structured Prime Directive > F-00 > finance guard precedence and override auditing remain unimplemented.
6. **C9 — Bridge roster (partial):** Eleven named bridge roles resolve, but live Science remains Level 2 despite Q's Level 3 correction. Factory-manager Level 4 and everyone-else Level 5 assignments and missing posts lack verified runtime implementation.
7. **C10 — Hallway versus Jefferies handoffs (partial):** False hallway-authorization wording was removed or marked historical; the proposed Jefferies visualization workspace remains unverified or unimplemented.
8. **C11 — Finance audit omissions (partial):** Treasury, safety stops, explicit halt/cancel/disconnect/sample-stop paths, and the local `/api/channels/handoff` escape hatch attempt non-blocking audit. Route IDs are redacted. Other bypasses and the complete audit-failure policy remain to be examined.
9. **C15 — Unknown spend (partial):** Selected finance ceilings currently treat unavailable spend history strictly. Main-loop and auxiliary paths now persist dispatch receipts, book reconciled provider-reported charges once, and retain uncertain receipts for manual reconciliation. Actual paid admission is still gated because the catalog quote is not a verified charge bound and the deny-list has not been activated.
10. **C16 — Role directive defaults (partial):** The December 2026 PDF and prior state were archived; six shipwide and eleven individual drafts were read back. Science drafts use Q's Level 3 correction. Active directives remain unchanged and publication requires the normal review/approval workflow.
11. **C20 — Persistent ship-wide halt (partial):** The latch covers interactive runs, tracked runs, channel intake, workshop entry, host-factory provider streams, plugins, and group sessions; tests include restart and no automatic group rearm. Other non-run dispatch surfaces remain unverified.
12. **C23 — Autonomy defaults (partial):** Host defaults include four iterations, $1/run, ten concurrent agents, and a one-million-token unpriced ceiling, subject to overrides. Other surfaces and live settings require audit.
13. **C26 — Worker spending (partial):** The lead's effective per-run ceiling is now shared across its delegated lead/worker tree, including workers that outlive the lead; each worker retains its own local cap. Missing tree registration or unknown worker spend blocks further dispatch. The cap uses the run's accounted USD and is checked between provider turns, so provider responses already in flight may settle beyond it; parallel workers can have multiple such responses.
14. **C37 — Rooms hop versus wallet reserve (partial):** The planned design states a positive hop cap narrows normal managed-credit admission and each concurrent hop needs its own reservation. `policy.hopUsd` is not implemented.
15. **C40 — Prime Directive goal tracking (partial):** Q supplied the tentative launch date 2027-08-20. Lifetime-revenue aggregation, revenue-only reconciliation, and L0 versus L1–5 access are implemented with an unknown/empty-source fail-safe. Firefly III live credentials, real source imports, reconciliation receipts, and live verified progress remain unimplemented or unverified.

## Structural changes and validation

- The supplied directives PDF was archived without altering its conflicting Science passage; Q's Level 3 correction was applied to the staged draft. Prior live directive state was separately archived. Draft saves do not activate directives.
- Finance shadow evaluation and a durable comparison journal were added without replacing the active allow-list. A seven-day timer alone is insufficient evidence; incomplete or inconsistent journals block review.
- Durable spend receipts, explicit unknown-spend settlement, Phoenix period scopes, and paid-call approval plumbing were introduced. Main-loop and auxiliary paths now create unique per-call receipts, book reconciled provider-reported charges once, retain interrupted/truncated/unpriced calls as unsettled, offset receipt-backed usage from aggregate rows, and release each reservation after its call settles. One-use approvals disable adapter pre-stream retries. Real paid admission remains gated: catalog pricing/context is not a guaranteed charge bound and finance enforcement remains in allow-list mode.
- E-STOP persistence and selected dispatch surfaces were hardened; finance audit failures do not block the safety stops covered by the tests. Coverage is not ship-wide proven.
- **2026-12-28 execution continuation:** Added machine-checkable Theseus repair contracts for approved roster vacancies, F-00/Prime/finance precedence, verified reservation bounds, read-only Jefferies event validation, unknown-spend blocking, autonomy effective defaults, and Rooms hop admissions. Also added `/api/theseus/repair-status` and `/api/prime-revenue-goal` read models. The status endpoint deliberately reports live enforcement and live evidence as unapproved/unobserved rather than inventing success.
- **2026-12-27 continuation:** The local human `/api/channels/handoff` exception now emits a non-blocking finance-audit record; a failing audit does not block the handoff. Removed the unreachable `/api/finance/directive` entry from the general quest-route allow list; direct F-00 activation remains refused. `node test/strict-finance.test.js` and `git diff --check` pass. This narrows C11 but does not establish complete audit coverage.
- Delegated foreground and background workers now join an in-memory shared run-budget tree before dispatch. The lead and workers share the lead's effective per-run ceiling while retaining each worker's local ceiling; the tree persists until the lead and all workers finish. Missing hooks or unknown final worker spend fail closed. This guards measured cumulative run spend, not guaranteed provider charges; responses already in flight, potentially multiple in parallel, can overshoot.
- Focused ledger, paid-call approval, budget, migration, loop, provider, strict-finance, finance-audit, group and emergency-recovery tests passed during the work. This continuation also passed `node test/budget.test.js` (93 assertions), `node test/loop.replay.test.js` (153), `node test/orchestration.test.js` (293), `node test/budget-stop-door.test.js` (72), `node test/events-contract.test.js` (9), `node test/acp-core.test.js` (128), `node test/channels.hub.test.js` (141), `node test/paid-call-approval.test.js` (46), `node test/ledger.test.js` (73), `node test/crash-ledger.test.js` (66), `node test/spend-authority.http.test.js`, and `node test/nightshift-beat-halt.e2e.test.js` (9). The website app mirror check also passed. Isolated strict-finance HTTP tests passed with inherited credentials removed. On 2026-12-27, `node test/strict-finance.test.js` and `git diff --check` passed for the handoff audit change.
- Earlier full fast and HTTP suites were red; no full green release gate, live shadow period, canary, or ship-wide rollout is claimed.

## Recordkeeping and next action

Retain this as a routine security record. Treat all 15 remaining items as open, keep the legacy finance enforcement in place, and do not infer Q approval, provider charge bounds, deployment, or live readiness from this report.
