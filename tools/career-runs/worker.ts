// Plays careers as they are sent, for run-all.ts.

import { parentPort, workerData } from 'node:worker_threads';
import { playAndReplay, type CareerSpec } from './career.ts';
import type { CareerRunsSettings } from './settings.ts';
import { careerRunsWorld } from './world.ts';

const { settings } = workerData as { settings: CareerRunsSettings };
const world = careerRunsWorld();

parentPort!.on('message', ({ index, spec, replay }: { index: number; spec: CareerSpec; replay: boolean }) => {
  parentPort!.postMessage({ index, result: playAndReplay(world, settings, spec, replay) });
});
