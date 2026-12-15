/** These read-only cases share one parsed manifest in a single Node worker. */
import { atlasTests } from './test-files.mjs';
for (const file of atlasTests) await import('../tests/' + file);
