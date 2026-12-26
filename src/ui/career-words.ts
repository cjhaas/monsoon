// What is said of property, age, retirement and the life summary, and their help. The
// figures are the game's own; only the words are here.

import {
  calendarYear, type LifeSummary, type PatronSummary, type PropertyRow, type PropertyTier, type RetirementForecast,
  type World,
} from '../sim/index.ts';
import { dayWords } from './sailing-words.ts';
import { silverWords } from './words.ts';

export const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const listed = (parts: readonly string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

export const ageWords = (age: number) => `aged ${age}`;

/** Silver that may be below nothing, with its sign. */
export const signedSilverWords = (silver: number) => (silver < 0 ? `\u2212${silverWords(-silver)}` : silverWords(silver));

// --- Property ---

export const TIER_WORDS: Readonly<Record<PropertyTier, string>> = { house: 'House', compound: 'Compound', land: 'Land' };

const EXPOSURE_WORDS: Readonly<Record<PropertyRow['exposure'], string>> = {
  town: 'in the town', shore: 'on the shore', inland: 'inland',
};
const TENURE_WORDS: Readonly<Record<PropertyRow['tenure'], string>> = {
  atPleasure: 'held at the ruler\u2019s pleasure', heritable: 'passes to your heirs',
};

export const rowHeading = (row: PropertyRow) => `${TIER_WORDS[row.tier]}: ${row.name}`;
export const placeWords = (row: PropertyRow) => `${capital(EXPOSURE_WORDS[row.exposure])} \u00b7 ${TENURE_WORDS[row.tenure]}`;
export const heldWords = (year: number) => `\u2713 Yours since ${year}`;
export const buyQuestionWords = (row: PropertyRow) => `Buy ${row.name} for ${silverWords(row.price)}?`;
export const titleHeldWords = (title: string) => `You hold the title ${title}.`;
export const PROPERTY_SCREEN = 'Property';
export const PRICE_LABEL = 'Price';
export const YIELD_LABEL = 'Yearly yield';
export const YIELD_NOTE = 'every 1 January';
/** The button carries the sum; the card says of what. */
export const buyButtonWords = (row: PropertyRow) => `Buy: ${silverWords(row.price)}`;
export const buyLabelWords = (row: PropertyRow) => `Buy ${row.name}`;
export const BUY_IT = 'Buy it';
export const CANCEL = 'Cancel';
export const BACK_TO_AUDIENCE = 'Back to the audience';

export const RETIRE_HEADING = 'Retire from the sea?';
export const RETIRE_FOR_GOOD = 'Retire for good';
export const NOT_YET = 'Not yet';
export const IF_TODAY = 'If you retire today';
export const LIFE_HEADING = 'The life of a captain';
export const BACK_TO_TITLE = 'Back to the title screen';

// --- Retirement ---

export const lastYearWords = 'This is your last year at sea.';
export const overInPortWords = (lastYear: number) =>
  `\u26a0 The year ${lastYear} is past. Your sailing days are over: it is time to retire.`;
export const overAtSeaWords = (lastYear: number) => `\u26a0 The year ${lastYear} is past: make for a port.`;
export const overFavourWords = 'Your sailing days are over: nothing more can be done for this.';

/** What the captain is told before retiring. */
export function retireWords({ favoursGivenUp, newDebts }: RetirementForecast): string[] {
  const debts = listed(newDebts.map(({ shownAs, silver }) => `${silverWords(silver)} to ${shownAs}`));
  return [
    'The career ends for good. It can be read afterward, but never played on.',
    ...(favoursGivenUp === 0 ? [] : [
      favoursGivenUp === 1
        ? 'The favor you still hold is given up, with no loss of standing and nothing paid for it.'
        : `The ${favoursGivenUp} favors you still hold are given up, with no loss of standing and nothing paid for them.`,
    ]),
    ...(newDebts.length === 0 ? [] : [`What you have not yet paid for a house\u2019s goods becomes a debt: ${debts}.`]),
    'Silver less debts is what counts. Your ship, cargo and supplies count for nothing.',
  ];
}

// --- The life summary ---

export const RETIRED_WORDS = 'This captain has retired. The career cannot be played on.';
export const retiredSlotWords = (year: number) => `Retired ${year}`;
export const CONTINUE_RETIRED = 'Continue: the life of a retired captain';
/** For the Autosave while it holds nothing but a career that has a row of its own. */
export const AUTOSAVE_HOLDS_RETIRED = 'Holds the retired career listed below.';
export const loadCareerLabel = (summary: string) => `Load the career: ${summary}`;

/** "1480 to 1512 · 31 years at sea · aged 51". */
export function lifeSpanWords(world: World, summary: LifeSummary): string {
  const [from, to] = [calendarYear(world, summary.startDay), calendarYear(world, summary.endDay)];
  const { years, days } = summary.yearsAtSea;
  const atSea = years === 0 ? dayWords(days) : `${years} ${years === 1 ? 'year' : 'years'}`;
  return `${from === to ? from : `${from} to ${to}`} \u00b7 ${atSea} at sea \u00b7 ${ageWords(summary.age)}`;
}

export const homeWords = ({ home }: LifeSummary) =>
  home === null ? 'You have no home of your own.' : `Your home: ${home.name}, held from ${home.shownAs}.`;

export interface Figure {
  id: string;
  term: string;
  value: string;
  loss?: boolean;
}

export function figureWords(summary: LifeSummary): Figure[] {
  const { favours, silver, debts, worth } = summary;
  return [
    { id: 'ports', term: 'Ports called at', value: `${summary.portsCalled} of ${summary.portsInAll}` },
    { id: 'voyages', term: 'Voyages', value: summary.voyages.toLocaleString('en-GB') },
    { id: 'done', term: 'Favors done', value: favours.great === 0 ? `${favours.done}` : `${favours.done} (${favours.great} great)` },
    { id: 'failed', term: 'Favors failed', value: `${favours.failed}` },
    { id: 'silver', term: 'Silver', value: silverWords(silver) },
    ...(debts === 0 ? [] : [
      { id: 'debts', term: 'Debts', value: silverWords(debts), loss: true },
      { id: 'worth', term: 'Silver less debts', value: signedSilverWords(worth), loss: worth < 0 },
    ]),
    { id: 'yield', term: 'Yearly yield', value: silverWords(summary.yearlyYield) },
  ];
}

export const HOUSE_HEADINGS = ['Court', 'Standing', 'Title', 'Property held', 'Debt'] as const;

/** One house\u2019s line of the table, in the order of the headings. */
export function houseWords(house: PatronSummary): string[] {
  return [
    capital(house.shownAs),
    house.band.name,
    house.title ?? '\u2014',
    house.properties.length === 0 ? '\u2014' : capital(listed(house.properties.map(({ tier }) => TIER_WORDS[tier].toLowerCase()))),
    house.debt === 0 ? '\u2014' : silverWords(house.debt),
  ];
}

/** A house where nothing was made of the captain\u2019s life. */
export const houseUntouched = (house: PatronSummary) =>
  house.band.id === 'stranger' && house.title === null && house.properties.length === 0 && house.debt === 0;

// --- Help ---

export function careerHelp(world: World): readonly { heading: string; lines: string[] }[] {
  const { patrons, career } = world;
  const band = (id: string) => patrons.bands.find((each) => each.id === id)!.name;
  const { house, compound, land } = patrons.propertyBands;
  const great = patrons.landGreatFavours === 1 ? 'a great favor' : `${patrons.landGreatFavours} great favors`;
  return [
    {
      heading: 'Property and titles',
      lines: [
        `Each court may sell you three things: a house once you are ${band(house)} there, a compound once ${band(compound)}, and land once ${band(land)} and after ${great} done for it. Nothing is sold while you owe that court.`,
        'Property pays its yield every 1 January while the career lasts, and is kept for good.',
        `A title is given at an audience once you are ${band(patrons.favouredFromBand)} there, and is kept for good.`,
      ],
    },
    {
      heading: 'Age and retirement',
      lines: [
        `You are ${career.startAge} on the first day, and a year older on each anniversary. You may retire in any port.`,
        `The career ends with the year ${career.careerLastYear}. After it, a ship at sea may sail on to port, and in port nothing is left but to retire.`,
        'A retired career is kept in the list of saved games, after your other saves. It can be read but not played, and later games do not replace it.',
      ],
    },
    {
      heading: 'What counts at the end',
      lines: [
        'Your property, your titles, and your silver less what you owe. Your ship, cargo and supplies count for nothing.',
        'Together they decide what is said of your life.',
      ],
    },
  ];
}
