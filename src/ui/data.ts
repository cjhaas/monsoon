// The data files, built into the page.

import career from '../../data/career.json';
import chart from '../../data/chart.json';
import config from '../../data/config.json';
import economy from '../../data/economy.json';
import goods from '../../data/goods.json';
import harbour from '../../data/harbour.json';
import meetings from '../../data/meetings.json';
import reefs from '../../data/reefs.json';
import grid from '../../data/map/grid.json';
import coast from '../../data/map/coast-10m.json';
import patrons from '../../data/patrons.json';
import ports from '../../data/ports.json';
import sailing from '../../data/sailing.json';
import settlements from '../../data/settlements.json';
import ships from '../../data/ships.json';
import upkeep from '../../data/upkeep.json';
import wind from '../../data/wind.json';
import type { DataFile } from '../sim/index.ts';

export const DATA: Record<DataFile, unknown> = {
  'config.json': config,
  'ports.json': ports,
  'goods.json': goods,
  'ships.json': ships,
  'map/grid.json': grid,
  'wind.json': wind,
  'sailing.json': sailing,
  'upkeep.json': upkeep,
  'economy.json': economy,
  'harbour.json': harbour,
  'chart.json': chart,
  'patrons.json': patrons,
  'career.json': career,
  'settlements.json': settlements,
  'meetings.json': meetings,
  'reefs.json': reefs,
  'map/coast-10m.json': coast,
};
