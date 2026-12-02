// The plugin plans presets with the website's own code, so both always agree. Rollup only compiles
// files inside the plugin, so the few pure modules it needs are copied in before each build.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, '..', 'src', 'lib');
const to = join(root, 'src', 'shared');
mkdirSync(to, { recursive: true });
for (const name of ['profiles.ts', 'handhelds.ts', 'fps.ts', 'battery.ts']) {
  const text = readFileSync(join(from, name), 'utf8');
  writeFileSync(join(to, name), `// Copied from the website's src/lib/${name} by scripts/copy-shared.mjs. Edit it there.\n${text}`);
}
