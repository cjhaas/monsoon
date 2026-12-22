# Monsoon

A trading and voyaging game on the Indian Ocean from 1480. Built for the owner's own use on Windows. The owner plays the game and does not read the code.

## Which session you are

- **"Monsoon - Planner"**: read `docs/planner.md` now, before anything else.
- **A builder or a checker started by the planner** (your brief says which): you do one task from that brief and nothing else. Read `docs/plan-milestone-1.md` sections 1–3 only (they end where "## 4. Tasks" begins), then the files the brief names. Do not read anything else under `docs/` unless the brief names it. Run no git commands. Start no agents of your own.
- **"Monsoon - Builder"** (a separate session, being retired after task 21): the same rules as a builder above.

## Ground rules for code (full list in plan section 2)

- `src/sim/` is pure logic: no DOM, Electron, `Date`, or `Math.random`. Deterministic, seeded, fixed time step.
- Every tunable number lives in `data/*.json`, checked by a schema at startup.
- The simulation changes only through `dispatch(state, command)`.
- Every game rule has a test that fails when the rule is broken.
- Never use the word "dhow" in the game.

## Environment facts

- WSL2 with Node 22.19; Windows 11 with `powershell.exe` reachable from WSL. `DISPLAY=:0` (WSLg) is available for running Electron under Playwright; there is no Xvfb and no Wine.
- The Windows profile folder (`%USERPROFILE%`) can contain a space and a dot, for example `C:\Users\Some User.DOMAIN`; the scripts ask `powershell.exe` for it and quote every path. The desktop is `%USERPROFILE%\Desktop`.
- typescript-eslint does not support TypeScript 7, so there is no ESLint.
- Playwright needs `npx playwright install chromium` once for 1.66.1 (older builds are cached; system libraries are present).
- Electron under Playwright on Linux needs `--no-sandbox` in tests only.
