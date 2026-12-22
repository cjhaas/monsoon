import { buildWorld, type BuildResult, type RawFiles } from '../sim/index.ts';

/** buildWorld, with anything it throws given as a problem, so the page can always show why. */
export function loadWorld(files: RawFiles): BuildResult {
  try {
    return buildWorld(files);
  } catch (error) {
    return { ok: false, problems: [`The game data cannot be read: ${(error as Error).message}`] };
  }
}
