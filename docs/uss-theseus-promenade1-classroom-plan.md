# USS Theseus — Plan 1: Promenade 1 Classroom

Status: Plan for implementation by GitHub Copilot, for Q and the Theseus agents. Muse remains outside the project. Inputs and outputs go via GitHub and Slack.

## Objective

Create Promenade 1, a Mid hull, with a classroom as its large extra room. Agents assigned to the classroom are visualized as currently being trained on new data. A professor agent is assigned to the classroom as its room manager.

Promenade 1 holds 2/3 factory rooms and 1/3 classroom. The factory rooms are out of scope for this plan, except that the hull layout must reserve their space. This plan creates the hull, the classroom room, its capability scope, and its training visualization. It does not create the factory rooms.

## Current state

- `frontend/app/hulls.js` (218 lines, read 2026-12-03) defines one Promenade hull: tier Mid, floor `rust`. No Promenade 1 or Promenade 2 exists.
- `select()` returns status "factory floor" for Promenade with a saved layout, otherwise "blank shell; layout to be defined".
- `layoutDoc()` requires `meta.hulls[id].roomIds` to be non-empty, with no duplicates, all rooms existing inside hull bounds, and the list complete, else it throws.
- Non-Bridge hulls render saved room layouts only when defined.
- Inter-hull travel is via `transporter_pad` props, not hallways.
- Governing law: object equals capability. A room is a capability scope. Placed props are real tool grants. Truthful telemetry: the UI never asserts anything the harness cannot prove.

## Steps

### 1. Verify the trunk first

- Grep the trunk for `promenade`, `hulls.js`, `layoutDoc`, `select`, and `transporter_pad`. Do not trust this plan's line numbers or file names. Docs go stale within hours. Trunk is the source of truth.
- Confirm how rooms are defined and stored: in the station save (`meta.hulls[id].roomIds`) or in code. This plan assumes the save, per `layoutDoc()`. If the trunk shows otherwise, follow the trunk and record the difference in the work log.

### 2. Add the Promenade 1 hull

- Add a hull entry with id `promenade1`. Tier: Mid. Floor: `rust`, matching the existing Promenade floor.
- Add a shell definition for Promenade 1. Default to the existing non-Bridge shell: a single 40x22 room, unless the trunk shows a different Promenade shell.
- Add Promenade 1 to the hull switcher, alongside Bridge, Promenade 2 (added by Plan 2), Engineering, and Jefferies.
- Update `select()` so Promenade 1 with a saved layout returns a distinct status, for example "Promenade 1 — factory floor and classroom". It must not return the generic Promenade "factory floor" text, which would be ambiguous once two Promenades exist.
- Add a `transporter_pad` prop in Promenade 1 so `transportRoute()` can move agents between Promenade 1 and other hulls. Verify the pad exists in both source and destination hulls for each route.

### 3. Create the classroom room

- Define the classroom as a room inside Promenade 1, occupying 1/3 of the hull's room space. The remaining 2/3 is reserved for factory rooms. Record the exact room bounds in the layout.
- Add the classroom room id to `meta.hulls.promenade1.roomIds`, with the factory room ids, so the list is complete. An incomplete list makes `layoutDoc()` throw.
- Give the room a stable id, for example `promenade1-classroom`. Do not reuse the generic Promenade room id.
- The classroom must render in the saved layout. A hull with no saved layout shows a blank shell. That is correct behavior, not a bug, until a layout is saved.

### 4. Define the classroom capability scope

- A room is a capability scope. The classroom's scope must be stated in code, not assumed.
- Default scope, unless Q rules otherwise: training and communication only. The classroom grants no production work tools. It does not grant file writes, shell execution, dispatch, or spending.
- If Q specifies training tools, add only those tools, by capability id, to the classroom scope. Every tool must be registered in `CAP_REGISTRY`. A tool absent from the registry is withheld from every real agent.
- Record the classroom scope where the other room scopes are recorded, so a reader can audit it in one place.

### 5. Training visualization

- An agent assigned to the classroom is shown as in training. The visualization must show only what the harness can prove.
- Proven facts the visualization may show: the agent is assigned to the classroom; the agent is in a training run, if a real training run is in progress; the training data source, if one is recorded.
- Do not display a training progress percentage, a completion estimate, or a skill level unless that value comes from real training run data. A number with no source is a lie under the truthful telemetry law.
- Open question for Q, to be answered before this step is marked done: what is the training data source, and how is training progress measured? If Q has not answered, the visualization shows assignment and training state only, with no progress figure.
- When an agent leaves the classroom, the training visualization clears. Do not leave a stale training state on an agent who is no longer assigned there.

### 6. Assignment

- Assignment to the classroom is recorded in the roster or station save, the same place other room assignments are recorded. Do not invent a second assignment store.
- An agent assigned to the classroom is not available for production dispatch while assigned there, unless Q rules otherwise. Record the rule in the plan's work log.
- The classroom assignment survives a sidecar restart, like other assignments, or is honestly reported as lost if it does not.

### 7. Room manager: professor

- The classroom has a room manager: a professor agent.
- The professor is assigned to the classroom as its manager. The assignment is recorded in the roster, like other room assignments. The classroom must not be created without a professor assigned.
- The professor directs training in the classroom. Trainee agents in the classroom follow the professor's training instructions, within the classroom's capability scope.
- The professor's scope is training and communication. The professor presents training data, runs training sessions, and answers trainee questions. The professor does not grant production work tools, does not dispatch trainees to ship work, and does not authorize spending.
- The professor is not a trainee. The training visualization must distinguish the professor from trainees. Do not show the professor as being trained.
- If the professor is unassigned, the classroom is unstaffed. An unstaffed classroom does not run training sessions. That state must be shown honestly, not hidden.

## What this plan does not do

- It does not create the factory rooms on Promenade 1. It reserves their space only.
- It does not create Promenade 2 or the bar. That is Plan 2.
- It does not change the Bridge hull, the hierarchy, or any Q-terminal directive.
- It does not create a Jefferies-tube handoff. Hallways are not handoff lanes.
- It does not let the classroom grant production work tools, spending, or dispatch.

## Acceptance tests

1. Promenade 1 appears in the hull switcher, distinct from Promenade 2, Bridge, Engineering, and Jefferies.
2. With a saved layout, Promenade 1 renders its rooms, including the classroom occupying 1/3 of the hull, with factory space reserved for the other 2/3.
3. With no saved layout, Promenade 1 shows "blank shell; layout to be defined". That is correct.
4. An agent assigned to the classroom is shown as in training. No progress percentage is shown unless real training data backs it.
5. A professor agent is assigned to the classroom as its room manager. The professor is shown as the manager, not as a trainee. The professor directs training and holds no production work tools.
6. An unstaffed classroom, with no professor assigned, runs no training sessions, and that state is shown honestly.
7. An agent in the classroom cannot use production work tools from the classroom scope. Attempting to do so is refused, and the refusal is honestly reported.
8. An agent can travel to Promenade 1 via `transporter_pad`, and back, with no wall crossings.
9. The layout, assignment, and classroom state survive a sidecar restart.
10. `npm run test:fast` is green on the branch, plus `npm run test:http` if sidecar files changed.

## Implementation notes for Copilot

- Grep the trunk before believing any claim in this plan, including file names, line numbers, and shell dimensions.
- Work in your own worktree. Never feature-edit the integration tree. L1 merges.
- Never touch `shared/events.js` or `shared/schema.js`. Those are frozen contracts, additive only, by request to the owner lane.
- Keep the change small. If it exceeds about 30 lines of clear work, file it as a finding instead and route it through the normal loop process.
- Record the work in `qa/STATUS.md` with a digest line, even if the result is no findings.
- Do not claim done without live proof. A passing test alone is not done. The classroom must be observed in the running app.
