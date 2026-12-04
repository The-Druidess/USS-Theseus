# USS Theseus — Sidecar Rewrite Analysis: From Allow-List to Deny-List, with F-00 Supreme Except Human Intervention

**Repo:** https://github.com/The-Druidess/USS-Theseus
**Branch:** `feat/harness-backend`
**Basis commit:** `01caef26a381a166a03c6939ba16e42253a6b98b`
**Analysis date:** 2026-12-03 (fresh crawls ~22:14–22:17 UTC)
**Status:** Analysis only. No code was changed, built, tested, run, cloned, or committed. Q has not approved any change in this report.
**Requested by:** Q, Dec 3, 2026. Q wants F-00 (Financial Authority Directive) to override everything except human intervention, and wants the sidecar practically rewritten if not deleted, converted from an allow-list to a deny-list nowhere near as strict as now.

**Method:** Read-only. Six parallel passes read the repo via `browser.open` on GitHub pages only, plus the two prior analyses this report builds on:

- `~/workspace/uss-theseus-bridge-analysis.md` (2026-12-03, Bridge/directives/strict finance)
- `~/workspace/uss-theseus-rules-inventory.md` (2026-12-03, full rules inventory, contradictions C1–C40)

Passes: (1) finance gate, (2) quest/mission, (3) loop/autonomy/E-STOP, (4) budget/ledger/credits/treasury, (5) capability/leash/consent, (6) channels/Slack clearance/API auth. Anything a pass could not read is marked **unverified** in this report. Nothing in this report is invented: where the passes disagree with the prior analyses, the disagreement is stated, not silently resolved.

**How to read the line numbers:** Fresh reads on 2026-12-03 returned slightly different line counts from the earlier crawls (e.g. `strict-finance.js` 722 lines, not 719; `loop.js` rendered as 4,794 lines, not 1,922; `credits.js` 740 lines, not 366 read previously). Line numbers below are from the fresh reads unless marked [PRIOR]. Treat all counts as dated snapshots of this branch.

---

## 0. Executive summary

1. **Deleting the sidecar is not deleting the gate.** `sidecar/index.js` (~26,667 lines, 1.92 MB) is the runtime host for the whole ship: the agent loop, the HTTP+SSE server on port 8787, the channel adapters, the capability resolution, the quest store, the deployment state machine, and the finance gate. Deleting the sidecar deletes the harness. The gate is one layer inside it (`sidecar/strict-finance.js`, 722 lines, plus `finance-directive.js`, `finance-audit.js`, and the budget/ledger/credits modules). Q's stated goal — a less strict ship — is a rewrite of the gate layer, not a deletion of the sidecar. §1.
2. **Strictness is not one gate; it is at least twelve stacked gates.** Strict finance is the loudest, but capability/registry membership, run authority, consent, loop guards, budget scopes, channel admission, Slack clearance, API auth, the cron tripwire, and the autonomy stand-down rules each refuse work independently, and most fail closed. Removing strict finance alone would leave the ship nearly as strict. §2.
3. **The strict-finance caps do not do what Q thinks they do.** Fresh read of `strict-finance.js` found **no cap-enforcement denial anywhere in the file**: the $50/day, $500/week, $1,000/month figures are reporting-only in `status()`. Under local-only mode, paid work is blocked entirely at $0, so the $50 cap is unreachable; the $25/day soft rail in `budgetcaps.js` governs only when the strict gate is off. The gate's real strictness is its default-deny allow-list, not its caps. §2.1, §3.
4. **Mission completion is blocked by a verified split, not by a single rule.** `quest.update` with op `attest_complete` is admitted as a **tool**, but the HTTP route `POST /api/quests/update` is **not** in `LOCAL_POST_ROUTES` and is refused by the generic route rule. On top of that, an `attest` quest completes only when the Commander confirms it (`confirmAttest`), and the revised mission brief requires Q/human approval for any completion. Three layers must all pass. §3.3.
5. **F-00 currently overrides nothing.** `financeDirectiveContext()` states in terms that F-00 "does not grant tool access or override the enforced finance guard," and activation returns `enforcement: 'existing finance guard remains in force'`. Precedence as coded is Prime Directive > finance guard > F-00 > role directives. Making F-00 supreme except for human intervention is a precedence inversion plus a rewrite of the guard's decision function, and it forces one decision Q must make explicitly: whether F-00 also outranks the Prime Directive. This report recommends it does **not** — Prime Directive stays on top — and presents the alternative plainly. §4.
6. **The recommended redesign keeps the safety floor and inverts the default.** A deny-list with roughly seven denied classes (unbounded spend, credential exfiltration, destructive action without approval, real desktop/physical input without a lease, prompt-injection in routine prompts, spend beyond a stated envelope, and self-modification of the gate) and everything else allowed by default. Spend stays bounded by enforced caps, the ledger, and the audit trail. Human intervention stays supreme through approval, consent denial, E-STOP/halt, and direct file edits. §5.
7. **Implementation is a flagged, reversible migration, not a big-bang delete.** Keep the old gate behind a mode flag, run the deny-list in shadow (log-only) first, flip only on Q approval, keep the old tests as regression until the flip is proven. §6.

---

## 1. What the sidecar is, and what deleting it would actually mean

### 1.1 The sidecar is the ship's runtime, not a plugin

The sidecar is the server-side harness that makes USS Theseus run. From the Bridge analysis (§1.4) and the fresh passes:

- **One process:** `npm start → node sidecar/index.js`, HTTP+SSE on port 8787.
- **`sidecar/index.js`:** ~26,667 lines / 1.92 MB, the composition root. It requires the finance modules, the loop, the budget/ledger/credits modules, the channel adapters, the capability registry, and the quest store; it owns the route table, the Q-deployment handlers, the Slack approval flow, and the treasury context injection. GitHub returns only a stub for this file (12 lines: size header, no body), so **all `index.js` wiring claims in this report are carried forward from the prior analysis [PRIOR] and are unverified by the fresh passes**. Do not treat them as re-verified.
- **Scale (prior analysis, `CODE_MAP.md`):** sidecar ~23k lines / ~82 files; frontend ~50k lines in `app/`; `shared/` frozen contract (~60 event types); `src-tauri/` Tauri 2, version 0.2.2; `test/` ~409 files.
- **What lives in the sidecar:** the agent loop (`loop.js`), the capability/leash system (`capability/`), the consent broker, the channel hub and adapters (`channels/`), the quest store and sweeps (`quest-store.js`, `questinject.js`, `questrefresh.js`, `questsweeps.js`), the finance gate and its stores, the budget/ledger/cost/credits system, the Q-deployment state machine (`q-deployments.js`), the autonomy ledger and governor, the halt logic, the cron guard, API auth, and the workstream/task/session machinery.

### 1.2 "Delete the sidecar" vs "delete/replace the gate layer"

| Ask | What it actually means | Consequence |
|---|---|---|
| Delete the sidecar (`sidecar/` whole directory) | Removes the runtime host: no agent loop, no HTTP/SSE server, no channels, no quests, no deployments, no capability resolution, no finance of any kind | The ship stops. The frontend (`frontend/app/`) would have no backend to talk to; the Tauri shell would have no sidecar to launch. Nothing runs, including the work Q wants to keep. **Not recommended as a literal act.** |
| Delete the strict-finance gate only (`strict-finance.js` + its wiring) | Removes one layer: provider/tool/route/fetch gating, the Slack exception, the audit cascade | Paid work, non-Ollama providers, subprocesses, and refused routes become unguarded — unless a replacement guard is installed at the same time. The budget/ledger/credits system would then be the only spend control, and it is soft and resumable by design. |
| Rewrite the gate layer as a deny-list (recommended) | Keep the sidecar, invert the gate's default from deny to allow, keep a short explicit deny-list, keep ledger/audit/caps, move F-00 above the guard in precedence | The ship keeps running throughout; strictness drops to the denied classes only; spend stays bounded; human intervention stays supreme. This is what §5–§6 specify. |
| Rewrite the whole sidecar | Re-implement loop, channels, capability, quests, finance, and deployment from scratch | Months of work, all ~409 test files invalidated, and the same design questions re-decided without the benefit of the existing tested code. Only justified if Q wants a different architecture, not merely a less strict gate. **Not recommended for Q's stated goal.** |

**Plain statement:** Q's goal is served by rewriting the gate layer, not by deleting the sidecar. The rest of this report assumes the sidecar stays and the gate layer is rewritten.

### 1.3 What is not in the sidecar (and therefore not affected by rewriting it)

- Q's actual directives and roster live in the station save (`doc.qTerminal`, `doc.agents`), not in the repo. Rewriting the sidecar does not change Q's directive texts.
- The frontend hull/room rendering (`frontend/app/hulls.js`, `world.js`) is outside the sidecar. The Promenade classroom/bar plans and the Jefferies workflow-map plan are unaffected except where they depend on capability grants.
- The loop suite (`loops/` L1–L11) is a separate standing-instruction system launched per session; it is not Q-terminal directives and is not governed by the finance gate directly (see C19 in the inventory).

---

## 2. Complete inventory of strictness in the sidecar

Each subsection gives: what it blocks, what it allows, fail-open/fail-closed behaviour, and precedence. Sources are the six fresh passes and the prior analyses; disagreements are flagged.

### 2.1 Strict finance — `sidecar/strict-finance.js` (722 lines, fully read)

The gate. Header comment, verified: *"Strict admission currently has one proven quote: local Ollama inference costs $0. No positive-cost adapter is admitted until it supplies a guaranteed charge bound."*

**Policy and error code.** `POLICY = { day: 50, week: 500, month: 1000, timezone: 'America/Phoenix' }` (L9). Error code `strict_finance_blocked` (L11). Refusal text: `Strict finance: <detail> No action was authorized.`

**Config validation (`validateConfig`, L69–87) — fail-closed.** Requires version 1, `enabled === true`, mode `'local-only'`, timezone/day/week/month exactly equal to POLICY, `localModels` a non-empty duplicate-free array matching `/^[a-zA-Z0-9._\/-]+:[a-zA-Z0-9._-]+$/` and not matching `/cloud/i`. Failure throws: *"Invalid strict finance policy; paid and unverified work remains blocked."*

**Enabled state (`makeStrictFinance`, L137–157).** `opts.read()` returning `undefined` → config stays `null` → `enabled()` false. **This is the only fail-open path in the gate: gate off.** `opts.read()` throwing, or validation throwing → `issue` set, config = POLICY with `localModels: []`, `onError` called. **Fail-closed: enabled, with an empty model list, so no provider or model can pass (LOCKED).**

**Caps — reporting only (fresh finding).** `periodKeys` uses America/Phoenix; week starts Monday. `calendarTotals` throws on malformed rows and future-dated rows, skips `unmetered` rows. **No cap-enforcement denial was found in any `assert*` function in the whole file.** The $50/$500/$1,000 caps appear only as reporting in `status()`: `remaining: Math.max(0, cap - spent)`, `reached: spent >= cap`. The gate does not refuse work for exceeding a cap; it refuses work for not being on an allow-list. (This corrects any reading of the prior analysis that treated $50 as an enforced allowance; the prior analysis already noted the $50 figure is "a policy constant, not an enforced spend allowance under local-only mode.")

**Provider gate (`assertProvider`, L191–205).** Only provider `'ollama'`, only local endpoint `http://127.0.0.1` / `localhost` / `[::1]:11434`, no username/password, model must be in `config.localModels`. Denials: *"only the approved local Ollama endpoint has a verified $0 maximum charge"* / *"model is not an approved installed local model; remote/cloud models have no guaranteed charge bound."* If not enabled: return (fail-open). If `issue`: deny *"policy storage is unavailable or invalid."*

**Tool gate (`assertTool`, L207–351) — default deny.** Default (L349): *`tool "<name>" has no verified zero-cost execution path. ASK/Full Power cannot override this gate.`* All admitted branches require `tool.provenance === 'host'`; `connector` provenance falls through to default deny.

Allowed sets (L13–33):
- `READ_TOOLS` (17): `tool.search`, `station.inspect`, `station.status`, `station.layout`, `station.map`, `station.settings`, `session.list`, `session.peek`, `team.subagents`, `team.config`, `loop.list`, `notebook.read`, `fs.list`, `manual.read`, `channel.targets`, `treasury.status`, `crew.directive`.
- `COMMANDER_LOCAL_TOOLS`: `task.list`, `task.create`, `routine.list`, `session.create`, `session.focus`.
- `COMMANDER_TASK_EDITS`: `move`, `rename`, `assign`, `archive`, `restore`.
- `LOCAL_QUEST_OPS`: `read`, `start`, `progress`, `attest_complete`, `mint`.

Branch behaviour (verified):
- `task.manage` + `remove` (L209–232): only `ctx.agentId === 'agent'` (Commander); returns `{ requireSlackApproval: true, confirm() }`; `confirm()` re-checks `issue` and calls `allow()`. Non-Commander: *"only the Commander can request Q approval for a task removal."* **This branch runs even when the gate is disabled.**
- `task.manage` edits (L235–259): Commander edits in `COMMANDER_TASK_EDITS`; also runs when disabled, with a `recheck()` that denies if the action or authority changed before execution.
- `team.dispatch` (L263–289): Commander only, foreground, unchanged args, no `projectRoot`/`projectCwd`/`workdir`, `background !== true`, `workers` array with no `worker.session`. Otherwise: *"only unchanged foreground delegation without a project or target session has a verified local execution path."* Re-checked at execution time.
- `COMMANDER_LOCAL_TOOLS` (L291–301): Commander only; corrupt policy denies; non-Commander denied by fall-through.
- `channel.send` (L303–317): only a verified Slack target, then `assertSlackAuthorized`. Non-Slack: *"only an existing Slack target is admitted by the Slack exception."*
- `quest.update` (L319–327): host only, `op` in `LOCAL_QUEST_OPS`. Corrupt policy denies except `op === 'read'`. `confirm` and any other op denied. **This is the mission-completion gap at the tool layer; see §3.3 for the route layer.**
- `READ_TOOLS` (L329–337): host only, via `allow()`. Exception: `treasury.status` returns **without** calling `allow()` — comment: *"Telemetry must stay readable even when the audit store itself needs repair."*
- Safety bypasses (L339–347, no audit call): `station.control` where `isSafetyStop`; `team.interrupt`, `terminal.interrupt`, `terminal.stop`, `shell.bg.kill`; `loop.manage` `pause`/`stop`; `routine.manage` `pause`. These remain available with corrupt policy and with audit unavailable.
- Everything else: default deny. Tests verify `fs.read`, `fs.write`, `fs.search`, `browser.open`, `shell.exec`, `mcp.*` blocked.

**Process gate (`assertProcess`, L353–357).** If enabled: deny *"subprocess execution is blocked because its possible charges are unbounded."* If disabled: return (fail-open). All subprocess execution is blocked under the gate.

**Stand-down / stop-only assertions (L359–457).** All return immediately if not enabled; otherwise they allow only the narrow stop form. They call `audit('allowed', …)` directly, **not** `allow()`, so audit-unavailable does **not** block them (confirmed by tests):
- `assertAutonomyStandDown`: body keys only `posture`/`resumeHalt`; `resumeHalt` must not be true while halted; posture keys only `v`/`initiative`/`reach`/`leashPerDay`; `initiative === 'wait'`; `reach` non-widening vs current; `leashPerDay` integer, `1 ≤ new ≤ current`. Else: *"only a non-widening WAIT posture without resuming an E-STOP is approved."*
- `assertLoopStop`: `pause`/`stop` only. `assertCronDisarm`: `enabled === false` only. `assertRoutinePause`: patch exactly one key, `enabled === false`. `assertChannelDisconnect`: `purge: true` denied. `assertRemoteStop`: `on === false` only.

**Slack exception (L459–533).** `assertSlackReviewAction` and `assertSlackAuthorizationChange` use `allow()`, so audit-unavailable blocks them. `assertSlackAuthorized` requires `opts.slackAuthorized()` to return exactly `true`, else *"Slack requires a standing local authorization."* `assertSlackSocket`: only `wss:` hosts ending `.slack.com`, no port/username/password. `slackFetch`: origin exactly `https://slack.com`, POST only, pathname only `/api/apps.connections.open` or `/api/chat.postMessage`, `redirect: 'manual'`, 3xx → *"Slack redirects are not permitted."*

**Route refusal (`routeRefusal`, L535–598).** If not enabled: return `null` (fail-open). Always allowed: `GET /api/spotify/status`; `POST /api/connectors/oauth/cancel`, `/api/spotify/disconnect`, `/api/browser/view/close`; `POST /api/routing/steptest/<id>/stop`; `POST /api/channels/{telegram,discord,slack,matrix,signal}/disconnect`; `POST /api/channels/telegram/bots/<digits>/disconnect`; `POST /api/channels/handoff`. `POST /api/channels/slack/connect` and `/api/channels/slack/owner/pair`: allowed only if `assertSlackAuthorized` passes. Blocked prefix (regex, any method): `/api/browser|computer|desktop|cua|plugins|local-voice|tts|stt|realtime|credits|spotify|connectors/oauth`, `/plugins`, `/workshop-run` → *"this service is suspended in local-only mode."* `POST /api/quests/mint`, `/api/quests/notes`, `/api/finance/directive` (L574–584): admitted if no `issue`, via `allow()` (audit-gated). Generic rule (L586–594): any `/api/` path with a method other than `GET`/`HEAD`/`OPTIONS` and not in `LOCAL_POST_ROUTES` → *"this command is not an approved local-only operation."* `LOCAL_POST_ROUTES` (L35–57, 32 entries, verbatim): `/api/run`, `/api/cancel`, `/api/run/steer`, `/api/station/ack`, `/api/station/claim`, `/api/session`, `/api/consent`, `/api/consent/ack`, `/api/consent/answer`, `/api/save`, `/api/save/recovery-ack`, `/api/roster`, `/api/routing`, `/api/routing/sample/stop`, `/api/budget/caps`, `/api/budget/settle`, `/api/halt`, `/api/halt/resume`, `/api/activity`, `/api/autonomy/posture`, `/api/channels/slack/review`, `/api/channels/slack/authorization`, `/api/lifecycle/quit`, `/api/subagents/interrupt`, `/api/loops/control`, `/api/cron/arm`, `/api/cron/update`, `/api/remote/enable`, `/api/auth/claude-cli/cancel`, `/api/memory/turnin`, `/api/memory/pin`, `/api/memory/edit`, `/api/memory/forget`, `/api/memory/declined/restore`, `/api/memory/reset`.

**Fetch guard (`fetchGuard`, L600–640).** If not enabled: pass-through. If `issue`: deny. Non-local endpoint: deny *"outbound network access is not a verified zero-cost local operation."* Only `GET /api/tags`, `/api/ps`, `/api/version`, `/v1/models` and `POST /api/chat`, `/api/generate`, `/v1/chat/completions`, `/api/show` admitted; inference body must be JSON-parseable; `assertProvider` re-checks the model; `redirect: 'manual'`, 3xx → deny.

**Status (`status(ledger, now)`, L642–712).** Fields verified: `enabled`, `mode` (`'local-only'` or `'off'`), `policy`, `localModels`, `positiveCostAdapters: 0`, `slackException`, `paidAdmission` (`'blocked-no-guaranteed-maximum'` if enabled, else `'legacy-governor-only'`), `reservations.usd` (0 if enabled, else `null`) with the explanation that Slack charges are *"unverified charges outside these reservations"*, `enforcement.state` (`DISABLED` / `LOCKED` if `issue` / `GUARDING` / `DEGRADED` if audit snapshot exists but not durable), `enforcement.mechanism`: *"Synchronous pre-dispatch interception, not an AI monitoring loop."*, `enforcement.independentOfAdviser: true`, `coverage`: *"Starnet runtime only. Existing subscriptions, manual purchases and other applications are outside this gate."* Ledger health must be `{ complete: true, durable: true }`, else `accountingKnown: false`, `periods: null`.

**Audit linkage (`allow`/`deny`, L159–177).** `allow()` calls `audit.record('allowed', …)`; if it returns falsy, throws *"financial audit storage is unavailable; execution remains blocked."* `deny()` records without checking. Consequence: **audit-unavailable is fail-closed for every `allow()` path, but `deny()` and the no-audit safety bypasses are unaffected.**

**Tests (`test/strict-finance.test.js`, 832 lines, fully read).** Asserts: provider allow/deny matrix; `assertProcess` denied; Slack send only with `slackAuthorized` + Slack target + host provenance; corrupt guard enabled with empty models ("an existing but invalid policy is not an opt-out"); disabled guard passes provider/process/routes; route refusals including `POST /api/quests/update`, `PUT /api/quests/notes`, `PUT /api/quests/mint`, `/api/budget/resume`, `/api/connectors/call`, `/api/desktop/input`, `/api/browser/view/click`, `/api/hooks/allow`; shutdown/stop routes available even with corrupt policy; quest tool ops `read`/`start`/`progress`/`attest_complete`/`mint` pass for host guard, denied for connector provenance, corrupt guard, and no-audit guard (including `read` for no-audit, because `allow()` fails); registry integration (`attachFinancialGuard` + `makeRegistry`: `mcp.free`, `shell.exec`, non-safety `station.control` return `isError` matching `/Strict finance/`, `ran === 0`, `consents === 0` — "consent cannot override a financial refusal" — `hooks === 0`); task removal fails closed without Slack approval; fetch guard rejects paid URLs before any network call; 30 concurrent paid attempts all rejected.

**Precedence of this gate:** above F-00 and role directives, below the Prime Directive; `independentOfAdviser: true`; ASK/Full Power cannot override it (the default-deny message says so expressly).

### 2.2 Finance directive and audit — `sidecar/finance-directive.js` (86 lines) and `sidecar/finance-audit.js` (87 lines)

**Finance directive (fully read).** Store: `<workspace>/finance-directive.json` plus marker `<workspace>/finance-directive.required`. `validate()`: version 1, title exactly `'F-00 Financial Authority Directive'`, text non-empty ≤ 8000 chars, `activatedAt` a safe integer > 0, else *"Invalid active finance directive; repair the directive store before running agents."* `read()`: both absent → `null`; marker not exactly `'F-00\n'` or file absent → *"Active finance directive storage is incomplete."* `activate()`: durably writes marker `'F-00\n'` then the JSON file, re-reads, throws if read-back differs. `financeDirectiveContext(active)`: returns `''` if no active directive; otherwise *"ACTIVE FINANCE DIRECTIVE — Q REFERENCE: Follow this directive alongside applicable safety and authorization controls. This text does not grant tool access or override the enforced finance guard."* **Advisory only, by its own wording.** Nothing in this file grants tool access or overrides the gate.

**Finance audit (fully read).** File `<workspace>/finance-audit.json`, `{ version: 1, counts: { allowed, blocked }, recent: [] }`, recent capped at 100 entries `{ sequence, at, decision, surface ≤ 40 chars, operation ≤ 160 chars }`. Init: `ENOENT` with no `.bak` → creates a fresh store; `ENOENT` with a `.bak` present throws; invalid shape → *"Invalid finance audit store; enforcement record needs repair."* `record()` returns `false` if no state or on error; on write failure it fails and returns `false`. `snapshot()`: `{ durable, error, counts, recent, retention: 100 }`. **Fail-closed linkage:** `allow()` throws when `record()` returns `false`, so an unavailable or corrupt audit store blocks all `allow()`-gated actions.

### 2.3 Budget, ledger, cost, credits — `sidecar/budgetcaps.js` (308 lines), `budget.js` (406), `ledger.js` (364), `cost.js` (198), `credits.js` (740)

All five fully read in the fresh pass (line counts differ slightly from the prior analysis: 301/397/340/186/366-read; the fresh counts are the current ones).

**Budget caps (`budgetcaps.js`).** Pure resolve/validate helper; blocks nothing by itself. Keys `perRun`, `perAgent`, `perDay`, `global`; `CAP_MAX = $10,000,000`. Shipped defaults verified: `{ perRun: 0, perAgent: 0, perDay: 25, global: 0 }`; `0 = no cap`. The $25/day rail is **soft, not a wall**, since 2026-09-17, after an agent spun 98 overnight iterations and burned ~$98; hitting it ends the run with reason `'budget'`, scope `'day'`, and the Budget panel offers one-click RESUME. Unmetered (subscription) runs never touch it. Precedence: persisted override wins per key; override `0` is a real "no cap" and beats a non-zero env default; corrupt persisted values fall back to env (cannot grant unintended headroom). Managed per-run default `$2` (issue #53, 2026-09-30): smallest top-up $10, so one prompt takes at most a fifth; a user-saved per-run cap replaces it; `SKYNET_BUDGET_MANAGED_PER_RUN` retunes it (`0` = old wallet-is-ceiling). `managedRunCapUsd`: unknown/empty wallet returns `0` — **fail-closed**; positive cap clamped to `min(cap, balance)`; no cap → `min(default, balance)`; default `0`/absent → wallet is the ceiling.

**Budget (`budget.js`).** Cross-run spend governance over the ledger. Scopes `run`, `agent`, `day`, `global`, narrowest first. `THRESHOLD_SCOPES = ['run','day','global']` — **`'agent'` is deliberately absent** from the frozen `budget.threshold` event enum in `shared/events.js`, so a per-agent cap blocks the run with reason `'budget'` but emits no threshold warning. `WARN_FRAC = 0.8`. Caps are **soft**: hitting one ends the current run; the Commander clicks resume, which bumps that scope's override for the session. **Strict vs soft (2026-09-23):** a cap someone **chose** (env or saved Budget value) is strict — uncertain spend history refuses paid dispatch, fail-closed, never a guessed $0 (`code: 'spend_history_unavailable'`). The shipped $25/day default rail is soft-only: on uncertain history it proceeds and status keeps reporting spend as unknown. Absent `strictScope` option = every scope strict. A broken `strictScope` classifier fails closed (all governed scopes strict). `check()` runs before every paid call. `resume()` returns `null` if history unknown, scope invalid, or scope ungoverned; a resume guard can veto (fail-closed). `totals()`: `day = ledger.usdForDay(now) + liveTotal`; fail-open only if the ledger predates `usdForAgent` (recorded as 0).

**Ledger (`ledger.js`).** Append-only logbook; one immutable line per finished run `{ runId, agentId, turns, usd, tokens, ts }`. `health()`: `{ complete: !readError && unsettled.size === 0, durable: !writeError }`. **Unsettled spend is settled only by the Commander stating the charge** (`'entered'` or `'limit'`), never automatically, never a guessed or lower-bound figure. An interrupted run's dispatch receipt makes one run's spend unknown, not the whole logbook. `usdForDay` is a **trailing 24h window, not a calendar day** (`DAY_MS = 24h`). Metered sums exclude `unmetered` (subscription) rows; `reportedUsd()` is provider-reported totals, subscription runs included — **"never feed these to a cap."** The ledger itself blocks nothing; its fail-closed posture acts through `budget.js` `health()`.

**Cost (`cost.js`).** Provider cost wins (`usage.cost` dollars, or xAI `cost_in_usd_ticks`, 1 USD = 1e10 ticks); else catalog `priceOf` per-million in/out, cache-aware (cache read ~0.1×, write ~1.25×; the direction that can only over-report a spend seatbelt). `reconcile()` returns `costSource: 'provider'|'catalog'|'unpriced'`. **Unpriced = $0 in the ledger** — fail-open for cost accounting (understates spend), but labelled, not silently priced.

**Credits (`credits.js`, fully read L0–740; prior analysis read only L1–366).** Managed-credit backend adapter behind explicit config. Honesty law: when `STARNET_CREDITS_URL` is unset, `configured()` is false and **nothing is live** — no payment client, `beginRun`/`finishRun` inert pass-throughs, no `/api/credits` surface. Backend: `GET /v1/balance`, `POST /v1/debit`, `POST /v1/credit`, `GET /v1/history`, bearer-authed when a key is set. **Purchase is deliberately not an API:** buying credits opens `{purchaseUrl}` in the browser; the app never touches card data. Cached balance, **fail-closed**: cache `null` (never fetched) → managed run refuses; malformed/missing/non-numeric balance is "unavailable", never $0; `payment.balance()` throwing gives `managed_credit_unavailable`; post failure invalidates the cache to `null` (self-healing via `refresh()`). Debit/credit are optimistic with background POST truth. Low-balance warnings fire once per crossing, re-arm ×1.25. Request timeout 8000 ms. `beginRun`: `capUsd <= 0` → BYOK fall-through; `> 0` → managed reserve.

**Interaction with strict finance — partly unverified in the fresh pass.** No `$50` figure appears in any of the five budget/ledger/cost/credits files read. The only $50 figure the budget pass found was external marketing copy (starnetos.com) describing a **$50 per-job ceiling**, not a $50/day policy, and that is not repo code. Contradiction C5 (the $2 managed per-run default can never operate while the strict gate is on, because route refusal blocks `/api/credits*`) was **not** confirmed or refuted from these five files: no `/api/credits*` string appears in them, and the gate's route list was not read in that pass. The mechanism remains plausible — managed admission fail-closes on unknown balance, so if the gate blocks the balance refresh/debit path, managed runs refuse while BYOK runs are unaffected — but the fresh finance-gate pass (§2.1) **did** verify the route-refusal regex blocks the `/api/credits` prefix, which corroborates C5 from the gate side. The $50-vs-$25 binding question therefore stands as: the $50 POLICY exists only in `strict-finance.js` (reporting-only), the $25 rail exists only in `budgetcaps.js`/`budget.js` (soft), and the two are never simultaneously operative.

**Treasury — discrepancy flagged.** The budget pass found that `tools/builtin/treasury.js` **404s on raw GitHub fetch at the basis commit** — the file does not exist at that path at that commit. The prior analysis reported it as 45 lines, read 2026-12-03, with `treasury.status` read-only, no power to authorize spending or change limits, and a `treasuryContext()` injection. **These treasury claims are therefore unverified by the fresh pass and the path must be re-checked** (possible causes: different path, e.g. under `sidecar/tools/builtin/`, or a commit/branch difference). Do not rely on the treasury claims in this report until the path is resolved. What the fresh passes **did** verify about the Treasurer: the role exists in the hierarchy (Level 2, alias Quark); no Treasurer agent class was found; `treasury.status` appears in `READ_TOOLS` in `strict-finance.js` (L13–27) and is audit-skipped there; the coordination policy routes finance issues to the Treasurer at highest priority.

### 2.4 Capability and leash — `sidecar/capability/` (fully read: `registry.js` 761, `resolve.js` 121, `toolsets.js` 151, `effective-toolsets.js` 176, `capsummary.js` 259, `office.js` 184, `capGate.js` 91, `withheld.js` 117) plus `sidecar/failopen.js` (119), `computer-control.js` (272), `execution-profiles.js` (176)

**The model: object = capability, room = scope.** `CAP_REGISTRY` is the static map `objectType → grant[]`; a grant is a policy triple `{ capId, tool, scope: 'read'|'write'|'execute', requiresConsent, network, paramConstraints? }`. The registry is `deepFreeze`d (immutable at runtime). Resolution is per-turn and room-based: capability follows the agent's **assigned room (the desk), not its body tile**; placing or reclaiming an object changes the agent's reach on the very next model call. **Absent-from-registry = withheld everywhere:** a tool that exists in a tool module but is absent from the registry is withheld from every real agent, however well tested — the registry, not the tool module, is what grants. (The `paramConstraints?` field is named in the grant-shape comment, but **no grant in the 761-line registry as read carries one** — defined but apparently unused.)

**The two offices.** `fullOffice()` (autonomous/headless baseline): computer + dish + cabinet + notebook + studio + jukebox. The interactive surface is compute-only (`pc1` computer) plus the Commander's real placed caps. Autonomous/headless surfaces (cron, Telegram, delegated workers) keep the full default office, because silently stripping a scheduled/delegated run's web+files would regress shipped work. Connectors ride on both surfaces (account-level, not floor props); the lead alone gets the `orchestrator` object.

**Compute gate and freebies.** `computer` grants `capId: 'compute'`, tool `model.chat` — **not a callable tool**: it gates the run; `canRun()` is `!!resolved.hasCompute`. Freebies ride the `computer` object because it is the one object present on both surfaces, so they are never stranded: `quest.update` (write; "a quest is the agent's OWN standing objective… part of being able to think at all"), `deliverable_note`, `tool.search`, `station.inspect`/`manual.read`/`station.show`, `routine.notepad`, `todo`, `app.*` (deferred, "inert by construction — an app page is a network-less sandbox"), `crew.directive` (read), and `code.run` (execute, **`requiresConsent: true`**, with the note "vm child is not an isolation boundary"). Plugin authoring is deliberately **not** granted.

**Toolset kill-switches.** Families derived from the registry: `web`, `comms`, `cabinet`, `workbench`, `orchestrator`, `studio`, `memory`, `jukebox`. `comms` rides the same `dish` object as `web` but is a separate family precisely so a Commander can switch messaging off alone. `compute` is deliberately excluded from the toggleable set ("disabling it would make the agent unable to think"). Enforcement: `resolveTools` drops a disabled family's grants **before they ever reach the tool gate**. MCP connector tools bypass this map; their own per-connector `enabled` flag stays authoritative.

**Deferred vs withheld vs certainly-unavailable — three distinct states.**
- **Deferred:** advertising only. The tool stays granted and dispatchable; only the wire list narrows; `tool.search` reveals it. Default is advertised ("a new tool can never go silently unreachable").
- **Withheld:** removed from this run by run authority despite being floor-granted. Surfaced via `tool.search` with `why` + `enable`.
- **Certainly-unavailable:** the host can *prove* the tool will fail this run from facts it already holds. `runOnce` moves it to deferred — still granted, still dispatchable, with `why` + `enable`. Only a proven-`false` fact demotes; `undefined` (host does not know) stays advertised.

**Withheld workspace-process tools (ASK / delegated / routine runs).** Withheld set (`COMMAND_TOOLS`): `shell.exec`, `shell.bg.write`, `terminal.start`, `terminal.write`, `verify.run`, `code.run`. Rule: run authority projects **no** workspace-process tool onto a non-interactive surface in ASK mode unless the host recorded an unattended terminal grant, and a delegated worker runs surface `'autonomous'`. **"The withholding itself is BY DESIGN and stays."** Placing a WORKBENCH cannot change it for a delegated worker; only Full Access for that agent would. An autonomous run keeps workbench's background-shell and browser-test tools while `shell.exec`/`verify.run` are stripped. `enforceRunAuthority` additionally strips shell/verify, live MCP connector tools, and Spotify on autonomous surfaces **regardless of what is placed**. Routine grants are the exception path: a routine *can* be granted the terminal and/or the Commander's MCP connectors for unattended use.

**Monotonic attenuation.** A delegated worker's tools = `resolved ∩ subset`, **never the union**; "the room layout is a hard authority ceiling." Deferred is filtered by the same subset as tools, because an unfiltered copy would let a worker discover — and be told it may call — a tool the gate then denies.

**Full Power — the top of this stack, and the main tension.** Three unrestricted sources, in precedence order: environment `SKYNET_FULL_ACCESS` → station master bypass → agent `approvalMode === 'full'`. Under `unrestrictedHost`, capsummary injects: *"FULL POWER is active: the Commander authorized the whole local computer. StarNet policy must not refuse a host task; only report real unavailable OS, hardware, credential, account, or service prerequisites."* And `execution-profiles.js`: *"Full Power removes StarNet host-path, command, screen, and input restrictions."* This is the one place where a policy layer is instructed *not* to refuse — in direct tension with every gate above it, and its trigger is host-level unrestricted authority, not a per-tool grant. (See C39 in the inventory: DECISIONS 2026-08-14 says Full Power may project real screen/input control, while the runtime pass found `computer.use`/`desktop.open` removed with dispatch stamped explicit deny regardless of Full Access. The resolution lives in unreadable `index.js`.)

**Physical input / real desktop.** `computer.use` / `desktop.open` carry **no capability grant at all** and are *"stripped unconditionally by enforceSyntheticOnly"*. The native driver (`computer-control.js`) is a separate, heavily gated path: only when the StarNet desktop app is present, platform `win32`, arch `x64`, backend selected, env-var lock, CUA driver v0.28.2 pinned by SHA-256 with staged-install verification; status detail states *"Full Power or a paired remote-owner lease is required."* Desktop control is unconditional in the negative on unattended runs.

**Execution profiles (separate axis from approval mode).** `station-gear` (floor is the only grant source; physicalDesktop `lease-required`), `safe-cell` (Docker, workspace-only, `never`), `remote-ssh` (`never`), `trusted-project` (workspace + approved projects, `lease-required`), `this-computer` (host paths except hard floor; `full-power-or-lease`). All except `station-gear` project `capabilityObjects: ['computer','cabinet','workbench']`.

**Orchestrator: lead-only, depth 1.** The `orchestrator` object is conferred only when the run is the lead; a delegated worker never receives it, "so can never summon." Depth is capped at one (the host adds the object only to the watched browser-commanded run), plus per-worker/day/global budget caps and the concurrency ceiling — **host-side enforcement of the depth cap lives in unverified `index.js`/orchestration code.** `team.dispatch`, `team.spawn`, `team.summon`, `routine.create/manage`, `loop.create/manage`, `task.manage`, `team.configure`, `station.build/make_prop/test_line/start_line/control/power` are all `requiresConsent: true`. Routines/loops are gated because they "create or alter future autonomous work."

**Fail posture:** capability/consent/execution gates are fail-closed by design. Background/fire-and-forget seams are fail-open but logged (`failopen.js` `swallow`/`note`: never rethrows, never blocks; throttled `console.warn`, max 64 tags). Availability signals fail open toward the model (unknown facts stay advertised).

**Unverified in this pass (429-blocked, not retried):** `sidecar/consentwait.js` (`makeConsentWait`, timeout, one-shot extension via `POST /api/consent/ack`, once/session/always/deny vocabulary) and `sidecar/inputpolicy.js` in full (`makeRunAuthority`, impact classes beyond `workspace-process`, `ownerTrusted` verification, `masterBypass` wiring). `CONSENT_TIMEOUT_MS` / `CONSENT_ACK_EXTEND_MS` values were not found in any file read. `enforceSyntheticOnly` implementation, orchestrator depth-1 host enforcement, and whether any `paramConstraints` are enforced anywhere are unverified. Consent-broker claims in this report rest on comments in files that were read, and are marked as such where they appear.

### 2.5 Consent broker — what is verified, what is not

**Verified from registry comments (secondary evidence only):** `requiresConsent: true` grants include `code.run`; `fs.write/append/edit/patch`; `web_request`; `browser.attach/click/type/press/dialog/select/drag/upload/tab_close/eval`; `channel.send`; `shell.exec`, `verify.run`, `shell.bg.write`, `terminal.start/write`; `team.dispatch/spawn/summon`, `routine.create/manage`, `task.manage`, `team.configure`, `station.build/make_prop/test_line/start_line/control/power`, `loop.create/manage`; `image_generate`, `voice_generate`, `resolve_timeline_file/control`; all Spotify controls. **No cached grants for execution/exfiltration targets:** an autonomous run can never execute off a cached grant (only an interactive human, or frozen FULL_ACCESS, may approve); `channel.send` "asks every time until the Commander grants it." Session grants exist for dispatch/spawn/summon in ASK mode to stop per-call fatigue; Full Access bypasses. `browser.login` has `requiresConsent: false` because it runs its own two-phase live consent inside the tool.

**Unverified:** the broker itself (`consentwait.js`) — fail-closed/timeout semantics, the one-shot extension, and the once/session/always/deny vocabulary are **not verified against the broker**. The prior inventory's §1.3.6 claims about `makeConsentWait` (fail-closed, no ack → auto-deny at `timeoutMs`, abort/disconnect → instant deny, settles exactly once, one-shot extension via `POST /api/consent/ack` only after the browser rendered the prompt, AFK fail-closes, never indefinite) are carried forward as [PRIOR], not re-verified. **Do not treat the consent broker as established fact in this report beyond the registry comments above.**

### 2.6 Loop guards — `sidecar/loop.js` (rendered as 4,794 lines; while-loop body past L1922 was readable in this pass)

Header invariant (L14): *"GUARDS run before any paid call (cancelled / max_iters / budget)."* Per-iteration order: `signal.aborted` → `end('cancelled')`; `turns >= maxIters` → one grace turn, else `end('max_iters')`; `stopForSpend()`; compute gate (`capCtx.canRun()` false → `end('error', { failureStage: 'compute_gate', failureCode: 'capability_denied' })`); hooks `pre_llm_call` blocked → `end('error')`.

**Defaults are Infinity when missing — a permissive floor, not a ceiling.** `maxIters`: missing/non-finite/≤0 → `Infinity` ("Missing/zero means the Commander did not opt into a turn ceiling"). `maxCostUsd`: missing → `Infinity`. `maxUnpricedTokens`: missing/0/non-finite → `Infinity`. With no limits supplied, a run is uncapped on turns and dollars; only cancellation, loop guards, the breaker, and (if wired) the cross-run budget can stop it. This is the opposite posture from strict finance, and it matters for the redesign: the loop's permissiveness is currently masked by the finance gate's default-deny.

**Grace turn:** default on; exactly one tool-free turn past `maxIters`; calls emitted on it are stripped before persistence, never executed.

**STOP condition:** STOP iff zero tool calls accumulated; `finish_reason` is not trusted alone. `length` finish: partial kept, continuation up to 4, then `done`/`empty`.

**Tool-result pairing — hard invariant.** `assertPaired` throws `tool id pairing violated` on mismatch. Errors/timeouts/denials become `isError` results, never thrown out of the loop. No dispatcher → each call gets an `isError` result, `end('error')`. Duplicate in-turn calls run once. Truncated tool-arg JSON: cut-off values are **refused, not repaired**; structural damage repairs.

**Loop guard (identical failing call):** warn after 3, hard stop after 6 identical (name+args) errored calls; any success of that signature clears it. `limits.loopGuard === false` disables.

**Loop-breaker (`sidecar/loop-breaker.js`, fully read, 422 lines).** Detection, not a quota. Host-declared `o.unattended === true` only; absent/false = interactive. (a) Unknown tools: 3 consecutive all-unknown-tool turns → hard stop on **every** surface. (b) Same-tool failure streak, varying args: warn at 3, hard stop at 8, **unattended only**. (c) No-progress success polling: warn at 3, hard stop at 5, **unattended only**. Defaults: `unknownStrikes:3, sameToolWarnAfter:3, sameToolStopAfter:8, noProgressWarnAfter:3, noProgressStopAfter:5`. `limits.failureBreaker === false` disables all three.

**Failure-recovery ladder.** Tool-failure recovery: `FR_MAX` default 2. Provider-stream ladder: delays `[400,1200,4000,10000,30000,60000]` ms, ~105.6 s total patience; only transient classes retry; output-cap: one lowered retry only; idle stall: max 2 consecutive. Tool retries: only host-registered read-only tools with transient failure, max 1 by default.

**Continuation guard:** default max 2 nudges; exhausted → `end('error', { failureStage: 'completion', failureCode: 'incomplete_work' })`.

**Verify-on-stop / acceptance-on-stop:** `VOS_MAX` default 1; only successful code-mutating calls add to `vosUnverified`; a passing check clears it. Acceptance probe `ACC_MAX` default 1; probe error counts as "no failing checks" (fail-open, must not trap the model). Final verdict remains the host's.

**No-op turn refund:** empty/whitespace or byte-identical-to-prior-assistant turn does not count against the iteration budget; hard floor `REFUND_MAX` default 8 guarantees termination.

**Unpriced-model seatbelt.** A metered model pricing to $0 reconciles every turn at $0, so `maxCostUsd` can never fire. Host passes a token ceiling (`CAPS.maxUnpricedTokens`; Infinity for OAuth/unmetered). Breach → `end('budget', { budgetScope: 'run', unpricedModel, unpricedTokens, unpricedCapTokens })`.

**Cross-run budget governor.** `o.budget` optional; null = ungoverned. `budget.check(spentUsd)` consulted in guards each turn; block → `end('budget', …)`. Fail-closed for chosen caps + unknown history (`spend_history_unavailable` → loop ends `error`, `failureStage: 'budget'`); soft-only (shipped $25/day rail) → proceeds, spend reported unknown.

**Gaps in this pass:** `loop.js` L366–1400, L2072–2900, L3254–3740, L4391–4611 were not read (except `browser.find` hits). The `index.js` wiring — how `o.unattended` / `o.budget` / `limits` are actually supplied — was not read.

### 2.7 Autonomy, E-STOP, halt

**Autonomy posture.** Definition of unattended is host-declared only: `o.unattended === true` is the host's declaration that no Commander is watching live; `inputpolicy.js` treats anything not `interactive` as `autonomous`. Autonomy model (`frontend/app/autonomy.js`, fully read, 298 lines): two axes, initiative `wait → propose → leash → free`, reach `observe → sandbox → reach`; default `propose` + `sandbox`, leash 3/day; `actsUnattended = atLeast(initiative,'leash')`; even `free` caps reach at `sandbox` in presets — free-range must never silently send/publish/spend. Corrupt/partial save degrades per-field to the floor `wait`/`sandbox`/3. `AutonomyStore` (`frontend/app/autonomystore.js`, fully read): the sidecar owns the setting; browser storage is a last-confirmed cache, never permission to overwrite the server; all writes go via `POST /api/autonomy/posture`, read-back validated.

**Unattended grants (`inputpolicy.js`, L0–372 of 757 read).** `GRANTABLE_UNATTENDED = { workbench, connectors }` only. Outside the set is dropped. Unattended `WORKSPACE_PROCESS` requires the `workbench` grant; `EXTERNAL_UNKNOWN` requires a real connector tool + `connectors` grant (fail-closed default for unclassifiable tools). Physical input / visible desktop never granted by this path; requires Full Power or a remote-desktop lease. Master bypass / Full Access are host-minted, never derived from prompt/model text. Grants are per-routine, durable, revocable, never derived from prompt/model/tool output.

**E-STOP / halt (`halt.js`, full, 78 lines).** `killAll` aborts **every** in-flight run in one call (browser runs and messaging-hub runs). Hub runs are marked `superseded = true` **before** aborting, and `halted = true`. Distinction: supersede = a newer message owns the conversation (silence correct); E-STOP = nothing else coming, so silence would be indistinguishable from a crash — `halted` lets the hub tell the chat it was stopped on purpose. **Fail-safe / never-throws:** tolerant of null maps and of an individual abort throwing; "an E-STOP must never itself throw." **No persistence, no latch:** in-memory abort only. No file, no persisted halted flag, no prevention of *new* runs in this file.

**Slack halt (`sidecar/channels/slack-halt.js`, full, 60–62 lines).** File `<workspace>/slack.halt.json`, `{ version:1, halted:boolean }`. `halt()` saves `true`; `resume()` saves `false` only if currently halted; `save()` requires read-back equality. **Fail-closed on corrupt file:** any invalid/unreadable stored state (other than missing) → `halted = true`. Missing file → not halted. **Scope is Slack only, not ship-wide.**

**Slack finance authorization (`sidecar/channels/slack-authorization.js`, full, 47–48 lines).** File `<workspace>/slack-finance-authorization.json`. `authorized()`: missing file → `false`; any other read/parse error → throws *"Slack authorization storage is unavailable or invalid"*; invalid shape → throws. `set(value)`: boolean only, durable write + read-back check. Fail-closed on corruption, fail-`false` on absence. **Note:** `sidecar/slack-finance-authorization.js` does **not** exist at this commit (404); the handler is `channels/slack-authorization.js`.

**No ship-wide persisted E-STOP latch — confirmed again, with one caveat.** `halt.js` is in-memory only; `slack-halt.js` is Slack-only. No ship-wide `*.halt.json` or global latch appeared in any file read. Caveat: `autonomystore.js` references `cronHaltPersisted`, `nightshiftStatePersisted`, and a `resumeHalt` flag on the autonomy-posture API — a possible persisted cron/nightshift halt — but the sidecar handler was **not read**, so this is unconfirmed. This is contradiction C20 in the inventory.

**Autonomy ledger (`autonomy-ledger.js`, full, 238 lines).** Append-only, fsync-backed JSONL of autonomous decisions (fire/skip/defer/act/earn/decline). **Fail-open on missing/corrupt log:** "a broken log must NEVER crash a run." Bounded (list default 200, RAM mirror max 3000 rows). Blocks nothing; telemetry only.

**Aux governor (`auxgovernor.js`, full, 192 lines).** Joint ceiling on governed aux passes per run-end; `DEFAULT_BUDGET = 2`. Priority locked: `reflection > failure-review > study > threadmine > scout > skill-review > skill-curator`. Bad budget input falls back to 2, never silently unlimited; literal well-formed `0` = unlimited/off, only when explicitly written. Pure, no state, never fires anything.

**Cron guard (`cron-guard.js`, full, 477 lines).** Prompt-injection tripwire for scheduled (unattended) routines. `scanRoutinePrompt()` — **hard block** at create/update (strict set: prompt injection, deception/hide, system-prompt override, disregard-rules, `cat ~/.env`/credentials, `authorized_keys`, `sudoers`, `rm -rf /`, credential exfil via curl/wget, invisible/bidi Unicode). `scanAssembled()` — **loose, at fire time**: invisible Unicode is sanitized, never a hard block; only 4 loose patterns when runtime content was loaded. Does **not** scan tool results mid-run (that is `tools/fence.js` + `taint.js`, not read in this pass).

**Captain-seat autonomy gates: not verified.** `test/captain-seat.test.js` returned 404 at this commit. No captain-seat file or gate was found in any file actually read. The prior analysis's seat model rests on `test/bridge-workstations.test.js` [PRIOR], not on a captain-seat gate file.

### 2.8 Channels, Slack clearance, consent, API auth

**Channel inventory.** `sidecar/channels/` listing read — 27 entries, including `adapter.js`, `discord.gateway.js`, `discord.js`, `discord.transport.js`, `hub.js`, `journal-recovery.js`, `matrix.js`, `matrix.transport.js`, `owner-pairing.js`, `prompts.js`, `proxy-fetch.js`, `registry.js`, `relay-admission.js`, `secrets.js`, `signal.js`, `signal.transport.js`, `slack-authorization.js`, `slack-clearance.js`, `slack-halt.js`, `slack.js`, `slack.transport.js`, `sse.js`, `store.js`, `telegram.format.js`, `telegram.js`, `telegram.transport.js`, `webhook-auth.js`. No file named `slackFetch`, `jefferies*`, or `*jefferies*` in that listing. Registry: `telegram` (4096), `discord` (2000), `slack` (4000), `matrix` (4096), `signal` (4096). WhatsApp/Messenger/LINE explicitly stay out (a 127.0.0.1-bound sidecar cannot receive their pushes).

**Generic admission (`adapter.js`, verdict order L486–504).** Exactly: (1) echo → `drop`; (2) bot (`ignoreBots` default ON) → `drop`; (3) `allowedUsers` non-empty and sender not in it → `drop`; (4) DM → `run` (before the owner check; owner check is applied separately in `dispatch`); (5) group not in `allowedChats` → `drop`; (6) group mention: `requireMentionFor` false → `run`; `addressesUs` → `run`; else `observe` if enabled, otherwise `drop`. Three verdicts: `drop` (silence), `run` (real turn), `observe` (filed in transcript, never dispatched). Admission runs before anything is stored, so observing cannot bypass admission. Group discipline: `ignoreBots` default ON ("bot-to-bot is an unbounded spend loop"); `requireMention` default ON, only an explicit `false` turns it off, and a store error reading it keeps the safe default ON; `allowedUsers` narrows, never widens; `observeUnmentioned` default OFF. Fail-closed: owner-admission exception, `requireMention` store hiccup, unclaimed-owner callback, malformed update skipped with offset advanced. Deliberately fail-open (narrow): unknown bot username → group messages run; one failed poll keeps last proven health; `down` only after 2 consecutive failures; 409 conflict self-heals.

**DM owner gate — TOFU vs pairing.** **TOFU (default):** first DM claims ownership; later DMs from a different user are dropped before `onInbound` — before model spend or memory read. **Pairing-code regime (opt-in):** if `ownerAdmission` is supplied, it must return `true` or `{ allow: true }`; on exception, decision is `false` (fail-closed). A preset `ownerUserId` skips the claim. Pairing text (`/pair CODE` or `pair CODE`, shape `XXXXX-XXXXX`) is consumed, not run as an instruction; a repeated `/pair` from the owner is also consumed. Callbacks: with no owner, **no** callback acts; only `owner && callback.userId === owner` calls `onCallback`. Membership events are not admission/owner-gated. Which regime a given channel runs under depends on host wiring in unreadable `index.js` (C22).

**Per-channel normalize.** Slack: non-`message` events, `bot_id`/`subtype`, non-text, missing channel/user → `null`; `chatType: 'im' ? 'dm' : 'group'`; limit 4000; two tokens from one combined secret, split by `xoxb-`/`xapp-` prefix. Telegram: service messages → nothing; forwards flagged as untrusted-content taint. Discord: `author.bot` or non-text → nothing; `guild_id ? 'group' : 'dm'`. Matrix: non-`m.room.message`, own echo, non-`m.text`/`m.notice` → `null`; header comment says every room is treated as a DM surface, but **the `message` object as read sets no `chatType` field** — whether the adapter defaults that to DM was not verified (C24). Signal: DM-only first cut; `groupInfo` → nothing.

**Slack clearance (`sidecar/channels/slack-clearance.js`, 46 lines, read in full).** `authorizeSlackAgent(doc, roster, agentId)`. Single deny value: `{ ok: false, error: 'Slack requires a verified agent with clearance levels 1–4.' }`. **Every failure path returns that deny — fail-closed.** Checks in order: agentId/doc/`doc.qTerminal`/roster present with `roster.get` a function; `parseHierarchy(doc.qTerminal.hierarchy)` must parse; agents list is `doc.agents` if non-empty else `[doc.agent]`; **exactly one** entry with `id === agentId`; `roster.get(id)` exists, doc and live names present and matching after trim; `roleFor`: `id === 'agent'` → `'commander'`, otherwise `canonicalRole(name)`; deny if no role, role is `'commander-q'`, or role is `'commander'` with `id !== 'agent'`; **exactly one** agent maps to that role; hierarchy entry for the role exists with `1 ≤ level ≤ 4`. Success: `{ ok: true, level, role }`. Hierarchy parser (`frontend/app/crew-hierarchy.js`): each line `Name — Clearance Level N`; any bad line fails the whole parse; level 0–99; exactly one level-0 entry, which must canonicalise to `commander-q`; no duplicate names or canonical roles.

**Slack consent via text reply (`hub.js`).** `slackAgentAllowed`: non-Slack → `true`; Slack with no injected `authorizeSlackAgent` → `false`; any exception → `false` (fail-closed). `askSlackConsent`: token `newId()`, must match `/^[A-Za-z0-9_-]{1,64}$/`, map capped at 200; invalid/duplicate/full → immediately deny. Prompt text as read: *"Permission needed: <tool> (<scope>)\n<full args>\n\nReply permission allow <token> or permission deny <token>. Approval applies once. No reply means deny."* Undeliverable or oversize prompt → deny. Telegram contrast: inline-keyboard consent offers `once / session / always / deny`; Slack text consent offers only allow/deny for that token. `requestCommanderApproval`: deny unless **all** hold — channel Slack, not closed, consent wired, request present, `request.agentId === 'agent'`, `runId` present, `signal` with `addEventListener`, `call` and `tool` present, `slackAgentAllowed` true; exactly **one** candidate owner chat (verified, Slack, same agent, `approvals === true`); decision must be exactly `'once'`; re-validated on `isValid()` (not closed, signal not aborted, clearance still true, owner chat still verified). **Silence = deny**, stated in the prompt text itself. **Unverified:** where an incoming `permission allow/deny <token>` reply is parsed and matched — no in-file lookup was found in `hub.js`; the parser must live elsewhere (likely `index.js`/consent plumbing). `qCommsAuthority` (unique active Chief COMMS Officer) returned **no match** in `hub.js` in this pass — not verified as existing in the files read; it may live in `index.js` or another file not examined. Prior analysis cited it in `index.js` [PRIOR].

**Relay ingress (`relay-admission.js`, 99 lines; `webhook-auth.js`, 152 lines).** HMAC-SHA256 over `timestamp.nonce.body`; secret < 32 chars → 503; bad format → 401; stale (default 5 min skew) → 401; replay → 409; store failure → 503. The HMAC proves the body came from the holder of the station-wide secret; it does **not** prove who on the platform wrote the message. Only platform fields are copied; host verdict fields (`directReply`, `observeOnly`) are never copied from the body. A relay can never claim ownership; an unpaired channel admits no relay DM; group requires verdict `'run'`.

**API auth (`apiauth.js`, 183 lines read; `apitickets.js`, 327 lines, read in full).** Threat model: a malicious website driving the agent via `fetch()`/EventSource to the loopback port. Three layers: (1) host pin — `127.0.0.1`, `localhost`, `::1` only (defeats DNS rebinding); (2) origin allow-list — absent Origin allowed at this layer (token still fences), `Origin: null` always rejected, otherwise loopback origin for the station port, Tauri origins, or port-forwarded same-loopback origin; (3) per-launch secret token on every API call as a custom header. `TOKEN_EXEMPT`: `/api/key`, `/api/channels/token` (each guarded by its own per-launch `IPC_TOKEN`), `/api/health`, `/api/spotify/callback`, `/api/connectors/oauth/callback` (CSRF `state` matched against the in-memory pending map). Master token in a query string is refused everywhere (per header comment). **Caveat:** `apiTokenOk` is exported but its definition was **not visible** in the fetched text — the exact header name and the query-refusal implementation are unverified. Tickets (`apitickets.js`): HMAC over `(method, scope, expiry, nonce)` keyed by the per-launch API token; scope is **derived by the verifier from the request itself, never read from the ticket**; per-kind caps server-enforced (`file` GET 5 min reusable; `run` GET 10 min; `view` GET 10 min; `sse` GET 2 min single-use; `save` POST 2 min single-use; `plugin` GET 12 h bound to one plugin id + code digest). Only three `/api/*` shapes accept `?ticket=`: `GET/HEAD /api/file`, `GET /api/channels/events`, `POST /api/save`.

**Slack transport (`slack.transport.js`, 319 lines, read in full).** Socket Mode only, no public webhook; app token (`xapp-…`) opens a WebSocket via `apps.connections.open`; sends are REST `chat.postMessage` with the bot token (`xoxb-…`); both tokens required at construction. Fatal open errors (`invalid_auth`, `token_revoked`, etc.) are remembered and the adapter loop stops for good. **Slack/strict-finance interaction as read:** in `openGateway`'s catch, an error with `e.code === 'strict_finance_blocked'` is marked `.fatal=true` — the only `strict_finance` reference in the file. `send` never throws; returns a normalised `SendResult`.

**Two different Slack approval gates — must not be conflated (C36).** Repo agent-to-agent clearance (`authorizeSlackAgent`) checks a roster *agent*; hub Slack-agent gate (`slackAgentAllowed`) is the same check via injection; human (Q) approval via Slack text (`requestCommanderApproval` + `askSlackConsent`) checks Q replying from the one verified owner DM chat; finance authorisation (`slack-authorization.js`) checks whoever can write the durable boolean file; halt (`slack-halt.js`) checks the stored halt flag. `authorizeSlackAgent` checks **no Slack user, no Q human, and no finance file** — it cannot by itself authorise a report to Slack by Muse, and it is not the Q-level gate.

**Jefferies-tube channel/flow mechanism: not found in the channels code read.** `browser.find` for `Jefferies` in `hub.js` and `adapter.js`: no matches. No `jefferies*` file in the `sidecar/channels/` listing. The closest mechanism is `sse.js`: a Server-Sent-Events fan-out forwarding redacted run-lifecycle events so the live station world can animate them — telemetry/visualisation with structural redaction, not a channel, flow, routing, or Jefferies-tube mechanism. Scope limit: only `hub.js`, `adapter.js`, and the listing were searched; `index.js` and other directories were not searched for "Jefferies" in this pass.

### 2.9 Quest and mission handling — `sidecar/quest-store.js` (955 lines, fully read), `questinject.js` (278, fully read), `questrefresh.js` (L0–757 of 848 read; L758–848 unread), `questsweeps.js` (187, fully read)

**Store.** Single-file durable store `_station.quests.json` under `WORKSPACES`, via `makeDurableJsonStore` (crash-safe fsync + `.bak`, per-key mutex). Quest record: `{ id: 'q:<seq>', title, desc, reward, kind: 'generated'|'work'|'user', createdBy, agentId (nullable = station), contract: { type, key }, steps: [{ key, label, done, note? }], notes, status: 'open'|'done'|'dismissed', attest, declineNote, groundedIn, domain, goalId, milestoneId, completedBy, runId, stalledAt, stalledReason, createdAt, completedAt, dismissedAt }`, plus `executionMode`, `urgency` (`yellow`/`red` only), `disposition`, `dispositionHistory`.

**Contract rule — the most important fact in this section.** `CONTRACT_TYPES = ['prop','run','fact','artifact','attest']` — **five** types, not four. (Correction to the prior inventory's C28, which spoke of "4 mechanical completion types": the store has five, including `run`; whether NEXT.md counts four mechanical plus `run` separately was not re-verified — NEXT.md was not read in this pass.) A quest cannot be minted without a valid contract; mechanical types require a non-empty key; only `attest` may carry key `''`. Contractless records are dropped even on hydration. **"Completion is CONTRACT-OWNED, never a claim."** Steps are progress display only; ticking all steps does **not** complete a quest.

**Caps/guards.** `QUEST_CAP = 300` total (oldest terminal quest evicted first, never an open one); `OPEN_GENERATED_CAP = 3` open `kind:'generated'` quests per agent (+ goal scope); `DENIED_CAP = 500` dismissed-title denylist (dismiss = forever); `MIN_EVIDENCE = 10` chars for attest evidence.

**What completion requires, by type (verified):**
- **Mechanical — `completeByContract(type, key, now)`:** completes *every* open quest whose contract matches. `run` matches `contract.key === key` OR bound `runId === key`; `prop`/`fact`/`artifact` match exact `contract.key === key`. `attest` is **never** completed here.
- **`run` — `bindRun` / `stallRun`:** binds a run to a run-contract quest; a non-`done` run end stamps `stalledAt`/`stalledReason`, **releases** `runId = null`, leaves steps as-is.
- **`attest` — `attest()`:** agent *proposes* only. Rejects mechanical contracts, missing/short (< 10-char) evidence, and a quest already awaiting confirmation. Sets pending `attest` with `confirmed: null`. Never completes.
- **`attest` — `confirmAttest(id, ok, note, now)`:** Commander only. `ok = true` → `attest.confirmed = true`, `status = 'done'`, `completedBy = attest.agentId || agentId`. `ok = false` → attest cleared, `declineNote` stamped, quest **stays open**.
- **`reportCompletion(id, evidence, now)`:** "Owner HTTP surface only. Agent tools still require attest → Commander confirm." Attest-contract only; requires ≥ 10 chars; sets `attest = { source: 'commander', confirmed: true }` and `status = 'done'` directly. The only direct-to-done attest path seen, and it is explicitly owner/Commander, not agent.
- **`tickStep`:** flips a named open step `done`, idempotent. "Progress display only — NEVER completes."
- **`mint`:** rejects invalid contract, unsupported urgency, empty title, denied (dismissed) title, duplicate open title, and > 3 open generated quests per agent+goal.
- **`setNotes`:** open quests only; optimistic-concurrency check against `expectedNotes` (`'quest notes changed; reload before saving'`).
- **`dismiss`:** `status = 'dismissed'` + permanent title denylist.
- **`openForAgent`:** open + actionable quests where `agentId == null` (station-wide) or equals the agent.

**Prompt injection (`questinject.js`).** Header tells the agent: use `quest.update op:"read"` to read a briefing; `op:"start"` binds the ONE named run quest to this run; `op:"progress"` ticks a named step; `op:"attest_complete"` **PROPOSES** a quest done with concrete evidence — "it is NEVER complete until the Commander confirms. Never claim a quest done in prose alone; a mechanical quest completes on its own when the harness proves it." Minting doctrine: at most **one** mint per run, only off a concrete dossier/memory fact, with `groundedIn` citing it, valid contract, honest domain. `completesWhen`: `run` → bound run finishes successfully; `prop` → required capability goes live; `fact` → harness learns it about the Commander; `artifact` → named deliverable exists in workspace; `attest` → agent attests + Commander confirms. Cap `BLOCK_CAP = 2200`. The write half is "the quest.update tool (`tools/builtin/quests.js`)" — **that tool file was not read; unverified.**

**Mechanical sweeps (`questsweeps.js`).** Three sweeps, each re-checking open + own-or-station-wide visibility: `prop` — live vocabulary = placed `objectType`s in the agent's room + resolved `capId` families + resolved tool names + `'compute'` when the gate is open; `fact` — fires from `writeMemoryRecord` (in `sidecar/index.js`, not read); key matches if it is the committed record's id, equals its content, or appears verbatim inside it (`MIN_FACT_KEY = 4`); `artifact` — the caller resolves each key inside the calling agent's fs jail and completes only when the file **exists** on disk.

**Quest refresh (`questrefresh.js`, partial).** V2 generation was passive (agents mint only mid-run); this engine refreshes the slate on a standing cadence, grounded in the Commander's long-term goal ("north star"). Cadence: `REFRESH_EVERY_MS = 24h`; `CAUGHT_UP_GAP_MS = 1h`; `MATERIAL_CHANGE_GAP_MS = 5m`; `MAX_MINTS_PER_CYCLE = 3`. Contract vocabulary for refresh: `['prop','artifact','fact','attest']` — **`run` deliberately absent**, "a refresh has no run to bind." `REWARD` is "the real outcome it unlocks — never points." **No points system was seen in the quest files read** (the prior inventory's LIFE_GOAL scoring — 10 points milestone/quest, 100 points confirmed goal — comes from `docs/LIFE_GOAL_PROGRESSION_2026-09-05.md`, which was **not** re-read in this pass; whether any points/milestone scoring exists anywhere is unverified by the fresh passes).

**Finance-gate intersection in the quest files: none seen.** No `LOCAL_QUEST_OPS`, `routeRefusal`, `assertTool`, finance, budget, or cost reference appears in the lines read. The gate intersects quests only at the tool/route boundary in `strict-finance.js` (§2.1) and in the unread `tools/builtin/quests.js` and `sidecar/index.js`.

**Mission-board store: not verified either way.** No mission-board store, `workstreams.js`, or taskboard code was read in the quest pass. The only store seen is the quest ledger `_station.quests.json`. Absence in the four files read is **not** evidence of absence elsewhere. The revised mission brief's instruction stands: the implementer must first grep the trunk for the existing mission board store, and use the quest/workstream store if it already holds missions.

### 2.10 Seats, hulls, and the world (brief — mostly outside the gate)

- Hulls (`frontend/app/hulls.js`, 218 lines [PRIOR]): Bridge Upper, Promenade Mid (floor `rust`), Engineering Lower (floor `rust`), Jefferies Service (floor `corridor`). `layoutDoc()` requires complete, duplicate-free `roomIds`; `select()` liveHull = bridge OR saved layout exists; inter-hull travel only via `transporter_pad`, not hallways. No Jefferies-tube handoff mechanism in code.
- Seats (`test/bridge-workstations.test.js`, 270 lines [PRIOR], test fixture only): captain-seat model, Q ONLINE/AWAY, stand-in `'agent'`, sitting ≠ working, approval waits take precedence, chair cannot be occupied twice. Not production gate code; do not treat as enforcement.
- The world renders capability: rooms are capability scopes, placed props are real tool grants, conveyor items are real work. The hull/room system constrains *where* tools are granted, not *whether* the finance gate admits them — the two systems are independent, and both must pass for work to happen.

### 2.11 Precedence map (as coded, assembled from the passes)

Highest to lowest, where stated in code:

1. **Prime Directive** — "No individual directive supersedes this Prime Directive" (`qterminal.js` `DEFAULT_DIRECTIVE` [PRIOR]). Human authorization required for reserved decisions; on conflict, refrain and refer.
2. **Full Power / host unrestricted authority** — where active, instructs the model that StarNet policy must not refuse a host task (capsummary). **In tension with (1) and (3):** it is host-level authority, not a directive, and its interaction with the Prime Directive is not resolved in the files read (C39). Its trigger is the launch environment, the station master bypass, or agent `approvalMode: 'full'` — never prompt/model text.
3. **Enforced finance guard** — synchronous pre-dispatch, `independentOfAdviser: true`; ASK/Full Power cannot override it (strict-finance.js default-deny message). Note the tension with (2): Full Power claims policy must not refuse, while the finance gate claims ASK/Full Power cannot override it. Both statements exist in code; the resolution lives in unreadable `index.js`.
4. **F-00 and other Q directives** — advisory context only; "does not grant tool access or override the enforced finance guard."
5. **Role directives** — only the First Officer has a built-in default; all other roles return an empty string unless a directive is saved in the station save (C16).
6. **Capability / run authority / consent / loop guards / budget** — these operate at different enforcement points (per-turn resolution, per-call consent, per-iteration loop checks, per-paid-call budget check) and are not strictly ordered against each other; each can refuse independently. A call must survive **all** of them.

**The practical consequence:** an action can be refused by the finance gate, by registry absence, by run-authority withholding, by consent silence, by a loop guard, by a budget cap, by channel admission, or by Slack clearance — and the error the user sees names whichever gate fired first, which is usually the finance gate because it sits earliest (pre-dispatch).

### 2.12 Fail-open / fail-closed map (summary)

| Mechanism | Fail-closed | Fail-open |
|---|---|---|
| Strict finance, no config | — | Gate off (DISABLED) |
| Strict finance, invalid config | LOCKED, everything denied | — |
| Strict finance, audit unavailable | All `allow()` paths blocked | Safety stops / interrupts unaffected |
| Strict finance, caps reached | — | Caps are reporting-only; no denial |
| Budget, chosen cap + unknown history | Refuses paid dispatch | — |
| Budget, $25 soft rail + unknown history | — | Proceeds, spend unknown |
| Ledger, unknown history | Never $0 headroom | — |
| Cost, unpriced model | — | $0 in ledger (labelled) |
| Credits, unknown/empty balance | Managed run refused | BYOK fall-through |
| Capability, tool absent from registry | Withheld everywhere | — |
| Capability, unknown availability fact | — | Stays advertised |
| Run authority, unclassifiable tool (unattended) | `EXTERNAL_UNKNOWN`, denied | — |
| Consent, no ack / timeout | Auto-deny [PRIOR, broker unread] | — |
| Loop, limits missing | — | Infinity (uncapped turns/dollars) |
| Loop-breaker, interactive runs | Warn-only (b)/(c) | Hard stop only unattended; unknown-tool stops everywhere |
| Halt, corrupt Slack halt file | `halted = true` | — |
| Slack finance auth, missing file | `false` (unauthorized) | — |
| Slack finance auth, invalid file | Throws | — |
| Slack clearance, any failure | Same deny | — |
| API auth, bad host/origin/token | Refused | Absent Origin allowed at origin layer (token still fences) |
| Autonomy ledger, missing/corrupt | — | Empty ledger, run continues |
| Aux governor, bad budget input | Falls back to 2, never unlimited | — |
| Cron guard, strict prompt | Hard block at create/update | Loose scan sanitizes at fire time |
| Autonomy posture, corrupt save | Degrades to `wait` floor | — |
| E-STOP (`halt.js`) | Never throws; aborts all it can | No latch: new runs not prevented |
| Quest, invalid contract / dismissed title | Mint refused; contractless dropped | — |
| Quest, `attest` | Never completes without Commander confirm | Mechanical quests complete on harness proof |

---

## 3. Scope assessment: how much ordinary ship work is refused by default

### 3.1 The default answer is "no"

Under the current system, an agent action must survive all of these to execute:

1. **Registry membership** — the tool must be in `CAP_REGISTRY` for the object placed in the agent's room. Absent = withheld everywhere.
2. **Toolset kill-switch** — the tool's family must not be disabled.
3. **Run authority** — the tool must survive projection onto the run's surface/mode (interactive vs autonomous, ASK vs Full Access). Workspace-process tools are stripped on non-interactive ASK runs.
4. **Finance gate `assertTool`** — the tool must be in `READ_TOOLS`, `COMMANDER_LOCAL_TOOLS`, `COMMANDER_TASK_EDITS`, `LOCAL_QUEST_OPS`, or a safety bypass; the caller must be `host` provenance and (for Commander tools) the Commander; `task.manage remove` additionally needs Slack approval.
5. **Finance gate `assertProvider` / `fetchGuard`** — any model call must be local Ollama, listed model, approved endpoint and path.
6. **Finance gate `routeRefusal`** — any non-GET/HEAD/OPTIONS `/api/` call must be in the 32-entry `LOCAL_POST_ROUTES` or the three explicitly admitted POSTs, and must not match a blocked prefix.
7. **Consent** — if the tool `requiresConsent`, a human must approve (once/session/always per the broker, which is unverified in detail).
8. **Loop guards** — the run must not be cancelled, over `maxIters`, over budget, without compute, or tripping a breaker.
9. **Budget `check()`** — before every paid call, the run/agent/day/global scopes must not be exceeded (with the strict/soft distinction on unknown history).
10. **Channel admission / Slack clearance** — for any Slack-facing action, the agent must be a uniquely-identified, clearance-1–4 roster agent, and the owner chat must be verified with `approvals === true`.

A refusal at any layer looks like a refusal by "the ship." The finance gate is usually blamed because it fires earliest (pre-dispatch) and its error code (`strict_finance_blocked`) is the most visible.

### 3.2 Paid vs local work

- **Local work ($0, Ollama, listed model, read-only tools, admitted routes):** passes the finance gate, but must still survive capability, run authority, consent, loop, and channel gates. A local read-only action in the wrong room, on the wrong surface, or without consent still fails.
- **Paid work (any non-Ollama provider, any unlisted model, any positive-cost adapter without a guaranteed charge bound):** refused outright by `assertProvider`, regardless of caps, budget, or Q's wishes. The $50/day cap never comes into play because the provider never gets admitted. This is the single largest scope fact: **the gate does not limit paid work to $50/day; it prohibits paid work entirely.**
- **Managed-credit work:** the $2 per-run default and the $25/day rail exist in the budget system, but the finance gate's route refusal blocks the `/api/credits` prefix, so the managed-credit path cannot operate while the gate is on (C5, corroborated from the gate side in §2.1; the budget pass could not confirm it from the budget files alone). Managed runs fail closed on unknown balance.
- **Subscription/unmetered work:** excluded from metered sums and from the $25 rail; the unpriced-model seatbelt (`CAPS.maxUnpricedTokens`) is the only control, and it is Infinity for OAuth/unmetered unless the host sets it.

### 3.3 Concrete examples

**Mission completion (Q's reported symptom).** Three layers, all verified:
1. **Tool layer:** `quest.update` with op `attest_complete` **is** admitted for a host-provenance caller. An agent proposing completion passes this layer.
2. **Route layer:** `POST /api/quests/update` is **not** in `LOCAL_POST_ROUTES` and is refused by the generic rule (*"this command is not an approved local-only operation"*). `POST /api/quests/mint` and `/api/quests/notes` are admitted; `PUT` to either is refused. Any completion flow that goes through the HTTP route — rather than the in-process tool — is refused here, under the finance code.
3. **Quest layer:** an `attest` quest completes **only** via Commander `confirmAttest` or the owner-only `reportCompletion` HTTP surface. An agent's `attest_complete` creates a pending proposal, never a completion. And the revised mission brief adds a fourth, policy layer: **no Bridge crew member, including the Commander, can mark a mission complete without Q/human approval**; silence is not approval; an unapproved mission remains open whatever its progress.
   Net: completing a mission requires the tool op, an admitted route (or an in-process path that avoids the refused route), a Commander confirmation, and Q/human approval — and the failure the user sees is labelled strict finance because the route refusal fires with that code. The exact error code and `GET /api/finance/strict` output are still needed to confirm which layer fired in Q's live case, but the route-layer refusal is sufficient to explain the symptom.

**Posting a mission (Slack → board).** Posting is local-only, $0, and must not spend a model turn on idle polling. It passes the finance gate (no spend, no refused route if it uses an admitted path), but it must survive channel admission (owner DM or allowed group with mention), Slack clearance (exactly one verified agent as Commander for Slack-side actions; posting authority inside the ship is separate and must be verified per crew member, not assumed), and the mission brief's format rules (all six fields, else the crew member asks rather than guessing). The brief also requires any new route to follow launch-token/origin rules and to be enumerated by the L8 security sweep.

**Dispatching a worker.** `team.dispatch` passes the finance gate only for the Commander, foreground, unchanged args, no project/workdir/session, not background. It additionally requires the `orchestrator` object (lead only), consent (`requiresConsent: true`), the per-worker/day/global budget caps, and the concurrency ceiling. A delegated worker can never dispatch (depth 1). Under a deny-list this is one of the behaviours Q must decide explicitly (§5, §7 Q6).

**Running a subprocess / shell command.** Refused by `assertProcess` under the finance gate ("possible charges are unbounded"), stripped by run authority on non-interactive ASK runs, and consent-gated (`shell.exec`, `verify.run`, `shell.bg.write`, `terminal.start/write`) even where allowed. Three independent refusals for one action.

**Sending a Slack message.** Admitted only to a verified Slack target with standing local authorization (`slackAuthorized()` exactly `true`), via `chat.postMessage` only, and only after Slack clearance and (for approvals) the once-only text consent. Any other destination, any other Slack endpoint, or a missing authorization file → refused.

**Reading a file / searching.** `fs.list` and `tool.search` are admitted read tools and are freebies on the `computer` object, so they usually pass — but `fs.read` is **not** in `READ_TOOLS` (verified blocked in tests), and `fs.write`/`fs.search` are blocked. An agent can list a directory and search for tools, but cannot read a file's contents through the finance gate's allow-list. (Whether `fs.read` is admitted through another path, e.g. the fs jail, was not verified in the fresh passes.)

**Using a non-Ollama model.** Refused by `assertProvider` before any other check, regardless of whether the model is cheaper, already paid for by subscription, or explicitly requested by Q in a directive. A Q directive cannot authorize it: F-00 is advisory, and the guard outranks directives.

### 3.4 How strict is "strict"? A summary judgement

The sidecar's strictness is **total for anything not explicitly listed, and layered**: roughly a dozen independent gates, most fail-closed, most default-deny, with the finance gate's allow-list as the narrowest chokepoint (17 read tools, 5 Commander local tools, 5 task edits, 5 quest ops, 32 POST routes, 1 provider, 1 endpoint, 2 Slack endpoints). The caps, which look like the strictness, are not enforced at all in the gate. The loop, by contrast, is permissive by default (Infinity turns/dollars when limits are missing) and is currently held in check by the finance gate — removing the finance gate without replacing its spend controls would expose that permissiveness. Any rewrite must therefore replace the spend control at the same time as it opens the tool/route lists (§5.3).

---

## 4. F-00 override design: what "F-00 overrides everything except human intervention" requires

### 4.1 The current state (verified)

- Precedence as coded: **Prime Directive > finance guard > F-00 and other Q directives > role directives.**
- F-00 is stored in `finance-directive.json` + marker `finance-directive.required` (exactly `'F-00\n'`), validated (version 1, exact title, text ≤ 8000 chars, `activatedAt` safe integer > 0).
- F-00 reaches the model only as advisory context: *"Follow this directive alongside applicable safety and authorization controls. This text does not grant tool access or override the enforced finance guard."*
- Activation returns `enforcement: 'existing finance guard remains in force'`.
- Two activation paths exist (C6): direct `POST /api/finance/directive` (explicitly allowed by strict finance) vs q-deployment with COMMS/Slack review (custom directive, approval decision `'once'` + `isValid`, scheduled to next midnight unless expedited). Both end in the same store; the q-deployment path additionally requires Chief COMMS review, Slack owner approval, and a COMMS announcement task. **No code states which path Q should use.**
- The finance guard's decision function does not read F-00 at all: `independentOfAdviser: true`, and the default-deny message states ASK/Full Power cannot override it. There is no hook, flag, or parameter by which a directive of any kind changes a guard verdict.

### 4.2 What "F-00 overrides everything" requires in code

Making F-00 supreme is not a wording change; it is a precedence inversion plus a decision-function change:

1. **A precedence hook in the guard.** Every `assert*` function in `strict-finance.js` (and, in the deny-list redesign, the new guard) must consult the active F-00 *before* applying its own rule, and must yield when F-00 speaks to that action. Concretely: `makeStrictFinance` (or its replacement) receives the finance-directive store; each assertion first evaluates "does the active F-00 admit this action?" and returns allow if so, subject only to the human-intervention exceptions in §4.3.
2. **F-00 as a machine-readable policy, not only prose.** F-00's text is free prose ≤ 8000 chars. For a guard to apply it deterministically, the activation path must also record a structured form: which caps apply (day/week/month/per-run/per-mission), which providers are admitted, which routes/tools are admitted, and any named denials. Options: (a) keep prose as the authority and add a structured annex validated at activation; (b) parse the prose at activation and reject it if it is not parseable (fail-closed at activation, not at run time). Either way, an unparseable F-00 must fail at activation with a clear error, never silently at run time.
3. **Propagation.** F-00's verdict must reach every enforcement point, not just the finance gate: the capability registry (which tools F-00 admits), the route table, the provider admission, the budget scopes, and the Slack exception. A single evaluation point (the guard consulting F-00) is cleaner than scattering F-00 checks across modules; the guard is the natural choke point because it already sits pre-dispatch.
4. **Audit.** Every F-00 override must be recorded in `finance-audit.json` (or its successor) with the F-00 version/activation time, the action admitted, and the surface — so that "F-00 allowed it" is itself auditable. The current audit records allowed/blocked counts and the last 100 entries; the override reason should be a first-class field, not a free-text note.
5. **Activation integrity.** The existing marker/file/validate/read-back discipline is kept: activation writes the marker first, then the file, re-reads, and throws on mismatch. Add: activation records the F-00 version and the activating human, and deactivation is itself a human act (see §4.3).

### 4.3 What "human intervention" must mean — precisely

"Except human intervention" is ambiguous as spoken. For implementation it must mean exactly these, and only these:

1. **Q's explicit approval or denial, live.** A Q approval (Slack text `permission allow <token>`, terminal confirmation, or equivalent) admits the specific action it names; a Q denial refuses it. **A live denial beats a standing F-00.** This is the recency rule: a human decision in the moment outranks standing text, however supreme the text is. Silence is not approval and not denial — it leaves the F-00 verdict in place, subject to the consent timeout's fail-closed behaviour for consent-gated calls.
2. **E-STOP / halt.** A halted ship stays halted. The current system has no ship-wide persisted latch (C20); the redesign must add one (§5.4). F-00 cannot resume a halted ship, cannot disarm a halt, and cannot authorize work while halted. Halt and resume are human acts (or a human-delegated, explicitly recorded act).
3. **Consent refusal.** Where consent is required (external sends, destructive actions, spending beyond an envelope), a refusal — or a timeout with no reply — denies that call. F-00 cannot manufacture consent.
4. **Direct human edits to the ship's state.** Q editing `strict-finance.json`, `finance-directive.json`, the roster, the hierarchy, or the gate code itself is human intervention by definition; those edits take effect as Q wrote them, and F-00 does not reinterpret them.
5. **F-00's own activation and deactivation.** Activating, replacing, or deactivating F-00 requires Q's explicit confirmation. An agent — including one acting under F-00 — cannot activate a new F-00, cannot widen F-00, and cannot deactivate the guard's human-intervention exceptions. **The gate must not be self-modifying through the text it enforces.** This is a deliberate exception to "F-00 overrides everything": F-00 governs the ship's work, not the mechanism that governs F-00.

What "human intervention" does **not** mean: an agent claiming to speak for Q; a Slack message from any sender other than Q; a bot; forwarded text; a directive authored by an agent; a standing approval granted in the past and never revisited (session/always grants, where they exist, are bounded by the consent broker's rules and do not outrank a live denial).

### 4.4 The Prime Directive decision — flagged for Q, not decided here

This is the one decision in the report that must not be made silently:

- **Option A (recommended): Prime Directive stays on top.** Precedence becomes Prime Directive > F-00 > finance guard > other directives > role directives. F-00 overrides the guard, the capability defaults, the routes, and the budget defaults — but it cannot override the Prime Directive's own rules: no individual directive supersedes the Prime Directive; on conflict, refrain and refer; human authorization is required for reserved decisions; the $1,000,000,000 end goal, the Treasurer's cost/risk direction, and the integrity/escalation duties stand. Rationale: the Prime Directive is the ship's constitution and the only rule that says what happens when instructions conflict; demoting it removes the conflict resolver itself. F-00 is a finance-authority directive; its natural scope is finance and the work the guard blocks, not the ship's mission.
- **Option B: F-00 above the Prime Directive.** F-00 becomes the supreme text. This is coherent only if Q intends F-00 to be a new constitution. Risks: F-00 is user-editable prose ≤ 8000 chars activated through a store with a marker file; a mistaken or maliciously influenced F-00 text could silently demote the mission goal, the human-authorization rule, and the escalation duties, with no remaining rule to catch the conflict. If Q chooses this, the activation path must add a conspicuous, explicit confirmation that names the demotion ("this F-00 supersedes the Prime Directive"), and the audit must record it.
- **Option C: merge F-00 into the Prime Directive.** Replace the `prime` directive with a text that includes the F-00 financial authority. This achieves supremacy without two competing supreme texts, but it conflates the mission statement with financial authority and makes future F-00 changes require editing the Prime Directive. Viable, but less clean than Option A.

**Recommendation: Option A.** Q's stated intent — F-00 overriding the gate and the allow-list — is fully served by placing F-00 above the guard and below the Prime Directive. Option B should be chosen only by an explicit, separate Q ruling that names the Prime Directive demotion.

### 4.5 Consequences of F-00 supremacy that must be stated plainly

- **F-00 becomes load-bearing for spend.** If F-00 admits a paid provider, spend is bounded only by the caps F-00 states (or the defaults in §5.3) and the ledger/audit. A missing or empty F-00 must fail closed to the deny-list defaults, never to unlimited spend.
- **F-00 text is now security-relevant.** Because F-00 will change guard verdicts, its activation path needs the same care as a code change: exact-title validation (already present), structured annex validation (new), human confirmation (already present on the direct path; the q-deployment path adds COMMS/Slack review), and an audit trail (new). Prompt-injection into F-00's text — e.g. a pasted block that purports to widen authority — must be treated as an attack surface, and the activation validator should reject directive text containing instruction-override patterns (the cron guard's strict pattern set is a starting point).
- **The Treasurer question sharpens.** If F-00 is supreme and the Treasurer is the authority for costs/risk, who writes F-00? Today F-00 activation is a Q act. Under supremacy, the Treasurer role (currently a hierarchy entry with a read-only status tool and no agent — see §2.3) either gains a defined part in drafting or approving F-00, or Q retains sole authorship and the Treasurer remains advisory. Q must decide (§7 Q5).

---

## 5. Recommended redesign: allow-list → deny-list

### 5.1 Design principles

1. **Default allow, explicit deny.** Any action not on the deny-list is admitted, subject to spend ceilings and human intervention. The burden of proof inverts: the ship must justify a refusal by naming a deny-list entry, not by the absence of an allow-list entry.
2. **Spend is bounded by ceilings, not by admission.** Providers, tools, and routes are admitted; dollars are capped. A cap being reached ends the run (soft, resumable by the Commander/Q), it does not reclassify the action as forbidden.
3. **Human intervention is the only override to the deny-list — and the deny-list is the only override to F-00.** F-00 admits; the deny-list refuses; a live human decision beats both.
4. **Keep the truth machinery.** Ledger, audit, cost accounting, and the autonomy ledger are retained unchanged. They are what make a permissive ship auditable instead of merely unguarded.
5. **Keep the capability model as a catalog, not a gate.** `CAP_REGISTRY` remains the map of which objects grant which tools (the room = scope model is load-bearing for the Promenade/factory design), but registry absence stops meaning "withheld everywhere" for known tools; it means "no grant from this room" — and the deny-list, not the registry, decides refusal. Unknown tools (not in any registry, not in any tool module) are still denied, as a deny-list entry ("unknown tool"), because a tool the ship cannot name cannot be audited.
6. **Fail closed only where the failure mode is money, secrets, destruction, or physical effect.** Everything else fails open with logging.

### 5.2 The proposed deny-list (what stays blocked)

| # | Denied class | What is refused | Justification | Fail posture |
|---|---|---|---|---|
| D1 | Unbounded spend | Any paid adapter/model call with no guaranteed charge bound; any call whose cost cannot be computed or bounded before dispatch (unpriced model with no token ceiling) | The original purpose of strict finance; without a bound, a runaway is a billing event, not a bug | Fail-closed; the unpriced seatbelt (`CAPS.maxUnpricedTokens`) is retained and given a finite default (Q to set; see §7 Q8) |
| D2 | Spend beyond a stated ceiling | Any paid call that would take a scope (run/agent/day/week/month/global, or a mission's `maxCostUsd` envelope) past its cap | Ceilings are the spend control in a deny-list world; they must be enforced, not merely reported | Soft stop (run ends `budget`, resumable by Commander/Q with a recorded override); strict (fail-closed) when spend history is unknown and the cap was chosen by Q — retained from `budget.js` |
| D3 | Credential and secret exfiltration | Reading `.env`, `credentials*`, `*secret*`, `*.pem`, `*.key`, `~/.ssh/`, `~/.aws/`, `~/.gnupg/`, `~/.netrc`; `authorized_keys`, `sudoers`, `rm -rf /`; curl/wget exfiltration of secret variables; invisible/bidi Unicode in routine prompts | Secrets are the one irreversible loss; the cron guard's strict patterns already encode this and are kept verbatim | Fail-closed, hard block at creation for routines; refusal at run time otherwise |
| D4 | Destructive action without approval | Deleting files outside the fs jail; `task.manage remove` without Commander + Q (Slack) approval; dropping/dismissing a quest title (permanent denylist) without Commander confirmation; irreversible external deletion | Destruction cannot be undone by a refund or a resume; the existing `task.manage remove` rule is kept, not loosened | Fail-closed; approval is per-action, once-only |
| D5 | Real desktop / physical input without a lease | `computer.use`, `desktop.open`, any Win32 input, any physical effect, unless Full Power is active or a host-minted one-shot runId+callId lease (or a paired remote-owner lease) exists | Physical effect on Q's own computer is the highest-impact action class; the current unconditional denial is kept, with the C39 Full Power tension resolved by Q's ruling (§7 Q7) | Fail-closed; `enforceSyntheticOnly` retained |
| D6 | Prompt-injection in routine prompts | The cron guard's strict pattern set at routine create/update (injection, deception/hide, system-prompt override, disregard-rules, secret reads, ssh backdoor, sudoers, destructive `rm`, exfil, invisible Unicode) | Unattended routines run without a human watching; a poisoned routine is a standing compromise | Hard block at create/update; loose sanitize at fire time (retained) |
| D7 | Self-modification of the gate | Any attempt — by an agent, a directive, or F-00 text — to change the deny-list, the guard code, the F-00 activation store, the audit store, or the human-intervention exceptions, except by Q's direct human act | A guard that can be rewritten by the text it enforces is not a guard; this is the necessary exception to "F-00 overrides everything" (§4.3 item 5) | Fail-closed; the attempt is refused and audited |
| D8 | Unknown tools and unclassifiable external calls | A tool not in any registry or tool module; an external call whose impact class is `EXTERNAL_UNKNOWN` with no connector grant (retained from `inputpolicy.js`) | Unnameable = unauditable; the fail-closed default for unclassifiable tools is kept | Fail-closed |

**What is deliberately NOT on the deny-list** (and therefore becomes allowed): all read tools (`fs.read` included); all `quest.update` ops including completion paths (subject to §5.5); all `/api/quests/*` routes; subprocesses inside the fs jail with a bounded cost; non-Ollama providers that supply a guaranteed charge bound; browser/desktop/computer routes that are synthetic (headless CDP) rather than physical; `team.dispatch` by the lead within depth 1 (retained as a structural rule, not a finance rule — see §5.5); channel sends to admitted targets (consent still applies for external sends, §5.4).

### 5.3 How spend is still bounded

- **Caps become enforced ceilings.** The $50/day, $500/week, $1,000/month POLICY figures are moved from reporting-only in `status()` into the budget enforcement path: `budget.check()` evaluates day/week/month scopes (week/month scopes do not currently exist in the budget system — C18 — so they must be added). Defaults: retain $50/$500/$1,000 as the shipped defaults **unless Q sets different values** (§7 Q2); the $25/day soft rail is retained as the backstop for the case where no stricter cap is set, or removed if Q prefers a single cap set — Q to decide (§7 Q2). Caps are soft in the existing sense: hitting one ends the run with reason `'budget'` and the Commander/Q resumes with a recorded session override. A chosen cap with unknown spend history still fails closed (`spend_history_unavailable`).
- **Per-mission envelopes.** A mission's `Budget` field becomes a `maxCostUsd` envelope enforced by the loop for that mission's runs (the revised mission brief already defines the field; the enforcement is new). Posting a mission does not reserve or spend money; running it spends against the envelope.
- **Per-run ceiling.** The loop's `maxCostUsd` is retained; the redesign adds a **finite shipped default** (currently Infinity when missing) so that a run with no explicit limit is bounded. Proposed default: the managed $2 per-run default for managed-credit runs (already exists) and a Q-set default for BYOK runs (§7 Q8). `maxIters` likewise gains a finite shipped default (Q to set; the loop-breaker remains the backstop).
- **Managed credits.** The `/api/credits` route prefix is removed from the blocked set, so the $2 managed per-run default can operate (resolving C5). The credits adapter's own fail-closed behaviour (unknown balance → refuse) is retained.
- **Ledger, cost, audit retained unchanged.** Append-only ledger with Commander-only settlement; provider-cost-wins accounting with unpriced labelling; finance audit with allowed/blocked counts and the last 100 entries, plus a new `f00Override` reason field (§4.2 item 4). The audit is the record that makes the permissive ship defensible.

### 5.4 How human intervention stays supreme

- **Approval:** the existing Slack text consent (`permission allow <token>`, once-only, silence = deny) and the terminal confirmation paths are retained for consent-gated calls (external sends, destructive actions, spend beyond an envelope). F-00 cannot manufacture consent.
- **E-STOP / halt:** a **new ship-wide persisted halt latch** is added (closing C20): a durable file (e.g. `<workspace>/ship.halt.json`, `{ version: 1, halted, haltedBy, haltedAt, reason }`) plus a latch module mirroring `slack-halt.js` (corrupt file → halted, fail-closed; `resume()` only writes when halted). The latch is consulted by the loop guard and by `killAll`'s caller before starting any new run, and by the channel hub before dispatch. Halt and resume are human acts; F-00 cannot resume a halted ship.
- **Direct edits:** Q editing the directive/gate/roster files directly is human intervention by definition and takes effect as written.
- **F-00 activation/deactivation:** human-only, with the existing marker/file/read-back discipline plus a recorded activator and version (§4.2).
- **The Prime Directive (Option A):** remains above F-00; its conflict rule (refrain and refer) remains the resolver of last resort.

### 5.5 How the Slack exception, quest/mission completion, and the Treasurer role fit

- **Slack exception:** retained, but re-framed. Slack is no longer "the sole network exception to local-only" — under a deny-list there is no local-only mode to except from. Instead, Slack (and each other channel) is admitted by default subject to: channel admission (owner/allowed-chat/mention rules), Slack clearance for agent actions, the consent broker for sends, and the deny-list (D3 exfiltration, D4 destruction). The `slackAuthorized()` standing-authorization requirement is retained for finance actions, and the `slack-finance-authorization.json` store is retained. The two Slack approval gates (repo clearance vs Q-level approval) remain distinct (C36) and must not be conflated in the rewrite.
- **Quest/mission completion:** the route refusal that blocks `POST /api/quests/update` is removed (the route is admitted). The quest store's own completion rules are **retained unchanged**: completion is contract-owned; `attest` completes only via Commander `confirmAttest` or the owner-only `reportCompletion`; `tickStep` never completes; mechanical quests complete on harness proof. The mission brief's Q/human-approval requirement for completion is **retained unchanged** — it is a human-intervention rule, not a finance rule, and the deny-list redesign must not weaken it. Net effect: the finance label disappears from completion failures; a completion that is refused will now name the real reason (missing Commander confirmation, missing Q approval, or an unmet contract), not `strict_finance_blocked`.
- **Treasurer role:** two coherent options, Q to decide (§7 Q5). (a) **Treasurer as F-00 steward:** a Treasurer agent (new; none exists today) drafts F-00 and proposes cap changes, Q activates them; `treasury.status` gains a write-adjacent proposal path but still no unilateral spend authority. (b) **Treasurer remains read-only:** Q alone authors and activates F-00; the Treasurer role remains a hierarchy entry and a read-only status tool, and financial approval/denial continues to be referred to Q. Either way, no agent — Treasurer included — can override the guard or the deny-list; only Q can.

### 5.6 What the redesign deliberately does not change

- The capability model (rooms = scopes, props = grants, per-turn resolution, monotonic attenuation, toolset kill-switches, deferred vs withheld). These are not finance strictness; they are the ship's architecture, and the Promenade/factory design depends on them.
- The loop guards (turn/cost ceilings, breaker, pairing invariant, grace turn, verify-on-stop). These are runaway protection, not spend policy.
- The cron guard's strict patterns, the API auth layers, the relay HMAC rules, and the channel admission verdicts. These are security, not finance.
- The Q-deployment state machine, except for the single-path decision for F-00 (C6) and the precedence change in §4.
- The audit/ledger/cost/credits machinery (§5.3).

---

## 6. Implementation plan for Copilot

### 6.1 File-by-file changes

| File | Action | Change |
|---|---|---|
| `sidecar/strict-finance.js` (722 lines) | **Rewrite** (keep filename for the first migration, rename in a later step if Q prefers) | Invert the default: replace `assertTool`'s default-deny with default-allow subject to the deny-list (§5.2); replace `routeRefusal`'s blocked-prefix + 32-route allow-list with a denied-prefix list (D1–D8 classes) and default-allow; replace `assertProvider`'s Ollama-only rule with bounded-admission (any provider supplying a guaranteed charge bound, model listed or priced); keep `assertProcess` only for subprocesses outside the jail or without a bound (D1/D3); keep the Slack authorization checks but re-frame them as channel admission; add the F-00 precedence hook (§4.2) at the top of every `assert*`; move cap enforcement out of reporting-only `status()` into the budget path (§5.3); keep `status()` shape and add `mode: 'deny-list'`, `f00Active`, and `denyListVersion` fields. |
| `sidecar/finance-directive.js` (86 lines) | **Rewrite (small)** | Add a structured annex to F-00 (caps, admitted providers, named denials) validated at activation; change `financeDirectiveContext()` wording to remove "does not grant tool access or override the enforced finance guard" and state the new precedence (Option A: Prime Directive > F-00 > guard); record activator and version on activation; add a `deactivate()` human-only path. |
| `sidecar/finance-audit.js` (87 lines) | **Extend** | Add an `f00Override` reason/field to entries; keep counts, retention 100, and the fail-closed `record()` contract. |
| `sidecar/deny-list.js` | **New file** | The deny-list itself (D1–D8) as data + a `denied(action)` evaluator, with versioning and a Q-editable store. Keeping it as data (not code) lets Q change denials without a code deploy; changing it still requires a human act (D7). |
| `sidecar/ship-halt.js` + `<workspace>/ship.halt.json` | **New files** | Ship-wide persisted halt latch (§5.4), mirroring `slack-halt.js` (corrupt → halted). Wire it into the loop guard (no new runs while halted) and the channel hub (no dispatch while halted). |
| `sidecar/index.js` (~26,667 lines) | **Rewire (small, surgical)** | Replace `attachFinancialGuard` with the new guard's attach function; wire the F-00 store into the guard at boot; wire the ship-halt latch into run start and hub dispatch; add `GET /api/finance/strict` fields for the new mode. **Do not rework `index.js` wholesale.** Note: this file returns a stub on GitHub; Copilot must work from a local checkout and grep before editing. |
| `sidecar/budget.js` (406 lines) | **Extend** | Add week/month scopes (C18); evaluate the POLICY caps ($50/$500/$1,000 or Q-set values) as enforced ceilings; keep the strict/soft distinction and the resume path. |
| `sidecar/budgetcaps.js` (308 lines) | **Extend** | Add week/month keys; keep precedence (persisted override wins; 0 = off) and `CAP_MAX`. |
| `sidecar/ledger.js`, `cost.js`, `credits.js` | **Keep** | No changes, except: the `/api/credits` prefix is removed from the gate's blocked set so managed credits can operate (C5 resolved). |
| `sidecar/capability/*`, `capGate.js`, `withheld.js` | **Keep** | No changes in the first migration. Registry membership remains a grant mechanism; the finance gate stops being a second, narrower allow-list on top of it. Revisit in a later step whether registry absence should still withhold for known tools. |
| `sidecar/loop.js` (4,794 lines rendered) | **Keep, with defaults** | No guard logic changes. Add finite shipped defaults for `maxCostUsd` and `maxIters` (values per §7 Q8). Keep the breaker, pairing invariant, grace turn, and seatbelt. |
| `sidecar/consentwait.js`, `inputpolicy.js` | **Keep, then narrow** | No changes in the first migration. In a later step, narrow the `requiresConsent` set to external sends, destructive actions, and spend beyond an envelope, and re-verify the broker (it was 429-blocked in this analysis). |
| `sidecar/channels/*`, `apiauth.js`, `apitickets.js`, `cron-guard.js`, `halt.js`, `autonomy-ledger.js`, `auxgovernor.js` | **Keep** | No changes. These are security/safety, not finance strictness. |
| `sidecar/q-deployments.js`, `frontend/app/qterminal.js` | **Small edits** | Single F-00 activation path (C6, Q to choose — §7 Q4); `promptClause()` updated to state the new precedence; `financeDirectiveContext` wording (see above). |
| `sidecar/quest-store.js`, `questinject.js`, `questrefresh.js`, `questsweeps.js`, `tools/builtin/quests.js` | **Keep** | No changes. Completion stays contract-owned and Commander/Q-gated (§5.5). |
| `test/strict-finance.test.js` (832 lines) | **Rewrite as `test/spend-guard.test.js`, keep the old file until the flip** | Invert the assertions: default-allow cases pass; each deny-list class (D1–D8) is refused with a named code (not `strict_finance_blocked` for non-finance refusals — a new code per class, e.g. `deny_list_blocked:<class>`); F-00 override cases pass; human-intervention cases (denial, halt, consent refusal) refuse despite F-00; caps enforced; audit records overrides. Keep the old test file green against the old gate behind the flag until the flip. |
| Other tests | **Update where they assert the old gate** | Grep the test tree for `strict_finance_blocked`, `LOCAL_POST_ROUTES`, `LOCAL_QUEST_OPS`, and `attachFinancialGuard` before editing; update only the assertions that encode the old allow-list. `test:fast` and `test:http` must be green on the new gate before the flip; `qa:ready` is candidate-bound and must be re-earned on the flip candidate. |

### 6.2 What to delete vs rewrite vs keep

- **Delete:** nothing in the first migration. The old allow-list logic is kept behind a mode flag until the deny-list is proven (see §6.3). Deleting code before its replacement is proven is how a ship loses a working gate with nothing in its place.
- **Rewrite:** `strict-finance.js` (decision function), `finance-directive.js` (annex + wording), `test/strict-finance.test.js` (as a new test file).
- **Extend:** `budget.js`, `budgetcaps.js`, `finance-audit.js`, `q-deployments.js`, `qterminal.js` (wording only).
- **New:** `sidecar/deny-list.js`, `sidecar/ship-halt.js` + `ship.halt.json`.
- **Keep:** everything else listed in §6.1.

### 6.3 Migration and rollback

1. **Flag.** Add a mode flag (e.g. workspace `finance-mode.json` or an env variable; Q to choose the mechanism — §7 Q9) with values `allow-list` (current, default) and `deny-list`. The flag is read at boot; changing it is a human act.
2. **Shadow mode.** Run the deny-list evaluator in log-only mode alongside the allow-list gate: for every action, record what the deny-list *would* have decided, without changing the verdict. Run shadow mode for at least one full week of normal ship operation (or a Q-set period), then review the log: every action the deny-list would have allowed that the allow-list refused is the strictness being removed; every action the deny-list would have refused that the allow-list allowed is a new risk to review.
3. **Flip.** Only on Q's explicit approval after reviewing the shadow log, flip the flag to `deny-list`. The old gate stays in the codebase behind the flag.
4. **Rollback.** Flip the flag back to `allow-list`. No code deploy is needed to roll back. Keep the flag and the old gate for at least one release cycle after the flip; remove them only on a later Q decision.
5. **Canary.** If the ship supports it, flip the flag for a single agent/room first (e.g. one factory room) before flipping ship-wide.

### 6.4 Acceptance tests (for the new gate)

1. A local Ollama read-only action passes; a non-Ollama provider with a guaranteed bound passes; a provider with no bound is refused with code `deny_list_blocked:D1`.
2. A paid call that would exceed the day cap ends the run with reason `'budget'`; the Commander/Q resumes with a recorded override; the run continues.
3. `POST /api/quests/update` with op `attest_complete` passes the route layer; an `attest` quest still does not complete without Commander confirmation; a completion attempt without Q approval leaves the mission open and names the missing approval (not a finance code).
4. `fs.read` passes; reading `.env` is refused with code `deny_list_blocked:D3`.
5. A subprocess inside the fs jail with a bounded cost passes; a subprocess outside the jail is refused.
6. An active F-00 admitting a provider causes that provider to pass; the same action with F-00 deactivated is refused under D1.
7. With F-00 active, a live Q denial still refuses the action; a halted ship refuses new runs despite F-00; a consent refusal refuses despite F-00.
8. An attempt to change the deny-list via a directive or F-00 text is refused and audited (D7).
9. The audit records an F-00 override with the F-00 version and the action admitted.
10. `test:fast` green and `test:http` green on the flip candidate; the old test file green behind the flag.
11. Rollback: flipping the flag back to `allow-list` restores the old verdicts (spot-check the mission-completion refusal returns).
12. Shadow log review: the shadow log shows no spend beyond caps and no D1–D8 refusal that Q did not intend.

### 6.5 Risks

- **Spend runaway during the transition.** The loop's Infinity defaults are currently masked by the finance gate. Mitigation: set finite `maxCostUsd`/`maxIters` defaults (§6.1) *before* the flip, and enforce caps in the budget path (§5.3). Do not flip with Infinity defaults in place.
- **F-00 text as an attack surface.** F-00 will change guard verdicts, so its activation path must validate the structured annex and reject instruction-override patterns. Mitigation: §4.2 items 2 and 5.
- **Misattributed refusals during shadow mode.** Two gates running at once can confuse diagnosis. Mitigation: shadow decisions are logged with a distinct marker and never change verdicts.
- **The `index.js` stub.** All boot wiring must be done from a local checkout; the wiring claims in the prior analyses are unverified by fresh crawls. Mitigation: Copilot greps the local trunk before editing (per the standing rule) and records the actual call sites in the work log.
- **Unverified subsystems.** The consent broker, `inputpolicy.js` in full, the `qCommsAuthority` location, the treasury path, and the `index.js` wiring were not re-verified (§7). Mitigation: do not change those subsystems in the first migration; verify them before any later step that touches them.
- **Test suite size.** ~409 test files; `test:fast` and `test:http` are candidate-bound. Mitigation: run the gates on the flip candidate and re-earn `qa:ready`; do not claim done without live proof.
- **Q's own expectations.** The mission brief's completion rule and the Prime Directive's human-authorization rule will still refuse some actions after the rewrite. Mitigation: state plainly in the flip announcement which refusals remain and why (they are human-intervention rules, not finance rules).

---

## 7. Open questions for Q (numbered) and what cannot be verified

### 7.1 Questions for Q

- **Q1 — Prime Directive rank (decision).** Does F-00 sit below the Prime Directive (Option A, recommended), above it (Option B), or merged into it (Option C)? See §4.4. No work on the precedence hook should start until this is ruled.
- **Q2 — Cap values.** Retain $50/day, $500/week, $1,000/month as the enforced ceilings, or set different values? Keep the $25/day soft rail as a backstop, or remove it in favour of a single cap set? Who may change caps — Q only, or the Treasurer by proposal?
- **Q3 — Deny-list membership.** Is the proposed list (D1–D8) right? In particular: should subprocesses inside the jail be allowed (proposed: yes, bounded)? Should `team.dispatch` by non-Commander leads be allowed (proposed: lead-only depth 1 retained)? Should any currently blocked route stay blocked for a non-finance reason?
- **Q4 — Single F-00 activation path.** Direct `POST /api/finance/directive` or q-deployment with COMMS/Slack review (C6)? Which path is canonical, and is the other path disabled or kept?
- **Q5 — Treasurer role.** Option (a) Treasurer as F-00 steward (drafts/proposes, Q activates) or option (b) Treasurer remains read-only and Q alone authors F-00? If (a), is a Treasurer agent to be created, and what is its roster entry?
- **Q6 — Dispatch and delegation under the deny-list.** Keep lead-only depth 1, or widen dispatch? Keep the per-worker/day/global caps and the concurrency ceiling (currently `MAX_CONCURRENT_AGENTS` default 10, unverified value)?
- **Q7 — Full Power vs physical input (C39).** DECISIONS 2026-08-14 says Full Power may project real screen/input control; the runtime denies `computer.use`/`desktop.open` regardless of Full Access. Which is correct for USS Theseus? This decides D5's exception.
- **Q8 — Finite defaults.** What finite shipped defaults for `maxCostUsd` and `maxIters` (and for the unpriced token ceiling `CAPS.maxUnpricedTokens`)? Proposed starting points: per-run $2 managed default retained; BYOK per-run default to be set by Q; `maxIters` default to be set by Q.
- **Q9 — Migration flag mechanism.** Workspace file (`finance-mode.json`) or environment variable? Shadow-mode duration: one week, or a different period? Canary room first, or ship-wide flip?
- **Q10 — Delete or keep the old gate?** After the flip is proven, remove the allow-list code and its tests, or keep them behind the flag indefinitely? (Recommendation: keep for one release cycle, then remove on a later Q decision.)
- **Q11 — Crew-count and Commander-identity rulings (C8/C9).** Reconcile 10 vs 11 vs 12 crew and the two-Commander collision before the rewrite touches Slack clearance or `COMMANDER_LOCAL_TOOLS` — the rewrite should not bake in an unresolved identity.
- **Q12 — Scope of this rewrite.** Is the deny-list conversion limited to the finance gate, or should it also convert the capability registry's "absent = withheld" rule and the run-authority withholding in a later step? (Recommendation: finance gate first; capability later, if at all.)

### 7.2 What cannot be verified from the repo alone

These live in Q's station save, workspace files, or host wiring — not in the public repo — and no inventory of them is possible from GitHub pages alone:

1. **Station save `doc.qTerminal`** — Q's actual directive titles and texts (all A-## / F-## / custom directives). The repo holds only built-in defaults. F-00's actual text is unknown; the redesign's structured annex cannot be drafted from the real F-00 until Q provides it.
2. **Station save `doc.agents` / roster** — actual Bridge agent assignments. Reconciles C8/C9; Slack clearance requires exactly one agent per id/role.
3. **Workspace `strict-finance.json`** — absent → gate off; invalid → LOCKED. Whether the gate is even on in Q's terminal is unknown without it.
4. **Workspace `finance-directive.json` + marker** — whether F-00 is activated, and by which path (C6).
5. **Workspace `q-directive-deployments.json`** — live deployment states.
6. **Workspace `finance-audit.json`** — the only record of what the finance gate actually did; needed to confirm which layer fired on Q's mission-completion blocks.
7. **Slack state files** — `slack.halt.json`, `slack-finance-authorization.json`.
8. **Host wiring in `sidecar/index.js`** — stub only on GitHub (26,667 lines, 1.92 MB, no body). `MAX_CONCURRENT_AGENTS`, CAPS values, `CONSENT_TIMEOUT_MS` / `CONSENT_ACK_EXTEND_MS`, Slack wiring, channel auto-start, TOFU vs pairing per channel, `qCommsAuthority` location, `attachFinancialGuard` call site, `GET /api/finance/strict` handler.
9. **`sidecar/loop.js` gaps** — L366–1400, L2072–2900, L3254–3740, L4391–4611 not read in the fresh pass.
10. **`sidecar/consentwait.js` and `sidecar/inputpolicy.js` (full)** — 429-blocked in the fresh passes; the consent broker and run-authority internals are unverified beyond registry comments.
11. **Treasury path** — `tools/builtin/treasury.js` 404s at the basis commit; the prior treasury claims are unverified and the correct path is unlocated.
12. **`sidecar/questrefresh.js` L758–848** — unread (429 stop); `tools/builtin/quests.js` — unread; `docs/NEXT.md`, `docs/LIFE_GOAL_PROGRESSION_2026-09-05.md`, `docs/CONVEYOR_PIPELINE_PLAN.md`, `docs/HANDOFF_ROOMS_2026-09-04.md` — not re-read in the quest pass.
13. **Live gate state** — the exact error text/code for Q's blocked mission completions and the output of `GET /api/finance/strict` (GUARDING / LOCKED / DEGRADED / DISABLED). Still outstanding.
14. **Q's rulings on C1–C40** — the inventory cannot resolve them; each needs an owner ruling. Most relevant here: C1 ($50 vs $25), C5 (credits route vs $2 default), C6 (F-00 paths), C7 (Treasurer), C8/C9 (Commander/crew counts), C18 (week/month scopes), C19 (loops vs Q-terminal authority), C20 (E-STOP latch), C22 (TOFU vs pairing), C23 (permissive autonomy defaults), C39 (Full Power vs physical input).

### 7.3 Verification limits (state plainly)

- Read-only via `browser.open` on GitHub pages only. No clone, checkout, build, test, run, import, load, or source of code. Nothing in this analysis was executed.
- `sidecar/index.js` returned a stub only; `browser.find` on it returned no matches. All `index.js`-only values are **not verified** here.
- Two passes hit browser-service 429 rate limits and stopped without retrying, per the runtime's hard-stop rule: the quest pass (after 4 files) and the capability pass (`consentwait.js`, `inputpolicy.js`). The budget pass also hit a 429 on follow-up directory listings.
- Line counts differ slightly between the earlier crawls and the fresh reads (see the header note). Where counts differ, the fresh count is reported and the difference is flagged rather than silently corrected.
- The channels pass read the branch pages without confirming the basis commit from the pages it read; its line numbers should be re-checked against the commit before being relied on for edits.
- Counts (test-gate totals, crew counts, quest caps) are dated snapshots.
- This analysis was **not** shared to Slack. It is returned for Q's review and decisions (Q1–Q12) before any implementation begins.

---

## Appendix A. Sources consulted

- `~/workspace/uss-theseus-bridge-analysis.md` — Bridge/directive/strict-finance analysis, 2026-12-03 (branch `feat/harness-backend`, commit `01caef26a381a166a03c6939ba16e42253a6b98b`).
- `~/workspace/uss-theseus-rules-inventory.md` — Full rules inventory, 2026-12-03, contradictions C1–C40.
- `~/workspace/uss-theseus-slack-mission-integration-brief.md` — Revised Slack-to-mission-board integration brief (mission completion requires Q/human approval).
- Fresh read-only crawls, 2026-12-03 ~22:14–22:17 UTC, six parallel passes: finance gate (`strict-finance.js` 722, `finance-directive.js` 86, `finance-audit.js` 87, `test/strict-finance.test.js` 832); quest/mission (`quest-store.js` 955, `questinject.js` 278, `questrefresh.js` partial, `questsweeps.js` 187); loop/autonomy/E-STOP (`loop.js` rendered 4,794, `loop-breaker.js` 422, `halt.js` 78, `slack-halt.js` 60–62, `autonomy-ledger.js` 238, `auxgovernor.js` 192, `cron-guard.js` 477, `inputpolicy.js` partial, `autonomy.js` 298, `autonomystore.js` 161); budget/ledger/credits (`budgetcaps.js` 308, `budget.js` 406, `ledger.js` 364, `cost.js` 198, `credits.js` 740); capability/leash/consent (`capability/registry.js` 761, `resolve.js` 121, `toolsets.js` 151, `effective-toolsets.js` 176, `capsummary.js` 259, `office.js` 184, `capGate.js` 91, `withheld.js` 117, `failopen.js` 119, `computer-control.js` 272, `execution-profiles.js` 176); channels/Slack/API auth (`channels/` listing 27 entries, `adapter.js`, `hub.js`, `slack-clearance.js` 46, `slack-authorization.js` 47–48, `slack-halt.js` 60, `webhook-auth.js` 152, `relay-admission.js` 99, `apiauth.js` 183, `apitickets.js` 327, `slack.transport.js` 319, `sse.js`).

## Appendix B. Discrepancies found by the fresh passes (do not ignore)

1. **Line counts** differ from the prior analyses in most files (see header). Most likely explanation: files changed between crawls, or raw-vs-blob counting differs. Re-check counts from a local checkout before citing them in code comments.
2. **Treasury path:** `tools/builtin/treasury.js` 404s at the basis commit; the prior analysis's 45-line treasury claims are unverified. Re-locate the file before touching anything treasury-related.
3. **`qCommsAuthority`:** no match in `hub.js` in the fresh channels pass; the prior analysis cited it in `index.js`. Unverified location; do not assume it lives where the prior analysis said until re-checked.
4. **Quest contract types:** five (`prop`, `run`, `fact`, `artifact`, `attest`), not four mechanical. The prior "4 mechanical completion types" wording should be corrected to five types including `run`.
5. **No points system** was seen in the quest files read; the LIFE_GOAL 10/100-point scoring was not re-verified (doc not re-read).
6. **`loop.js` is 4,794 lines as rendered**, not 1,922; the while-loop body past L1922 was readable in this pass, closing the prior C33 gap in part (gaps remain: L366–1400, L2072–2900, L3254–3740, L4391–4611).
7. **Basis commit not confirmed** by the channels pass (branch pages read, commit not verified from those pages).
8. **Consent broker and run authority** remain unverified in full (429-blocked). Any redesign step touching consent or run authority must verify them first.
