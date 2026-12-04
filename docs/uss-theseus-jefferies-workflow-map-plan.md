# USS Theseus — Plan: Jefferies Tubes as a Realtime Workflow Map

Status: Plan for implementation by GitHub Copilot, for Q and the Theseus agents. Muse remains outside the project. Inputs and outputs go via GitHub and Slack.

## Objective

Make the Jefferies tube hull function as a workflow map that visualizes the way the starship is running, in realtime: what resources are being used in greater or lesser capacities, the speed of flows, and the overall connections.

The Jefferies hull is a map, not a handoff lane. It shows work. It does not carry work, route work, or gate work. Hallways are not handoff lanes, and Jefferies tubes are not handoff lanes either. That rule stands.

## Current state

- `frontend/app/hulls.js` (218 lines, read 2026-12-03) defines one Jefferies hull: tier Service, floor `corridor`. Its shell is cross-shaped rects `[{0,8,39,13},{17,0,22,21}]`, with a preview `transporter_pad` at (18,9,3x3). No Jefferies-tube handoff mechanism exists in code. Inter-hull travel is via `transporter_pad` props.
- StarNet workflow model, per docs read Dec 3, 2026 (`docs/CONVEYOR_PIPELINE_PLAN.md`, `docs/CONVEYOR_PHASE_B_STATE.md`, `docs/BRAIN.md`): object equals capability. Rooms are capability scopes. Placed props are real tool grants. Conveyor items are real work. The belt is a truthful visualization, never a gate. Real work always processes server-side, even with no intake prop or belt path.
- Conveyor animation is driven by real events: `agent.run.start`, `agent.cost`, `agent.run.end`, and `channel.delivery`. Belt tier changes speed, which is poll and serve rate. Queueing shows as jam length, which is live queue depth. A superseded box visibly drops off the belt. The conveyor simulation is deterministic, with no random numbers and no wall clock.
- Phase A visualization shipped to trunk. Phase B functional routing is complete on branch `agent/workpipe-b` and not merged, as of the June 15, 2026 state document.

## Design

### What the map shows

- **Nodes.** Every hull, every room, every agent. A node is a real place or a real agent. Do not draw a node for a thing that does not exist.
- **Edges.** Every live connection: belts between rooms, channels between agents, and transporter routes between hulls. An edge exists only where a real connection exists. A connection with no traffic is drawn thin and idle, not removed.
- **Resource use, greater and lesser.** Each node carries its real resource use: tool family in use, queue depth, active runs, and cost. Greater use is shown larger, brighter, or faster. Lesser use is shown smaller, dimmer, or slower. The scale is relative to live values, not to a fixed guess. A node with no use shows as idle, never as busy.
- **Speed of flows.** Edge speed follows real flow rate: boxes per minute on a belt, messages per minute on a channel. Faster flow moves faster on the map. A stalled edge stops. Belt tier already ties speed to poll and serve rate. The map reuses that tie.
- **Overall connections.** The map shows the whole ship at once: Bridge, Promenade 1, Promenade 2, Engineering, and Jefferies, with every edge between them. A single room's detail is available on selection, not by default.

### Realtime, defined

- Realtime means the map updates from the live event stream, within seconds of the event. It does not mean a simulated animation loop.
- Every movement on the map is bound to an event that already fires. A box appears when a real work item is created. A box moves when a real work item advances. A box disappears when a real work item completes, is superseded, or is delivered.
- No invented traffic. No ambient motion to look busy. An idle ship shows an idle map. That is correct.

### Governing law

- Truthful telemetry. The map never asserts anything the harness cannot prove. A number with no source is a lie. A node, edge, or flow with no backing event is not drawn.
- Visualization only. The map reads state. It never writes state, never routes work, never grants a tool, and never authorizes spending. A click on the map selects and inspects. It does not dispatch.

## Steps

### 1. Verify the trunk first

- Grep the trunk for `hulls.js`, `jefferies`, `world.js`, `conveyor.js`, `onAdvance`, `workitem.advanced`, and the event names in the design section. Do not trust this plan's line numbers or file names. Docs go stale within hours. Trunk is the source of truth.
- Confirm how the Jefferies hull is rendered today, how `world.js` wires conveyor events, and whether the `onAdvance` telemetry seam exists on trunk or only on the Phase B branch. If it exists only on the branch, the map depends on that branch landing first. Record that dependency. Do not reimplement the seam in a second place.

### 2. Define the map's data sources

- List every event the map subscribes to, with its exact name and payload, from the trunk. Minimum expected set: `agent.run.start`, `agent.cost`, `agent.run.end`, `channel.delivery`, and the conveyor advance event.
- List every resource the map measures, with its exact source: queue depth from the belt or inbox, active runs from the agent runtime, tool use from the capability resolution seam, cost from the cost event. A resource with no source is not shown. Record the list in the work log.
- Open questions for Q, to be answered before this step is marked done: which resources matter most, and what is the acceptable update delay? Default: update on each event, with no added delay, and a render throttle of no more than 1 second to keep the UI responsive. If Q names a different delay, use it and record it.

### 3. Build the Jefferies map view

- Render the Jefferies hull as the map canvas, using its existing cross-shaped shell as the frame. The tubes are the map's roads. Do not change the shell geometry unless the trunk requires it.
- Draw nodes for hulls, rooms, and agents, positioned on the tube layout. Draw edges for belts, channels, and transporter routes. A node's size and brightness follow its live resource use. An edge's speed and thickness follow its live flow rate.
- Show, per node, on selection: current task, queue depth, active runs, tools in use, and cost. Show, per edge, on selection: flow rate, items in transit, and last event time.
- Show an idle state honestly. A room with no work, an agent with no run, and an edge with no traffic are drawn idle.

### 4. Wire realtime updates

- Subscribe the map to the event stream defined in step 2. On each event, update only the affected node or edge. Do not rebuild the whole map on each event.
- Throttle rendering to the delay Q approved, or 1 second by default. Events are not dropped by the throttle; they are applied in order, and the render catches up. If the event stream outruns the render, the map shows the latest state and records that it is behind, with the lag in seconds. It never shows a stale state as current.
- The simulation stays deterministic: derived from the injected clock and event data, no random numbers, no wall clock. This matches the conveyor simulation's rule.

### 5. Resource capacity

- For each resource, show use against capacity where capacity is known: queue depth against queue limit, active runs against the run limit, cost against the budget cap. Where capacity is unknown, show use alone, with no capacity bar. Do not invent a capacity.
- Flag overload honestly: a queue at its limit, a run limit reached, a budget cap approached. A flag is a status, not an alarm that acts. It does not stop work, dispatch help, or spend money.

### 6. Keep the map out of the work path

- The map subscribes to events. It does not sit between an agent and its tools, between a message and its delivery, or between a run and its cost. If the map fails, work continues. If the map is closed, work continues. Record this in the work log as a verified property, with a test that kills the map view and confirms work still runs.

## What this plan does not do

- It does not create a Jefferies-tube handoff. Tubes do not carry work.
- It does not change routing, capability grants, or spending. The map reads only.
- It does not create Promenade 1, Promenade 2, the classroom, or the bar. Those are separate plans.
- It does not change the Bridge hull, the hierarchy, or any Q-terminal directive.
- It does not add a second event stream. If the Phase B branch's telemetry seam is the source, the map uses it. It does not duplicate it.

## Acceptance tests

1. The Jefferies hull renders as a workflow map, showing all hulls, rooms, agents, and live connections.
2. A real work item appears on the map when it is created, moves when it advances, and disappears when it completes, is superseded, or is delivered. No box appears without a backing event.
3. A busy room and a busy agent are visibly busier than an idle one, by size, brightness, or speed, following live values.
4. A stalled edge stops. An idle ship shows an idle map.
5. Selecting a node shows its current task, queue depth, active runs, tools in use, and cost, all from real sources.
6. Selecting an edge shows its flow rate, items in transit, and last event time.
7. Resource use against capacity is shown only where capacity is known. Unknown capacity shows use alone, with no invented bar.
8. The map updates within the approved delay of each event. When the render falls behind, the lag is shown in seconds, and a stale state is never presented as current.
9. Closing or breaking the map does not stop, reroute, or delay any work. Work continues with the map gone.
10. The map grants no tool, routes no work, and authorizes no spending. A click selects and inspects only.
11. `npm run test:fast` is green on the branch, plus `npm run test:http` if sidecar files changed.

## Implementation notes for Copilot

- Grep the trunk before believing any claim in this plan, including file names, line numbers, shell dimensions, and event names.
- Work in your own worktree. Never feature-edit the integration tree. L1 merges.
- Never touch `shared/events.js` or `shared/schema.js`. Those are frozen contracts, additive only, by request to the owner lane.
- Keep the change small. If it exceeds about 30 lines of clear work, file it as a finding instead and route it through the normal loop process.
- Record the work in `qa/STATUS.md` with a digest line, even if the result is no findings.
- Do not claim done without live proof. A passing test alone is not done. The map must be observed in the running app, moving with real work, and idle when the ship is idle.
