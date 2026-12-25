# Monsoon

A trading and voyaging game on the Indian Ocean from 1480. Built for the owner's own use on Windows. The owner plays the game and does not read the code.

## Which session you are

- **"Monsoon - Planner"**: read `docs/planner.md` now, before anything else.
- **A builder or a checker started by the planner** (your brief says which): you do one task from that brief and nothing else. Read `docs/plan-milestone-1.md` sections 1–3 only (they end where "## 4. Tasks" begins), then `docs/plan-milestone-2.md` sections 1–3 only, then the files the brief names. Do not read anything else under `docs/` unless the brief names it. Run no git commands. Start no agents of your own.

## Words not to use

Every session, builders and checkers included, reads `BANNED_JARGON.md` in the project root before writing anything: a reply, a brief, a report, a doc or a comment. It lists terms the owner has called out in this project, what each one meant, and what to say instead. "Soak" is banned: say "simulated careers" and "scripted player". The identifiers that carried it were renamed on 2026-12-24: the simulated careers are run by `npm run career-runs`, from `tools/career-runs/`, with settings in `data/career-runs.json` and reports in `reports/career-runs*.md`.

## Ground rules for code (full list in section 2 of each plan)

- `src/sim/` is pure logic: no DOM, Electron, `Date`, or `Math.random`. Deterministic, seeded, fixed time step.
- Every tunable number lives in `data/*.json`, checked by a schema at startup.
- The simulation changes only through `dispatch(state, command)`.
- Every game rule has a test that fails when the rule is broken.
- Never use the word "dhow" in the game.

## Environment facts

- WSL2 with Node 22.19; Windows 11 with `powershell.exe` reachable from WSL. There is no Wine.
- `npm run test:screens` and `npm run smoke` run Electron under Xvfb (`xvfb-run`, with `WAYLAND_DISPLAY` unset so Electron uses X11), so no window opens on the owner's desktop or takes focus. Start Electron for a test only through those scripts or the same `env -u WAYLAND_DISPLAY xvfb-run -a` prefix; never on `DISPLAY=:0` (WSLg), which puts the window in front of the owner's work. `npm run test:screens:shown` is the same tests on the real desktop, for the owner to watch.
- The Windows profile folder (`%USERPROFILE%`) can contain a space and a dot, for example `C:\Users\Some User.DOMAIN`; the scripts ask `powershell.exe` for it and quote every path. The desktop is `%USERPROFILE%\Desktop`.
- typescript-eslint does not support TypeScript 7, so there is no ESLint.
- Playwright needs `npx playwright install chromium` once for 1.66.1 (older builds are cached; system libraries are present).
- Electron under Playwright on Linux needs `--no-sandbox` in tests only.
