import { runnerImport } from 'vite';

/** Loads the TypeScript behind `npm run eval` the way the app's own build does, and runs it. */
const { module } = await runnerImport(new URL('main.ts', import.meta.url).pathname, { configFile: false, logLevel: 'error' });
process.exitCode = await module.main(process.argv.slice(2));
