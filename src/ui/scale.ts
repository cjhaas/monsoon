export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;

export interface StageFit {
  scale: number;
  left: number;
  top: number;
}

/** The largest size at which the whole stage fits the window, and where to centre it. */
export function fitStage(width: number, height: number): StageFit {
  const scale = Math.max(0, Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT));
  return { scale, left: (width - STAGE_WIDTH * scale) / 2, top: (height - STAGE_HEIGHT * scale) / 2 };
}
