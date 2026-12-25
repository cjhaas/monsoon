# Banned Jargon

Words and phrases caught in this project that stand in for a plain noun the
reader then has to reconstruct. The global `~/.claude/CLAUDE.md` bans a
team-wide list (slice, seam, vendored, shipped, sprint, spike, surface-as-verb,
…); this file is for terms caught **here**, in Monsoon work.

Every session reads this file: the planner, and every builder and checker it
starts. It binds replies to the owner, briefs, reports, `CLAUDE.md`, everything
under `docs/`, code comments and test names.

Rules:
- One entry per term: what was said, what it actually meant, what to say instead.
- An entry is added when the owner calls a term out, or when a term is noticed
  before he has to.
- The test is the same one the global file uses: would this word appear in a
  spec, a man page, or an RFC? If it only appears in a pitch deck or a Slack
  thread, it does not belong here either.
- A banned word inside an identifier that already exists (a folder, a file name,
  an npm script, a function) is not prose. Write the identifier in backticks
  where a reader needs it to run or find something, and describe the thing in
  plain words beside it.

This is separate from the ban on the word "dhow" in the game itself (see
`CLAUDE.md`), which is about the game's text, not about jargon.

---

## "soak" ("the soak", "soak test", "short soak", "full soak", "soak player")

**Meant:** playing thousands of whole careers by program, with no screen, to do
two things: check that no rule of the game is broken on any day of any career,
and gather figures (wealth, favours done, property held) to tune the game from.
The captains in those careers are scripted players (`ledger-trader`,
`season-trader`, `waiter`, `random`, `courtier`). "The short soak" was the
45-career run inside `npm run check`; "the full soak" was the 2,000-career run
that takes over two hours.

**Why it's out:** "soak test" is borrowed from hardware testing, where a device
is left running under load for a long time to see whether it fails. Nothing here
is left running under load: careers are played to the end and counted. The word
tells the reader neither what is run (careers), nor by whom (scripted players),
nor why (rule checks and tuning figures). Called out by the owner on
2026-12-24.

**Say instead:** name what is run and how much of it.
- "the soak" → "the simulated careers", "the career simulation"
- "the short soak" → "the 45-career run inside `npm run check`"
- "the full soak" → "the full run of 2,000 simulated careers"
- "soak player", "the soak's courtier" → "scripted player", "the scripted
  courtier"
- "soak checks" → "the checks made on every simulated career"
- "soak report" → "the report of the simulated careers"

**Status:** banned in prose from 2026-12-24. The identifiers were renamed the
same day at the owner's request: `npm run career-runs`, `tools/career-runs/`,
`tests/career-runs/`, `data/career-runs.json`, `reports/career-runs.md`,
`reports/career-runs-full.md`, `reports/career-runs-courtier.md`, and the names
inside the code (`reports/m2-rename-build.md` lists each old and new name). No
code, test name or comment carries the word now. Existing prose still does:
`docs/plan-milestone-1.md`, `docs/plan-milestone-2.md` (the task list and the
progress log, which also give the old command and paths), `docs/monsoon-concept.md`,
`docs/monsoon-patrons.md`, and the older reports and briefs under `reports/`.
New text does not use it; the old text is rewritten when it is next touched, not
in a pass of its own.
