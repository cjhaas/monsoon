// Voyage days by route and departure date, full crew, ample stores. Planner's tuning tool. Usage: node tools/voyages.ts from:to ...
import { careerRunsWorld } from './career-runs/world.ts';
import { newGame, dispatch, toDayNumber } from '../src/sim/index.ts';
const world = careerRunsWorld();
const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
const start = world.config.startDate;
const dates: [number, number][] = [];
for (let m = 1; m <= 12; m++) for (const d of [1, 15]) dates.push([m, d]);
function voyage(seed: number, from: string, to: string, month: number, day: number): number | string {
  const made = newGame(world, seed, from);
  if (!made.ok) throw new Error(made.reason);
  const state = made.state;
  state.step = toDayNumber({ year: 1482, month, day }, start) * world.config.stepsPerDay;
  state.food = 100000; state.water = 100000; state.silver = 1000000;
  const set = dispatch(state, { type: 'setCourse', destination: { kind: 'port', port: to } }, world);
  if (!set.ok) return 'shut';
  const began = state.step;
  for (let i = 0; i < 300 * 4 && state.place.kind !== 'port' || i === 0; i++) {
    const r = dispatch(state, { type: 'advanceTime', steps: 1 }, world);
    if (!r.ok) return 'err:' + r.reason;
    if (state.place.kind === 'port') break;
  }
  if (state.place.kind !== 'port') return '300+';
  return (state.step - began) / world.config.stepsPerDay;
}
for (const pair of process.argv.slice(2)) {
  const [from, to] = pair.split(':') as [string, string];
  console.log(`\n${from} -> ${to}   (low / middle / high over ${seeds.length} seeds)`);
  for (const [m, d] of dates) {
    const got = seeds.map((s) => voyage(s, from, to, m, d));
    const nums = got.filter((g): g is number => typeof g === 'number').sort((a, b) => a - b);
    const other = got.filter((g) => typeof g !== 'number');
    const text = nums.length ? `${Math.round(nums[0]!)} / ${Math.round(nums[nums.length >> 1]!)} / ${Math.round(nums[nums.length - 1]!)}` : '';
    console.log(`${String(d).padStart(2)}/${String(m).padStart(2)}  ${text.padEnd(16)} ${other.length ? `${other.length}× ${other[0]}` : ''}`);
  }
}
