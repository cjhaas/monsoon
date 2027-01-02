import { screenFor, type Screen } from '../app.ts';
import { keyed } from '../button-keys.ts';
import { CONTINUE_RETIRED } from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import { openHelp } from '../help.ts';
import { openSaved } from '../open-saved.ts';
import { newestSaved } from '../saved.ts';

export const titleScreen: Screen = (root, app, show) => {
  // Coming here puts the game down, saving it first. It is kept until that has worked.
  const left = app.state;
  app.leave();
  let open = true;

  const newGame = button('New game', () => show('newGame'));
  const resume = button('Continue', () => undefined);
  resume.disabled = true;
  const reason = element('p', { className: 'reason', id: 'continue-reason', text: 'Looking for saved games…' });
  resume.setAttribute('aria-describedby', reason.id);
  const load = keyed(button('Load', () => show('load')), 'load');
  const buttons = [newGame, resume, reason, load, keyed(button('Help', () => openHelp(root, app), 'quiet'), 'help')];
  const { host } = app;
  if (host.quit) buttons.push(button('Quit', () => void app.quit(), 'quiet'));

  const clear = mount(
    root,
    element('h1', { text: 'Monsoon' }),
    element('p', { className: 'subtitle', text: 'The Indian Ocean, 1480' }),
    ...buttons,
  );
  newGame.focus();

  void app.settled().then(() => {
    if (!open || left === null || app.saveProblem === null) return;
    const back = button('Return to the game', () => {
      app.begin(left, true);
      show(screenFor(left));
    });
    newGame.before(
      element('p', { id: 'save-problem', className: 'warning', text: `⚠ ${app.saveProblem}` }),
      back,
    );
    back.focus();
  });

  // What was just put down is written before it is looked for.
  void app.settled().then(() => newestSaved(app.world, host)).then((newest) => {
    if (!open) return;
    if (!newest.ok) {
      reason.textContent = newest.reason;
      return;
    }
    reason.remove();
    resume.removeAttribute('aria-describedby');
    resume.disabled = false;
    // Not to look like a game to be played.
    if (newest.loaded.state.retired !== null) resume.textContent = CONTINUE_RETIRED;
    resume.addEventListener('click', () => openSaved(root, app, show, newest.loaded, newest.passedOver));
  });

  return () => {
    open = false;
    clear();
  };
};
