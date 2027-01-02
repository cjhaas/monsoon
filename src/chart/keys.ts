// The keys that move the map. The chart reads this table, and so does the help screen.

export const MAP_KEYS = {
  zoomIn: ['+', '='],
  zoomOut: ['-', '−'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  // Not Home, which is for following the ship.
  whole: ['0'],
} as const satisfies Record<string, readonly string[]>;
