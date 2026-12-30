import spawn from 'cross-spawn-cb';
import fs from 'fs';
import { safeRm } from 'fs-remove-compat';
import { bind } from 'node-version-call';
import path from 'path';
import Queue from 'queue-cb';
import type { CommandCallback, CommandOptions } from 'tsds-lib';
import url from 'url';
import hasChanged from './lib/has-changed.ts';
import parseArgs from './lib/parse-args.ts';

const major = +process.versions.node.split('.')[0];
// `node -e`, `node -p` and stdin scripts define require and __filename as globals, so a typeof check alone
// sends the ESM build down the CJS branch there; only the CJS build has module-scoped bindings that differ from the globals.
const __dirname = path.dirname(typeof __filename !== 'undefined' && __filename !== global.__filename ? __filename : url.fileURLToPath(import.meta.url));
const dist = path.join(__dirname, '..');

function run(args: string[], options_: CommandOptions, callback: CommandCallback) {
  const cwd = options_.cwd || process.cwd();
  const options = { ...options_ } as CommandOptions;
  options.package = options.package || JSON.parse(fs.readFileSync(path.join(cwd as string, 'package.json'), 'utf8'));
  if (options.package?.private) {
    console.log(`Skipping ${options.package?.name}. Private`);
    return callback();
  }

  const opts = parseArgs(args);
  hasChanged(options, (err, result): void => {
    if (err) return callback(err);
    if (!result?.changed) {
      console.log(`Skipping ${options.package?.name}. ${result?.reason}`);
      callback();
      return;
    }

    console.log(`Publishing ${options.package?.name}. ${result?.reason}`);

    const queue = new Queue(1);

    // run tests
    if (!opts.yolo) {
      queue.defer((cb) => safeRm(path.join(cwd as string, 'node_modules'), (err) => cb(err)));
      queue.defer(spawn.bind(null, 'npm', ['ci'], { ...options, cwd }));
      queue.defer(spawn.bind(null, 'npm', ['test'], { ...options, cwd }));
    }

    // update the version
    const versionArgs = ['version', opts.version];
    queue.defer((cb) =>
      spawn('npm', versionArgs, options, (err) => {
        if (err) return cb(err);
        options.package = JSON.parse(fs.readFileSync(path.join(cwd as string, 'package.json'), 'utf8'));
        cb();
      })
    );

    // do publish
    // Safeguard: block actual publish in test environment without --dry-run
    if (process.env.NODE_ENV === 'test' && !opts.dryRun) {
      return callback(new Error('Cannot publish in test environment without --dry-run'));
    }
    queue.defer(spawn.bind(null, 'npm', opts.publishArgs, options));
    queue.defer((cb) => spawn('git', ['add', '.'], options, () => cb()));
    queue.defer((cb) => spawn('git', ['commit', '-m', `${options.package?.version}`], options, () => cb()));
    queue.await(callback);
  });
}

type commandFunction = (args: string[], options: CommandOptions, callback: CommandCallback) => void;

const worker = (major >= 20 ? run : bind('>=20', path.join(dist, 'cjs', 'command.js'), { callbacks: true })) as commandFunction;

export default function publish(args: string[], options: CommandOptions, callback: CommandCallback): void {
  worker(args, options, callback);
}
