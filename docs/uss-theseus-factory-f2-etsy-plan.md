# USS Theseus — Plan: Factory F2 (Etsy)

Status: Second draft. Plan for implementation by GitHub Copilot in VS Code, for Q and the Theseus agents. Q reviews this draft for finality. Muse remains outside the project. Inputs and outputs go via GitHub and Slack.

## Objective

Make Factory F2, the Etsy factory, fully operational. The room, the agents, and the conveyor already exist. They need alterations and prompting, not new construction. The work is: alter the existing F2 room, conveyor, and workflow as needed, and assign prompts and directives to the agents already named and assigned to F2. Shopify, Printify, and Etsy are already connected to the ship. They need to be utilized in the factory itself.

Three Level 5 worker agents — researcher, designer, shopkeeper — run a conveyor pipeline from research to published, drop-shipped products. A Level 4 factory manager is assigned to the factory room, not to the conveyor, and oversees major actions from his own terminal. Refunds, cancellations, and other major financial changes are always referred for human (Q) approval or denial. No agent may execute them unilaterally.

F2 is the first factory built to the standard factory pattern. All factories are set up this way: one Level 4 manager per factory room, Level 5 workers reporting only to the manager, no escalation to the Bridge. This plan covers F2 only, and records how the pattern generalizes to future factories (F3, F4, and beyond) without building them now.

## Current state

- The F2 room already exists, southwest on the Promenade hull.
- The four F2 agents are already named in USS Theseus and already assigned to the F2 room: factory manager (Level 4), researcher, designer, and shopkeeper (Level 5 each). Their prompts and directives are not assigned yet. Assigning them is the core work of this plan.
- The F2 conveyor already exists. It needs alteration so it reflects the real work and the agents are assigned to it appropriately.
- Shopify, Printify, and Etsy are already connected to the ship. The factory needs to utilize those existing connections, not create new ones.
- Governing law: object equals capability. A room is a capability scope. Placed props are real tool grants. Truthful telemetry: the UI never asserts anything the harness cannot prove.
- Hierarchy, per the roster analysis of 2026-12-03: Q Level 0, Commander Level 1, First Officer / Treasurer / Chief Security Level 2, chiefs Level 3. Factory roles add two new tiers: manager Level 4, workers Level 5. These tiers are Q's design, recorded 2026-12-04. They are not yet in the repo hierarchy; this plan adds them.
- Slack per-agent bot clearance (`authorizeSlackAgent`) accepts hierarchy levels 0–4 only. A Level 4 factory manager is inside that range and could connect a Slack bot. Level 5 workers are outside it and cannot connect Slack bots. That matches the design: workers report only to the manager and never speak to Slack or the Bridge directly.
- Strict finance is a synchronous pre-dispatch default-deny gate (an allow-list of tools and routes), not only a spend cap. F-00 is currently advisory only and does not override the finance guard. No ship-wide persisted E-STOP latch exists (known gap, recorded in the rules inventory). This plan does not change strict finance. It routes major financial actions through an approval gate instead of admitting them as tools.
- Phase A conveyor visualization shipped to trunk. Phase B functional routing is complete on branch `agent/workpipe-b` and not merged, as of the June 15, 2026 state document. This plan assumes Phase A behavior unless the trunk shows Phase B has landed. If Phase B has landed, follow the trunk and record the difference in the work log.

## Scope and non-goals

Scope: alterations to the existing F2 room, conveyor, and workflow; assigning prompts and directives to the four named F2 agents; utilizing the ship's existing Shopify, Printify, and Etsy connections inside the factory; the manager oversight rules; the human-approval gate for refunds, cancellations, and major financial changes.

Non-goals:

- This plan does not build Factories F3, F4, or any later factory. It records the pattern they will follow.
- It does not change strict finance, the finance allow-list, or F-00 precedence. The sidecar rewrite analysis covers that separately; its decisions Q1–Q12 are still pending Q's rulings.
- It does not connect new Shopify, Printify, or Etsy accounts. Those connections already exist on the ship.
- It does not grant any agent the ability to execute a refund, cancellation, or major financial change. Those actions are approval-gated, always.

## Steps

Copilot may break these steps into phases. Phases are welcome. Copilot may request human clarification and/or approval or denial at any phase boundary. Do not proceed past a blocked phase on an assumption; record the question and wait.

### Phase 1. Verify the trunk first

- Grep the trunk for the existing F2 room, its room id and bounds, the four named agents and their current assignments, the existing conveyor files (`CONVEYOR_PIPELINE_PLAN.md`, `CONVEYOR_PHASE_B_STATE.md`, and the belt compiler), `hierarchy`, `authorizeSlackAgent`, `CAP_REGISTRY`, and the starship's assigned image generator. Do not trust this plan's file names or line numbers. Docs go stale within hours. Trunk is the source of truth.
- Confirm whether Phase B functional routing has landed on trunk since the June 15, 2026 state document. If it has, the conveyor in this plan is functional routing, not visualization only. If it has not, the conveyor is a truthful visualization of work that processes server-side, and the belt must still reflect real work.
- Confirm how the existing Shopify, Printify, and Etsy connections are registered on the ship, and the names of the tools they expose. The factory utilizes those tools; it does not create new connections.
- Confirm how agents, roles, and prompts/directives are defined and stored: roster in the station save (`doc.agents`), hierarchy in `doc.qTerminal.hierarchy`, or in code. Record the answer; every prompt and directive in this plan depends on it.

### Phase 2. Room alterations

- The F2 room already exists, southwest on the Promenade hull. Confirm its room id and bounds from the trunk. Alter it only as needed for the factory workflow: props, terminal placement, and conveyor station positions.
- Confirm the F2 room id is in `meta.hulls[id].roomIds`, complete and without duplicates, so `layoutDoc()` does not throw. If the alteration changes the room list, keep it complete.
- Confirm the `transporter_pad` route in and out of the F2 room exists. If the room alteration moves it, verify the pad exists in both source and destination hulls for each route.
- Inter-hull travel is via `transporter_pad` props, not hallways. Hallways are not handoff lanes. Jefferies tubes are the flow-visualization channels.

### Phase 3. Assign prompts and directives to the named agents

Four agents, already named and assigned to the F2 room. Their prompts and directives are not assigned yet. Assign them here. All assignments are recorded in the roster or station save, the same place other room assignments are recorded. Do not invent a second assignment store.

#### 3a. Factory manager — Level 4

- Role: factory manager for F2. Assigned to the factory room as its room manager. The factory room must not exist without a manager assigned.
- Level: 4. This is inside the Slack clearance range (0–4), so the manager could connect a Slack bot later if Q decides. This plan does not connect one.
- Assigned to the room, not to the conveyor. The manager does not consume belt items and does not run pipeline work.
- Terminal: the manager has his own terminal in the factory room for management, reports, and requests. The terminal is a placed prop and therefore a real tool grant: it grants management and reporting tools, not production pipeline tools.
- Prompt/directive: oversee F2. View sales, listings, and pipeline state; approve or deny work the workers escalate; oversee major actions such as sales and deletions; raise approval requests to Q. The manager may not execute refunds, cancellations, or major financial changes (see Phase 7). The manager may not dispatch workers to ship work outside F2, and may not authorize spending beyond what strict finance already admits.
- The manager is not a worker. The conveyor and room visualization must distinguish the manager from the workers. Do not show the manager as running pipeline work.
- If the manager is unassigned, the factory is unstaffed at the management level. An unstaffed factory does not publish products and does not execute major actions. That state must be shown honestly, not hidden. Workers in an unstaffed factory may continue research and design work only if Q rules so; the default is that pipeline output queues and nothing publishes until a manager is assigned. Record Q's ruling in the work log.

#### 3b. Researcher — Level 5

- Role: researcher for F2. Assigned to the factory room and to the conveyor intake.
- Level: 5. Outside the Slack clearance range. The researcher cannot connect a Slack bot and cannot message the Bridge. The researcher reports only to the factory manager.
- Prompt/directive: research what the most popular designs are selling right now (Etsy, and the wider printed-designs market), then generate prompts based on that research. A prompt is a structured design brief: subject, style, text, colors, audience, and the evidence it came from. Prompts must cite the research they came from. A prompt with no cited evidence is not ready to pass on.
- Capability scope: research and prompt generation. Granted: web search / market research tools, and the ability to write a research brief into the conveyor intake. Denied: image generation tools, shop listing tools, spending, dispatch, and any financial action.
- Output: a research brief plus prompts, placed on the conveyor as the intake box. The researcher does not hand prompts to the designer directly. The conveyor carries them.

#### 3c. Designer — Level 5

- Role: designer for F2. Assigned to the factory room and to the conveyor.
- Level: 5. Outside the Slack clearance range. Reports only to the factory manager.
- Prompt/directive: use the starship's assigned image generator to create designs from the researcher's prompts. One design per prompt unless the prompt specifies variants. A design must be traceable to its prompt, and the prompt to its research. A design with no prompt is not ready to pass on.
- Capability scope: image generation through the starship's assigned image generator, and the ability to read prompts from the conveyor and place finished designs back on it. Denied: shop listing tools, spending, dispatch, and any financial action. The designer uses the ship's assigned image generator; do not substitute a different generator or add a new one.
- Output: finished design files, placed on the conveyor as the next box. The designer does not hand designs to the shopkeeper directly. The conveyor carries them.

#### 3d. Shopkeeper — Level 5

- Role: shopkeeper for F2. Assigned to the factory room and to the conveyor outbox.
- Level: 5. Outside the Slack clearance range. Reports only to the factory manager.
- Prompt/directive: take finished designs from the conveyor and flow them into the appropriate products to be published and drop shipped, using the ship's existing Printify and Shopify connections to the Etsy storefront. The shopkeeper tends the general listings: titles, tags, descriptions, product variants, and publication.
- Capability scope: listings and fulfillment, using the ship's already-connected Shopify, Printify, and Etsy tools defined in Phase 8, limited to creating and updating general listings and flowing designs into products. Denied: refunds, cancellations, deletions of listings or products, spending beyond admitted routes, dispatch, and any major financial action.
- Output: published products and listings. Publication is the conveyor outbox event. A published product must be traceable to its design, prompt, and research.
- Major actions are not the shopkeeper's. Sales oversight, deletions, refunds, cancellations, and major financial changes belong to the manager or to Q (see Phases 6 and 7). If a shopkeeper run encounters one, it stops and escalates to the manager. It does not improvise.

### Phase 4. Capability scopes and tool grants

- A room is a capability scope. The F2 room's scope must be stated in code, not assumed. Record it where the other room scopes are recorded, so a reader can audit it in one place.
- Every tool an F2 agent holds must be registered in `CAP_REGISTRY`. A tool absent from the registry is withheld from every real agent.
- Placed props in the F2 room are real tool grants. Alter props only as needed: the manager terminal, a research station prop for the researcher, an image-generation station prop for the designer (granting the starship's assigned image generator), and a listing station prop for the shopkeeper. Each prop grants only its own tools. Do not place a prop that grants a tool no F2 agent should hold.
- The conveyor props (intake bay, belt, outbox) are workflow props, not tool grants. They carry work; they do not grant tools.
- Workers hold no finance tools. The manager holds reporting tools only. No F2 agent holds a refund, cancellation, or major-financial-change tool. Those actions exist only as approval requests (see Phase 7).

### Phase 5. Conveyor alterations

The conveyor already exists. Alter it so it reflects the real work and the agents are assigned to it appropriately. It is a truthful visualization of work that processes server-side, never a gate.

- Intake bay: the research brief. An inbound research brief becomes a box when the researcher's run begins. The box carries: research summary, evidence (what is selling, where), and the prompts generated from it. The box is consumed when the designer's run begins.
- Belt path: researcher → designer → shopkeeper. One belt, three stations, in that order. No branching in the standard path.
- Splitter: only where genuinely needed. The one genuine case is a prompt that specifies variants (for example, the same design in two colorways). A splitter may fan one prompt box into one box per variant. Do not add a splitter for the standard single-design path.
- Merger: only where genuinely needed. The genuine case is a product that needs multiple designs to be complete (for example, a front and back print). A merger may combine design boxes into one product box, with a barrier until all required payloads arrive. Do not add a merger to the standard path.
- Filter: only where genuinely needed. The genuine case is routing by product type: a design tagged for apparel goes to the apparel product flow; a design tagged for posters goes to the poster product flow. The filter routes by classifier tag. Do not add a filter that duplicates a decision the shopkeeper already makes in its run.
- Outbox / sink: the published product. A box leaves the belt when the shopkeeper publishes the product and the drop-ship flow is set. The outbox event records the product, the listing, the design, the prompt, and the research it traces to.
- DAG validation: the belt graph compiles to a DAG. The compiler validates orphan source, dead-end bay, and infinite cycle as hard errors. The altered F2 belt must compile clean. A design that fails validation is a broken belt, not a warning to ignore.
- Assignment: the researcher is assigned to the intake bay, the designer to the middle of the belt, the shopkeeper to the outbox. The manager is not assigned to the conveyor. The manager views the belt; the manager does not run it.
- Animation: belt events come from real events (agent.run.start, agent.cost, agent.run.end, channel.delivery). Belt tier speed equals poll and serve rate. Queueing shows as jam length and live queue depth. A superseded box visibly drops off the belt. Do not simulate belt movement. If no real event has occurred, the belt shows idle.
- If Phase B has landed on trunk, the belt is also the functional routing path: boxes move between agents through the belt. If Phase B has not landed, the belt visualizes work that the agents pass through their own runs, and the visualization must still match the real sequence. Record which case the trunk shows.

### Phase 6. Workflow sequence, end to end

1. Researcher run begins. The researcher searches for what the most popular designs are selling right now. The researcher records evidence: design theme, sales signals, source, and date.
2. Researcher generates prompts from the research. Each prompt cites its evidence. The researcher places the research brief and prompts on the conveyor intake bay.
3. Designer run begins. The designer consumes the prompt box and generates the design with the starship's assigned image generator. The designer places the finished design on the conveyor.
4. Shopkeeper run begins. The shopkeeper consumes the design box and flows it into the appropriate product: selects product type, variant, and listing details, using the ship's existing Printify and Shopify connections, and publishes to the Etsy storefront.
5. Publication is the outbox event. The product is live and the drop-ship flow is set. The outbox record traces product → design → prompt → research.
6. Shopkeeper tends general listings afterwards: titles, tags, descriptions, and variants. Listing maintenance is routine shopkeeper work and does not need manager approval.
7. Manager oversight runs on its own cadence, from the manager terminal: sales review, listing review, pipeline review. The manager does not interrupt a worker run to do this. The manager reviews completed work and queued work.
8. Any major action encountered anywhere in the sequence stops and goes to the approval gate in Phase 7. It does not continue down the belt.

### Phase 7. Manager oversight rules

- Sales: the manager reviews sales from the manager terminal. The manager may report sales to Q and to the Bridge crew through the existing reporting route (Chief Communications Officer submits departmental reports to Slack). The manager does not alter sales records.
- Deletions: deleting a listing, a product, or a design is a major action. The shopkeeper may not delete. The manager may request a deletion, and the deletion executes only after Q approves it, through the same approval gate as Phase 8. A deletion is never silent: it is recorded with who requested it, who approved it, and when.
- Listing changes that change price, availability, or the storefront in a material way are major actions. Routine listing maintenance (titles, tags, descriptions, variants) is shopkeeper work. The line between routine and major must be recorded in the work log, and Q may rule on any case. When in doubt, the agent escalates. Escalation is the safe default, not a failure.
- The manager may pause the factory pipeline. Pausing stops new intake; work already on the belt finishes or queues. Pausing is not an E-STOP. It does not halt the ship. Record the pause and its reason.
- The manager may not override strict finance, F-00, or a Q directive. The manager may not authorize spending. The manager may not approve his own refund, cancellation, or deletion request. Approval always comes from Q.

### Phase 8. Human-approval gate for refunds, cancellations, and major financial changes

This is a hard rule, not a default. Refunds, cancellations, and other major financial changes must always be referred for human (Q) approval or denial. No agent, including the factory manager, may execute them unilaterally.

- Who raises: any F2 agent that encounters the action raises an approval request. The usual raiser is the manager, after a worker escalates. The request records: the action (refund, cancellation, or other major financial change), the order or listing concerned, the amount, the reason, and the agent who raised it.
- Where it waits: the request waits in the existing approval channel. #mailpod is the existing approval channel for USS Theseus, and the Slack alert check already watches it. Use #mailpod. Do not invent a new approval channel. If the trunk shows a different approval queue for factory work, follow the trunk and record the difference.
- Who clears: only Q, the human. No Bridge crew member, including the Commander, may clear a major financial action. No agent may clear its own request. The manager may recommend approval or denial. The recommendation is not the decision.
- How it clears: Q approves or denies in #mailpod (or the trunk's approval queue). The decision is recorded with the request: who decided, which way, and when. An approved action then executes through the admitted route, by the agent the route permits. A denied action does not execute, and the denial is recorded the same way.
- Audit trail: every request, recommendation, decision, and execution is written to the finance audit record, in the same place other finance audit entries are written. If the trunk shows no finance audit record for factory work, record that as a gap and do not invent one silently.
- The gate must survive the strict-finance allow-list design. These actions are not admitted tools. They exist only as approval requests plus an execution that follows an approval. Do not add a refund, cancellation, or major-financial-change tool to the allow-list to make this work. If the trunk's allow-list currently admits any such tool, record that as a contradiction and do not proceed past it without Q's ruling.
- Timeout: an approval request that receives no decision does not execute. It waits. There is no automatic approval after a delay. Record the waiting state honestly.
- The manager's terminal shows pending approval requests and their status. Workers do not see the approval queue. They see only the outcome for their own escalated item.

### Phase 9. Utilize the ship's existing Shopify, Printify, and Etsy connections

- Shopify, Printify, and Etsy are already connected to the ship. This phase utilizes those existing connections inside the factory. It does not create new connections and does not collect new credentials.
- Confirm from the trunk the names of the integration tools the existing connections expose, for example: list Printify products, create a Printify product from a design, publish a product to Shopify, publish a listing to Etsy, read order status. The shopkeeper uses the tools that already exist. Do not define a duplicate tool for an action the ship already exposes. If a needed action has no existing tool, record that as a gap and request Q's ruling before adding one.
- Every integration tool the shopkeeper uses must be registered in `CAP_REGISTRY` and granted only through the F2 room scope and the shopkeeper's listing-station prop. No other agent holds these tools.
- Credentials: never hardcode secrets. The existing connections already hold their credentials in the station's credential store. Do not move them, do not copy them, and do not write them into the repo.
- All integration calls go through the strict-finance gate. A call the allow-list does not admit is refused, and the refusal is honestly reported. Do not widen the allow-list to make an integration call pass. If a needed call is refused, record it and request Q's ruling.
- No integration tool may execute a refund, cancellation, or major financial change. Those actions exist only as approval requests (Phase 8).

### Phase 10. Generalization to future factories

- F2 is the pattern. Future factories (F3, F4, and beyond) follow the same shape: one Level 4 manager per factory room, Level 5 workers reporting only to that manager, a conveyor from intake to outbox, and the same human-approval gate for major financial actions.
- Do not build F3 or F4 in this plan. Record the pattern so a later plan can copy it: room id naming, agent role naming, belt shape, and the approval gate are the reusable parts. The product-specific parts (Etsy, Shopify, Printify, design research) are F2-only and must not be copied blindly into a factory that sells something else.
- If a future factory needs a different worker set, that is a new plan, not an edit to F2.

## What this plan does not do

- It does not build Factories F3, F4, or any later factory.
- It does not change the Bridge hull, the hierarchy above Level 3, or any Q-terminal directive.
- It does not change strict finance, the finance allow-list, or F-00 precedence.
- It does not create new Shopify, Printify, or Etsy connections, and it does not hold credentials.
- It does not grant any agent the ability to execute a refund, cancellation, or major financial change.
- It does not let workers escalate to the Bridge. Workers report only to the factory manager.

## Acceptance tests

1. Factory F2 exists as a room southwest on a Promenade hull, with a stable room id and a `transporter_pad` route in and out.
2. The F2 room id is in `meta.hulls[id].roomIds` with the other room ids for that hull, complete and without duplicates. `layoutDoc()` does not throw.
3. A Level 4 factory manager is assigned to the F2 room as its room manager, with a prompt and directive assigned. The manager has his own terminal in the room. The manager is not assigned to the conveyor. The room is not without a manager.
4. A Level 5 researcher is assigned to the F2 room and the conveyor intake, with a prompt and directive assigned. The researcher holds research tools only, and can place a research brief with cited evidence and prompts on the intake bay. The researcher cannot use image generation tools, listing tools, or any financial action.
5. A Level 5 designer is assigned to the F2 room and the conveyor, with a prompt and directive assigned. The designer uses the starship's assigned image generator only, and can consume a prompt box and place a finished design on the conveyor. A design is traceable to its prompt. The designer cannot use listing tools or any financial action.
6. A Level 5 shopkeeper is assigned to the F2 room and the conveyor outbox, with a prompt and directive assigned. The shopkeeper holds only the ship's existing Shopify, Printify, and Etsy integration tools, and can flow a design into a product and publish it. A published product is traceable to its design, prompt, and research. The shopkeeper cannot delete a listing or product.
7. The conveyor belt compiles to a DAG with no orphan source, dead-end bay, or infinite cycle. The belt path is researcher → designer → shopkeeper, with intake bay and outbox, and any splitter, merger, or filter used only where the plan genuinely needs one.
8. A full run works end to end: research brief → prompts → design (via the starship's assigned image generator) → product → published listing → drop-ship flow set, with the outbox record tracing product to design to prompt to research.
9. Workers report only to the factory manager. A worker cannot message the Bridge, cannot escalate past the manager, and cannot connect a Slack bot (Level 5 is outside the 0–4 clearance range). Attempting to do so is refused, and the refusal is honestly reported.
10. The manager can review sales and pipeline state from his terminal, and can pause the pipeline. Pausing stops new intake and is recorded with a reason. Pausing does not halt the ship.
11. A deletion request from the shopkeeper is refused at the shopkeeper level and escalates to the manager. The manager may request the deletion, and it executes only after Q approves it. The deletion is recorded with requester, approver, and time.
12. A refund attempt without human approval is refused. No F2 agent can execute a refund unilaterally, including the manager. The refusal is honestly reported, and an approval request is raised instead.
13. A cancellation attempt without human approval is refused, in the same way as test 12.
14. A major financial change attempt without human approval is refused, in the same way as test 12.
15. An approval request raised for a refund, cancellation, or major financial change waits in #mailpod (or the trunk's approval queue, if different). Only Q can clear it. An approved request executes and is recorded with the decision. A denied request does not execute and the denial is recorded. A request with no decision does not execute.
16. The approval gate writes every request, recommendation, decision, and execution to the finance audit record. If the trunk has no such record for factory work, the gap is recorded and the test is marked blocked, not passed.
17. No credential is hardcoded anywhere in the repo. The existing Shopify, Printify, and Etsy connections keep their credentials in the station credential store, and no new credential is collected for F2.
18. The F2 room, assignments, conveyor, and pipeline state survive a sidecar restart, or their loss is honestly reported.
19. `npm run test:fast` is green on the branch, plus `npm run test:http` if sidecar files changed.

## Implementation notes for Copilot

- Grep the trunk before believing any claim in this plan, including file names, line numbers, shell dimensions, and hierarchy entries.
- Work in your own worktree. Never feature-edit the integration tree. L1 merges.
- Never touch `shared/events.js` or `shared/schema.js`. Those are frozen contracts, additive only, by request to the owner lane.
- Keep the change small. If it exceeds about 30 lines of clear work, file it as a finding instead and route it through the normal loop process.
- Record the work in `qa/STATUS.md` with a digest line, even if the result is no findings.
- Do not claim done without live proof. A passing test alone is not done. The factory room, the conveyor, and a full pipeline run must be observed in the running app.
- Break the work into phases. Request human clarification and/or approval or denial at phase boundaries. Do not proceed past a blocked phase on an assumption.
- The human-approval gate in Phase 8 is a hard rule. Do not weaken it to make a test pass. A refused refund is the correct behavior.

## Open questions for Q

1. Which Etsy storefront, which Shopify store, and which Printify shop id does F2 utilize? The connections already exist on the ship; this question is which of them F2 uses.
2. What counts as a major financial change, beyond refunds and cancellations? Is there a dollar threshold? What counts as a major listing change versus routine shopkeeper maintenance?
3. What are the design approval thresholds: must the manager approve each design before the shopkeeper publishes it, or does the shopkeeper publish freely and the manager review afterwards?
4. Are there listing limits: a maximum number of products, listings per day, or spend per run that the factory must respect?
5. If the manager is unassigned, may workers continue research and design work, or does all pipeline output queue until a manager is assigned?
6. Has Phase B functional routing landed on trunk? If so, the conveyor in this plan is functional routing. If not, it is a truthful visualization of server-side work.
7. Does the trunk's strict-finance allow-list currently admit any refund, cancellation, or major-financial-change tool or route? If it does, that is a contradiction to record and rule on before Phase 8 is built.
