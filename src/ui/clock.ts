// Real time into game steps. Pure, so that it can be tested without a screen.

export interface ClockRates {
  /** Real seconds to a game day at 1×. */
  secondsPerDay: number;
  stepsPerDay: number;
  /** The most steps one frame may pass, so that a long frame never makes the game leap. */
  mostSteps: number;
}

export interface Ticked {
  /** Whole steps to pass now. */
  steps: number;
  /** The part of a step left over, from 0 up to 1. */
  carry: number;
}

export function tickClock(rates: ClockRates, elapsedMs: number, speed: number, carry: number, paused: boolean): Ticked {
  if (paused) return { steps: 0, carry };
  const total = carry + (Math.max(0, elapsedMs) / 1000 / rates.secondsPerDay) * rates.stepsPerDay * speed;
  const steps = Math.floor(total);
  // What is over the cap is let go, not saved up.
  return steps > rates.mostSteps ? { steps: rates.mostSteps, carry: 0 } : { steps, carry: total - steps };
}
