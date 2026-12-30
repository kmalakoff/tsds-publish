import Module from 'module';
import { bind } from 'node-version-call';
import path from 'path';
import type { CommandOptions } from 'tsds-lib';
import url from 'url';

const major = +process.versions.node.split('.')[0];
// `node -e`, `node -p` and stdin scripts define require and __filename as globals, so a typeof check alone
// sends the ESM build down the CJS branch there; only the CJS build has module-scoped bindings that differ from the globals.
const _require = typeof require !== 'undefined' && require !== global.require ? require : Module.createRequire(import.meta.url);
const __dirname = path.dirname(typeof __filename !== 'undefined' && __filename !== global.__filename ? __filename : url.fileURLToPath(import.meta.url));
const dist = path.join(__dirname, '..', '..');

import type { HasChangedCallback } from '../types.ts';

function run(options: CommandOptions, callback: HasChangedCallback) {
  const cwd: string = (options.cwd as string) || process.cwd();
  const { needsPublish } = _require('npm-needs-publish');

  needsPublish({ cwd })
    .then((result: { needsPublish: boolean; reason: string }) => {
      callback(undefined, {
        changed: result.needsPublish,
        reason: result.reason,
      });
    })
    .catch(callback);
}

type hasChangedFunction = (options: CommandOptions, callback: HasChangedCallback) => void;

const worker = (major >= 20 ? run : bind('>=20', path.join(dist, 'cjs', 'lib', 'has-changed.js'), { callbacks: true })) as hasChangedFunction;

export default function hasChanged(options: CommandOptions, callback: HasChangedCallback): void {
  worker(options, callback);
}
