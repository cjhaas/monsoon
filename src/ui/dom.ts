/** An element with a class and text, and its children. Text is set as text, never as HTML. */
export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: { className?: string; text?: string; id?: string } = {},
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (options.className !== undefined) made.className = options.className;
  if (options.id !== undefined) made.id = options.id;
  if (options.text !== undefined) made.textContent = options.text;
  made.append(...children);
  return made;
}

export function button(text: string, onClick: () => void, className?: string): HTMLButtonElement {
  const made = element('button', className === undefined ? { text } : { text, className });
  made.type = 'button';
  made.addEventListener('click', onClick);
  return made;
}

/** A number chosen with − and +, or typed: whole and at least 1. */
export function counter(name: string, onChange: () => void) {
  let value = 1;
  const box = element('input', { className: 'quantity' });
  box.inputMode = 'numeric';
  box.value = '1';
  box.setAttribute('aria-label', name);
  const set = (to: number) => {
    value = Math.max(1, to);
    box.value = String(value);
    onChange();
  };
  box.addEventListener('input', () => {
    const typed = Number.parseInt(box.value, 10);
    value = Number.isSafeInteger(typed) && typed > 0 ? typed : 1;
    onChange();
  });
  box.addEventListener('change', () => set(value));
  const less = button('−', () => set(value - 1), 'quiet small');
  const more = button('+', () => set(value + 1), 'quiet small');
  less.setAttribute('aria-label', `One less: ${name}`);
  more.setAttribute('aria-label', `One more: ${name}`);
  return { group: element('div', { className: 'amount' }, less, box, more), set, value: () => value };
}

/** The layers laid over screens, the topmost last: only it hears the keys. */
const layers: HTMLElement[] = [];

/** Whether a cover lies over the screen: a screen\u2019s own keys must then leave the key to it. */
export const covered = () => layers.length > 0;

/**
 * Lays a cover over what is on the root, which keeps everything as it was but cannot be used.
 * Escape calls `onEscape`. Returns what takes the cover off again.
 */
export function overlay(root: HTMLElement, onEscape: () => void, ...children: Node[]): () => void {
  const under = [...root.children].filter((child): child is HTMLElement => child instanceof HTMLElement && !child.inert);
  const cover = element('div', { className: 'overlay' }, ...children);
  const keys = new AbortController();
  // Ahead of the keys of whatever is underneath, which must not act behind the cover.
  window.addEventListener('keydown', (event) => {
    if (layers.at(-1) !== cover) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onEscape();
    }
  }, { signal: keys.signal, capture: true });
  under.forEach((each) => (each.inert = true));
  layers.push(cover);
  root.append(cover);
  return () => {
    keys.abort();
    layers.splice(layers.indexOf(cover), 1);
    cover.remove();
    under.forEach((each) => (each.inert = false));
  };
}

/** Puts a screen on the root and returns what takes it off again. */
export function mount(root: HTMLElement, ...children: Node[]): () => void {
  const screen = element('div', { className: 'screen' }, ...children);
  root.append(screen);
  return () => screen.remove();
}
