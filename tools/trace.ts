// Career trace: node tools/trace.ts <player> <seed> <port> <years>
import { careerRunsWorld } from './career-runs/world.ts';
import { readSettings } from './career-runs/settings.ts';
import { makePlayer } from './career-runs/players.ts';
import { newGame, dispatch, legalCommands, fromDayNumber, formatDate } from '../src/sim/index.ts';
const [name, seed, port, years] = process.argv.slice(2);
const world = careerRunsWorld(); const settings = readSettings();
const made = newGame(world, Number(seed), port); if (!made.ok) throw new Error(made.reason);
const s = made.state; const player = makePlayer(name as any, Number(seed), port!, settings);
const spd = world.config.stepsPerDay; const end = Number(years) * 365 * spd;
let sleeps = 0;
const when = () => formatDate(fromDayNumber(Math.floor(s.step / spd), world.config.startDate));
while (s.step < end) {
  const listed = legalCommands(s, world);
  const c = player({ world, state: s, listed } as any);
  const before = s.step;
  if (c.type === 'sleep') sleeps++; else if (c.type !== 'advanceTime') {
    if (sleeps) console.log(`   ...slept ${sleeps}`); sleeps = 0;
    console.log(`${when().padEnd(18)} silver ${String(s.silver).padStart(7)} crew ${s.ship.crew} ${s.ship.type} ${JSON.stringify(c)}`);
  }
  const r = dispatch(s, c, world);
  if (!r.ok) { console.log('REFUSED', r.reason); break; }
  for (const e of r.events) if (['arrived','crewDied','crewLeft','stakeGiven'].includes(e.type)) console.log(`${when().padEnd(18)}   ${JSON.stringify(e)}`);
  if (s.step === before && c.type === 'advanceTime') break;
}
console.log(when(), 'silver', s.silver, 'owed', s.owed);
