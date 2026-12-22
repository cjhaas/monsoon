/** Things that happened while time passed, for the screens to report. */
export type SimEvent =
  | { type: 'arrived'; port: string }
  | { type: 'reachedPoint' }
  /** Gales or a closed coast wore the hull by `points` in the day that ended. */
  | { type: 'hullDamaged'; points: number }
  | { type: 'crewDied'; count: number; cause: 'hunger' | 'thirst' }
  | { type: 'crewLeft'; count: number }
  | { type: 'wagesUnpaid'; owed: number }
  /** `settled` is what was owed, which the merchant paid off; 0 when nothing was. */
  | { type: 'stakeGiven'; silver: number; settled: number };
