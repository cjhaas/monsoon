import type { Offer } from './favours.ts';
import type { PropertyTier } from './patrons-schema.ts';

/** What wears a hull at sea. */
export type HullCause = 'gale' | 'closed' | 'both';

/** Things that happened, in time passing or by a command, for the screens to report. */
export type SimEvent =
  | { type: 'arrived'; port: string }
  | { type: 'reachedPoint' }
  /**
   * A gale, a closed coast or both wore the hull by `points` in the day that ended. `coast` is
   * the closed zone's name, given when the coast was a cause. Never saved.
   */
  | { type: 'hullDamaged'; points: number; cause: HullCause; coast?: string }
  | { type: 'crewDied'; count: number; cause: 'hunger' | 'thirst' }
  | { type: 'crewLeft'; count: number }
  | { type: 'wagesUnpaid'; owed: number }
  /** Standing with a patron has reached `band`, or fallen out of it. */
  | { type: 'bandGained' | 'bandLost'; patron: string; shownAs: string; band: string; bandName: string }
  /** What a patron has on offer at an audience, and whether a favour of theirs is already held. */
  /** `debt` is given when silver is owed to the house, and then there is nothing else to say. */
  | { type: 'audience'; patron: string; shownAs: string; offer: Offer | null; holding: boolean; debt?: number }
  | { type: 'favourAccepted'; patron: string; shownAs: string; favour: number }
  | { type: 'favourDeclined'; patron: string; shownAs: string }
  /** A favour held in an older save that the rules no longer allow, dropped as the save was opened. */
  | { type: 'favourWithdrawn'; patron: string; shownAs: string }
  | { type: 'titleGiven'; patron: string; shownAs: string; title: string }
  | { type: 'propertyBought'; patron: string; shownAs: string; tier: PropertyTier; name: string; price: number }
  /** A year's yield from all property held, paid on 1 January. */
  | { type: 'yieldPaid'; silver: number; properties: number }
  /** `standing` is the points gained, or those lost by a failure. `paid` is the sum brought back for a house\u2019s goods. */
  | { type: 'favourDone'; patron: string; shownAs: string; favour: number; payment: number; standing: number; paid?: number }
  | { type: 'favourFailed'; patron: string; shownAs: string; favour: number; standing: number }
  /** A house\u2019s goods put in the hold, and the sum to be brought back for them. */
  | { type: 'goodsAboard'; patron: string; shownAs: string; favour: number; good: string; units: number; sum: number }
  | { type: 'debtBegun' | 'debtPaid'; patron: string; shownAs: string; silver: number }
  /** An envoy\u2019s party comes aboard bound for `port`, or goes ashore there and the reply is aboard. */
  | { type: 'envoyAboard' | 'envoyAshore'; patron: string; shownAs: string; favour: number; port: string }
  | { type: 'replyDelivered'; patron: string; shownAs: string; favour: number; payment: number; standing: number }
  /** If the party was still aboard it goes ashore, and its room is free at once. */
  | { type: 'envoyFailed'; patron: string; shownAs: string; favour: number; standing: number; partyAboard: boolean }
  | { type: 'stayAwayKept' | 'stayAwayBroken'; patron: string; shownAs: string; favour: number; port: string; standing: number }
  | { type: 'retired' }
  /** `settled` is what was owed, which the merchant paid off; 0 when nothing was. */
  | { type: 'stakeGiven'; silver: number; settled: number };
