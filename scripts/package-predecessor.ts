import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { packageApplication } from './package-application';

export function packagePredecessor(output: string, values: NodeJS.ProcessEnv) {
  return packageApplication(output, values, 'bounded-001');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = process.argv[2];
  if (!output || !output.endsWith('.zip')) throw Error('Supply a fresh output ZIP path');
  console.log(JSON.stringify(await packagePredecessor(output, process.env)));
}
