import {realpathSync} from 'node:fs';
import {realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

// Explicit POKE_LAB_ROOT wins; otherwise resolve against this package, never the caller's cwd.
const packageRoot = fileURLToPath(new URL('..', import.meta.url));
export const workspaceRoot = () => realpath(process.env.POKE_LAB_ROOT ?? packageRoot);
export const workspaceRootSync = () => realpathSync(process.env.POKE_LAB_ROOT ?? packageRoot);
