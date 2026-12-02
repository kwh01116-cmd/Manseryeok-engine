import { readFile } from 'node:fs/promises';
import { openEngineSdk } from '../../../engine.mjs';

const [manifestSha256, dataDirectory, view = 'READ_MODEL'] = process.argv.slice(2);
const requestFile = new URL('../../../e6/docs/contracts/examples/engine-e6-request-v1.json', import.meta.url);
const request = JSON.parse(await readFile(requestFile, 'utf8'));
const sdk = await openEngineSdk({ manifestSha256, dataDirectory });
try {
  const result = sdk.calculate(request, view);
  process.stdout.write(JSON.stringify(result) + '\n');
} finally {
  sdk.close();
}
