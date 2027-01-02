// The coast’s segments, indexed, so that a place can be asked whether it is on land and how
// far it lies from the shore. Used by the rule of the closed coast and by the chart’s marks.

export type Ring = readonly (readonly number[])[];

export interface IndexedLand {
  /** The outer ring first, then any lakes. */
  rings: Ring[];
  /** Square degrees inside the outer ring. */
  area: number;
}

/** Degrees. Coast distances are not measured past this. */
const FAR = 1.5;
/** Only land at least this large, in square degrees, is indexed. */
const LARGE = 1;
const CELL = 0.5;

interface Segment { ax: number; ay: number; bx: number; by: number }

/** The coast's segments by the cells and by the rows they cross. */
export function coastIndex(coast: readonly IndexedLand[]) {
  const cells = new Map<string, Segment[]>();
  const rows = new Map<number, Segment[]>();
  const add = <K>(map: Map<K, Segment[]>, key: K, segment: Segment) => {
    const list = map.get(key);
    if (list) list.push(segment);
    else map.set(key, [segment]);
  };
  const cell = (value: number) => Math.floor(value / CELL);
  for (const land of coast) {
    if (land.area < LARGE) continue;
    for (const ring of land.rings) {
      ring.forEach((from, i) => {
        const to = ring[(i + 1) % ring.length]!;
        const segment = { ax: from[0]!, ay: from[1]!, bx: to[0]!, by: to[1]! };
        const [west, east] = [Math.min(segment.ax, segment.bx), Math.max(segment.ax, segment.bx)];
        const [south, north] = [Math.min(segment.ay, segment.by), Math.max(segment.ay, segment.by)];
        for (let y = cell(south); y <= cell(north); y += 1) {
          add(rows, y, segment);
          for (let x = cell(west); x <= cell(east); x += 1) add(cells, `${x},${y}`, segment);
        }
      });
    }
  }

  return {
    onLand(x: number, y: number): boolean {
      let inside = false;
      for (const { ax, ay, bx, by } of rows.get(cell(y)) ?? []) {
        if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      }
      return inside;
    },
    coastDistance(x: number, y: number): number {
      let least = FAR * FAR;
      for (let row = cell(y - FAR); row <= cell(y + FAR); row += 1) {
        for (let column = cell(x - FAR); column <= cell(x + FAR); column += 1) {
          // No segment in a cell further off than the best so far can be nearer.
          const dx = Math.max(column * CELL - x, 0, x - (column + 1) * CELL);
          const dy = Math.max(row * CELL - y, 0, y - (row + 1) * CELL);
          if (dx * dx + dy * dy >= least) continue;
          for (const { ax, ay, bx, by } of cells.get(`${column},${row}`) ?? []) {
            const [vx, vy] = [bx - ax, by - ay];
            const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
            least = Math.min(least, (x - ax - t * vx) ** 2 + (y - ay - t * vy) ** 2);
          }
        }
      }
      return Math.sqrt(least);
    },
  };
}
