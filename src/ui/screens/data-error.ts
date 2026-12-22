import { element, mount } from '../dom.ts';

/** Shown instead of the title when the game data is not usable. */
export function dataErrorScreen(root: HTMLElement, problems: readonly string[]): () => void {
  return mount(
    root,
    element('h2', { text: 'The game data has problems' }),
    element('ul', {}, ...problems.map((problem) => element('li', { text: problem }))),
  );
}
