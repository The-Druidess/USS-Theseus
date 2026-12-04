# USS Theseus — Plan 2: Promenade 2 Bar

Status: Plan for implementation by GitHub Copilot, for Q and the Theseus agents. Muse remains outside the project. Inputs and outputs go via GitHub and Slack.

## Objective

Create Promenade 2, a Mid hull, with a bar as its large extra room. Agents who are "clocked out" are assigned to the bar for rest and recreation. In the bar, they are not allowed to complete starship work. They are only allowed to communicate and to do actions which do not directly relate to the starship. A bartender agent is assigned to the bar as its room manager.

Promenade 2 holds 2/3 factory rooms and 1/3 bar. The factory rooms are out of scope for this plan, except that the hull layout must reserve their space. This plan creates the hull, the bar room, its capability scope, and its clocked-out assignment. It does not create the factory rooms.

## Current state

- `frontend/app/hulls.js` (218 lines, read 2026-12-03) defines one Promenade hull: tier Mid, floor `rust`. No Promenade 1 or Promenade 2 exists.
- `select()` returns status "factory floor" for Promenade with a saved layout, otherwise "blank shell; layout to be defined".
- `layoutDoc()` requires `meta.hulls[id].roomIds` to be non-empty, with no duplicates, all rooms existing inside hull bounds, and the list complete, else it throws.
- Non-Bridge hulls render saved room layouts only when defined.
- Inter-hull travel is via `transporter_pad` props, not hallways.
- Governing law: object equals capability. A room is a capability scope. Placed props are real tool grants. Truthful telemetry: the UI never asserts anything the harness cannot prove.
- The clocking rule, for curation work, is: "clocking in" means heavier workflow, "clocking out" means lighter workflow. That rule is separate. The bar uses "clocked out" in the ship sense: the agent is off duty and assigned to the bar for rest and recreation.

## Steps

### 1. Verify the trunk first

- Grep the trunk for `promenade`, `hulls.js`, `layoutDoc`, `select`, and `transporter_pad`. Do not trust this plan's line numbers or file names. Docs go stale within hours. Trunk is the source of truth.
- Confirm how rooms are defined and stored: in the station save (`meta.hulls[id].roomIds`) or in code. This plan assumes the save, per `layoutDoc()`. If the trunk shows otherwise, follow the trunk and record the difference in the work log.
- Confirm how agent assignment to a room is recorded, and how dispatch selects agents. The bar rule depends on both. If dispatch does not check room assignment, that is a gap to file, not to work around silently.

### 2. Add the Promenade 2 hull

- Add a hull entry with id `promenade2`. Tier: Mid. Floor: `rust`, matching the existing Promenade floor.
- Add a shell definition for Promenade 2. Default to the existing non-Bridge shell: a single 40x22 room, unless the trunk shows a different Promenade shell.
- Add Promenade 2 to the hull switcher, alongside Bridge, Promenade 1 (added by Plan 1), Engineering, and Jefferies.
- Update `select()` so Promenade 2 with a saved layout returns a distinct status, for example "Promenade 2 — factory floor and bar". It must not return the generic Promenade "factory floor" text, which would be ambiguous once two Promenades exist.
- Add a `transporter_pad` prop in Promenade 2 so `transportRoute()` can move agents between Promenade 2 and other hulls. Verify the pad exists in both source and destination hulls for each route.

### 3. Create the bar room

- Define the bar as a room inside Promenade 2, occupying 1/3 of the hull's room space. The remaining 2/3 is reserved for factory rooms. Record the exact room bounds in the layout.
- Add the bar room id to `meta.hulls.promenade2.roomIds`, with the factory room ids, so the list is complete. An incomplete list makes `layoutDoc()` throw.
- Give the room a stable id, for example `promenade2-bar`. Do not reuse the generic Promenade room id.
- The bar must render in the saved layout. A hull with no saved layout shows a blank shell. That is correct behavior, not a bug, until a layout is saved.

### 4. Define the bar capability scope — the hard rule

- A room is a capability scope. The bar's scope is the enforcement of the hard rule: no starship work in the bar.
- The bar grants communication only. It withholds every work tool family: workbench, cabinet (files), web, orchestrator (dispatch and spawn), studio, memory writes, and spending. It grants no compute for starship work. An agent in the bar cannot run a mission, dispatch a worker, write a file, execute a command, or spend money.
- Allowed in the bar: communication with other agents and with Q, and actions which do not directly relate to the starship. The exact list of allowed non-starship actions is a decision for Q. Default: communication only, until Q names an action. Do not invent recreation tools. If Q names one, add it by capability id, and record it in the work log.
- The scope must be enforced at the capability resolution seam, where the agent's tools are resolved from its assigned room. A refusal in the UI alone is not enforcement. An agent in the bar must not receive work tools in its resolved toolset.
- Record the bar scope where the other room scopes are recorded, so a reader can audit it in one place.

### 5. Clocked-out assignment

- Assignment to the bar follows clocking out. When an agent clocks out, it is assigned to the bar. When it clocks in, it leaves the bar.
- Assignment to the bar is recorded in the roster or station save, the same place other room assignments are recorded. Do not invent a second assignment store.
- An agent assigned to the bar is not available for dispatch. The dispatcher must not select a bar-assigned agent for starship work. If the dispatcher does not check room assignment, file that as a finding. Do not work around it by hiding the agent.
- The bar assignment, and the clocked-out state behind it, survive a sidecar restart, like other assignments, or are honestly reported as lost if they do not.
- The bar shows only agents actually assigned there. Do not place decorative agents in the bar. An agent shown in the bar who is not assigned there is a lie under the truthful telemetry law.

### 6. Leaving the bar

- When an agent clocks in, it leaves the bar and its bar capability scope ends. Its work tools are resolved again from its new assignment.
- No work performed in the bar is carried over as starship work. Communication in the bar is conversation, not a mission, not a directive, and not an order. A message sent from the bar does not create a mission, post to the mission board, or authorize spending.

### 7. Room manager: bartender

- The bar has a room manager: a bartender agent.
- The bartender is assigned to the bar as its manager. The assignment is recorded in the roster, like other room assignments. The bar must not be created without a bartender assigned.
- The bartender manages the bar. The bartender serves resting agents, facilitates communication and recreation, and keeps the bar's no-work rule. The bartender does not assign ship work, does not dispatch, does not run missions, and does not authorize spending.
- The bartender is not a resting agent. The bartender is on duty in the bar while other agents rest there. The bartender's own assignment is the bar, and the bartender is not counted as clocked out by being there. The visualization must distinguish the bartender from resting agents.
- The bartender's scope is bar management and communication, plus the non-starship recreation actions Q names. The bartender holds no work tools.
- If the bartender is unassigned, the bar is unstaffed. An unstaffed bar still enforces the no-work rule for any agent in it. That state must be shown honestly, not hidden.

## What this plan does not do

- It does not create the factory rooms on Promenade 2. It reserves their space only.
- It does not create Promenade 1 or the classroom. That is Plan 1.
- It does not change the Bridge hull, the hierarchy, or any Q-terminal directive.
- It does not create a Jefferies-tube handoff. Hallways are not handoff lanes.
- It does not change the curation clocking rule. That rule governs report frequency for Instagram and TikTok curation. The bar uses "clocked out" in the ship sense only.

## Acceptance tests

1. Promenade 2 appears in the hull switcher, distinct from Promenade 1, Bridge, Engineering, and Jefferies.
2. With a saved layout, Promenade 2 renders its rooms, including the bar occupying 1/3 of the hull, with factory space reserved for the other 2/3.
3. With no saved layout, Promenade 2 shows "blank shell; layout to be defined". That is correct.
4. A clocked-out agent assigned to the bar is shown in the bar. No agent is shown in the bar who is not assigned there.
5. A bartender agent is assigned to the bar as its room manager. The bartender is shown as the manager, not as a resting agent. The bartender holds no work tools and assigns no ship work.
6. An agent in the bar can communicate. The same agent cannot run a mission, dispatch a worker, write a file, execute a command, or spend money. Each attempted action is refused at the capability seam, and the refusal is honestly reported.
7. The dispatcher does not select a bar-assigned agent for starship work.
8. A message sent from the bar does not create a mission, post to the mission board, or authorize spending.
9. An agent that clocks in leaves the bar and regains work tools from its new assignment.
10. An agent can travel to Promenade 2 via `transporter_pad`, and back, with no wall crossings.
11. The layout, assignment, and clocked-out state survive a sidecar restart.
12. `npm run test:fast` is green on the branch, plus `npm run test:http` if sidecar files changed.

## Implementation notes for Copilot

- Grep the trunk before believing any claim in this plan, including file names, line numbers, and shell dimensions.
- Work in your own worktree. Never feature-edit the integration tree. L1 merges.
- Never touch `shared/events.js` or `shared/schema.js`. Those are frozen contracts, additive only, by request to the owner lane.
- Keep the change small. If it exceeds about 30 lines of clear work, file it as a finding instead and route it through the normal loop process.
- Record the work in `qa/STATUS.md` with a digest line, even if the result is no findings.
- Do not claim done without live proof. A passing test alone is not done. The bar must be observed in the running app, with a clocked-out agent in it and work tools refused.
