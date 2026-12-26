import { buildWorld, type BuildResult, type RawFiles } from '../sim/index.ts';
import { startScreenProblems } from './start-screen.ts';

/** buildWorld, with anything it throws given as a problem, so the page can always show why. */
export function loadWorld(files: RawFiles): BuildResult {
  try {
    const built = buildWorld(files);
    const own = startScreenProblems();
    if (own.length === 0) return built;
    return { ok: false, problems: [...(built.ok ? [] : built.problems), ...own] };
  } catch (error) {
    return { ok: false, problems: [`The game data cannot be read: ${(error as Error).message}`] };
  }
}
