// Where a city's name goes in the sailing view: beside its houses, on the map, and under none
// of what lies over the map. Pure, in map pixels.

export interface Rect { x: number; y: number; width: number; height: number }

export type Side = 'left' | 'right' | 'top' | 'bottom';

/** Between the name and the houses or whatever it is moved off. */
const GAP = 4;
const EDGE = 6;

const meet = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function placeName(
  houses: Rect, size: { width: number; height: number }, side: Side, map: { width: number; height: number },
  over: readonly Rect[],
): Rect {
  const { width, height } = size;
  const middle = { x: houses.x + houses.width / 2, y: houses.y + houses.height / 2 };
  const beside: Record<Side, Rect> = {
    right: { x: houses.x + houses.width + GAP, y: middle.y - height / 2, width, height },
    left: { x: houses.x - GAP - width, y: middle.y - height / 2, width, height },
    bottom: { x: middle.x - width / 2, y: houses.y + houses.height + GAP, width, height },
    top: { x: middle.x - width / 2, y: houses.y - GAP - height, width, height },
  };
  // The side the town's data gives first, as on the planning chart.
  const wanted = [beside[side], beside.right, beside.left, beside.bottom, beside.top];
  const within = (at: number, size_: number, most: number) => Math.min(Math.max(at, EDGE), most - EDGE - size_);
  const inside = (box: Rect): Rect => ({ ...box, x: within(box.x, width, map.width), y: within(box.y, height, map.height) });
  const blocked = [...over, houses];
  const clear = (box: Rect) => !blocked.some((each) => meet(box, each));
  const whole = wanted.find((box) => clear(box) && inside(box).x === box.x && inside(box).y === box.y);
  if (whole) return whole;
  // Else the clear place nearest the town, shifted along an edge of the map or of what is in the way.
  const shifted = wanted.flatMap((box) => [box, ...blocked.flatMap((each) => [
    { ...box, x: each.x - GAP - width },
    { ...box, x: each.x + each.width + GAP },
    { ...box, y: each.y - GAP - height },
    { ...box, y: each.y + each.height + GAP },
  ])]).map(inside).filter(clear);
  const away = (box: Rect) => Math.hypot(box.x + width / 2 - middle.x, box.y + height / 2 - middle.y);
  return shifted.sort((a, b) => away(a) - away(b))[0] ?? inside(wanted[0]!);
}
