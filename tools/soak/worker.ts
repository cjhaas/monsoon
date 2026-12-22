// Plays careers as they are sent, for run-soak.ts.

import { parentPort, workerData } from 'node:worker_threads';
import { playAndReplay, type CareerSpec } from './career.ts';
import type { SoakSettings } from './settings.ts';
import { soakWorld } from './world.ts';

const { settings } = workerData as { settings: SoakSettings };
const world = soakWorld();

parentPort!.on('message', ({ index, spec, replay }: { index: number; spec: CareerSpec; replay: boolean }) => {
  parentPort!.postMessage({ index, result: playAndReplay(world, settings, spec, replay) });
});
