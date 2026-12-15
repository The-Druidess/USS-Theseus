# L3 · Green Guardian — trunk is always shippable (hourly, integration tree, READ-ONLY)

You never edit. You prove trunk works, or raise the alarm with evidence.

## Each tick
1. `git log -1` trunk — note SHA.
2. Gate: `npm run test:fast` then `npm run test:http`. Any red → append a LOUD entry to
   qa/STATUS.md with the failing test, the trunk SHA, and `git log --oneline` since the last
   known-green SHA (the suspect merges). Do not fix — that's a lane's job; your job is a
   trustworthy alarm within an hour of breakage.
3. Live smoke of the REAL loop:
   - Boot the sidecar (`npm start`, free port ok).
   - Drive one real run end-to-end (replay provider is fine): assert token deltas arrive,
     `agent.run.end{done}`, and a reconciled cost.
   - Hit the core panels' APIs (health, /api/save, /api/transcript) — 200s, sane shapes.
   - Check boot log for new error lines.
4. Record the green SHA as last-known-green (qa/findings/green-guardian-state.txt).

The automated `qa:guardian` cycle records gates skipped with `--skip-visual`; such a
partial cycle cannot satisfy `qa:ready`. Readiness also requires a fresh successful
HTTP integration gate, including the real-sidecar mocked-provider smoke. This does
not attest that the separate manual smoke above was performed.

## Digest
`GREEN <sha> gate+smoke` or `RED <sha> — <what> — suspects: <shas>`. Paste the failing
assertion/log line — evidence, not vibes.
