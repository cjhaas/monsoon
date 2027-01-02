// The smoke run, page side. It plays through the same screens and the same `app` as play
// does, and reports each step to the main process.

import { AUTOSAVE_SLOT } from '../shell/slots.ts';
import { loadVersions } from '../shell/load-slot.ts';
import { hashState, newGame } from '../sim/index.ts';
import type { MonsoonApi } from '../shell/api.ts';
import type { App, Show } from './app.ts';

const SEED = 1;
const START = 'calicut';
// Far enough off that the ship is still at sea after the steps.
const BOUND = 'mombasa';
const STEPS = 100;
const SLOT = 'slot-1';

export async function runSmoke(app: App, show: Show, host: MonsoonApi): Promise<void> {
  const smoke = host.smoke!;
  const { world } = app;
  const act = (command: Parameters<App['act']>[0]) => {
    const result = app.act(command);
    if (!result.ok) throw new Error(result.reason);
  };
  const drawn = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  let step = 'start';
  const run = async (name: string, work: () => Promise<string> | string) => {
    step = name;
    smoke.step(name, true, await work());
  };

  try {
    if (smoke.consoleError) console.error('made by MONSOON_SMOKE_CONSOLE_ERROR');
    await run('load data', () => `${world.ports.length} ports, ${world.goods.length} goods`);
    await run('new game', () => {
      const made = newGame(world, SEED, START);
      if (!made.ok) throw new Error(made.reason);
      app.begin(made.state);
      show('port');
      return `seed ${SEED} at ${START}`;
    });
    await run('set course', () => {
      act({ type: 'setCourse', destination: { kind: 'port', port: BOUND } });
      return `for ${BOUND}`;
    });
    await run(`pass ${STEPS} steps`, () => {
      const state = app.state!;
      const from = state.step;
      while (state.step - from < STEPS) {
        const before = state.step;
        act({ type: 'advanceTime', steps: Math.min(STEPS - (state.step - from), world.config.maxStepsPerCommand) });
        if (state.step === before) throw new Error(`time stopped at step ${before}`);
      }
      return `at step ${state.step}, ${state.place.kind === 'port' ? `in ${state.place.port}` : 'at sea'}`;
    });
    await run('save', async () => {
      // Twice, so that the second moves a save aside: the renames a player's saves go through.
      for (let i = 0; i < 2; i += 1) {
        const result = await app.saveTo(SLOT);
        if (!result.ok) throw new Error(result.reason);
      }
      await app.settled();
      if (app.saveProblem !== null) throw new Error(app.saveProblem);
      return `twice to ${SLOT}, ${AUTOSAVE_SLOT} as the game saw fit`;
    });
    await run('load', async () => {
      const wanted = hashState(app.state);
      const versions = await host.saves.read(SLOT);
      const loaded = loadVersions(world, versions);
      if (!loaded.ok) throw new Error(loaded.reason);
      if (loaded.version !== 'latest') throw new Error(`only version ${loaded.version} could be read`);
      if (smoke.changeLoad) loaded.state.silver += 1;
      if (hashState(loaded.state) !== wanted) throw new Error('the game loaded is not the game saved');
      app.begin(loaded.state);
      return `hash ${wanted} of ${versions.length} versions`;
    });
    await run('draw the chart', async () => {
      app.clock.paused = true;
      show('sea');
      await document.fonts.ready;
      await drawn();
      show('chart');
      await drawn();
      return 'drawn';
    });
  } catch (error) {
    smoke.step(step, false, (error as Error).message);
  }
  smoke.finish();
}
