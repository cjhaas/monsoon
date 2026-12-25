# Monsoon — notes for the planner session

Only "Monsoon - Planner" reads this file. The builder does not need it.

## Read first

- `docs/plan-milestone-2.md` — the plan now being worked (patrons and retirement). **Start every session by reading its sections 7 and 8**, then continue from the first task not marked passed.
- `docs/plan-milestone-1.md` — finished. Its sections 1–3 still bind the builders; its section 8 is the history. Read it only when a question reaches back. It holds: stack and versions, ground rules, design choices, the task list, the owner's answers (section 7), and the progress log (section 8).
- `docs/monsoon-concept.md` — source of truth for the design. Settled; do not reopen.
- `docs/monsoon-chart-reference.py`, `monsoon-chart-whole.jpg`, `monsoon-chart-close.jpg` — the look the sea chart must match.
- `docs/monsoon-history-check.md` section 5 — sailing windows for the wind table.
- `docs/monsoon-patrons.md` — the patron design behind milestone 2. Quote from it in briefs; agents do not read it.

## One planner, a builder and a checker for each task

Agreed with the owner on 2026-12-22, to keep every context small. Before that a long-lived session called "Monsoon - Builder" did the building and the planner did the checking itself; that session finishes task 21 and is then retired.

- **The planner** (this session) plans, writes briefs, decides what the reports raise, keeps the progress log, and shows the owner what is owed. It does not write game code, and it does not read whole diffs or run the long tests itself.
- **A builder** for each task: the Agent tool, `subagent_type: "general-purpose"`, `model: "sonnet"`. Never `isolation: "worktree"` (worktrees are banned).
- **A checker** for each task, started fresh after the builder has reported, the same way. It does plan section 5: reads the whole diff of the task's files, runs `npm run check` and `npm run test:screens`, breaks each new rule by hand (copy the file to its scratchpad, change one line, run the rule tests, restore) and confirms a test fails, searches `src/` for tuning numbers that should be data, and looks at every picture. Give it the task's text and the list of files the builder named, **not** the builder's opinion of its own work. It changes no source file except to restore one it broke. It reports: what passed, each rule break and whether a test caught it, each fault with the failing output, and the path of each picture worth the planner's own look.
- Faults go back to a builder (continue the same one with SendMessage while it still holds the task, or a fresh one with a self-contained brief). A task has passed only when a checker's report is clean or the planner has decided each remaining point and recorded it.
- Agents see only `CLAUDE.md`, the repo, and their brief. Each brief names the task number in the plan, repeats its Build / Tests / Done text, and names every file under `docs/` to read (normally sections 1–3 of both plans and nothing more). Quote the parts of the concept, the history check or the chart reference that a task needs instead of sending an agent to the whole file. Ask for the full report to be written to `reports/m2-task-N-build.md` or `reports/m2-task-N-check.md` as well as returned, so it outlives a cleared planner.
- Agents run no git commands and start no agents of their own. One builder at a time: two agents changing the tree at once will break each other's test runs.
- An agent belongs to this session. If the owner clears the planner while one is working, that work stops. After each task is logged, tell the owner it is a safe moment to clear.

## For a later talk with the owner

Ideas the owner has raised to talk over, not asked for. Do not build or plan them; bring them up when a milestone ends and the next scope is being chosen.

- **Discovering new ports (raised 2026-12-24).** In some games the owner has played, finding ports not known at the start was interesting. At present all twelve ports are on the chart from day one. The owner said: "We don't have to do it, just want to talk about it."

## Working with the owner

- Never ask the owner to picture something: show a screenshot (give the full path) or one exact command to run.
- Number questions. One exact command when the owner must run something, no alternatives. Say exactly where anything new was saved.
- The owner wants progress over planning. Pick sensible defaults, put them in data, move on.
- Commits only when the owner asks; the exact procedure is in plan section 7, item 1.
- The planner runs the simulated careers (`npm run career-runs`) and the screen tests, not the owner.
- `BANNED_JARGON.md` in the project root binds every reply, brief and report. Each brief tells the agent to read it.
