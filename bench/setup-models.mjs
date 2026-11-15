// Legt für jedes Basismodell eine Variante "lc-*" mit festem num_ctx an (ollama create).
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MODELS, pick } from './models.mjs';

const installed = execFileSync('ollama', ['list'], { encoding: 'utf8' });
const dir = mkdtempSync(join(tmpdir(), 'lc-modelfiles-'));

for (const m of pick(process.argv)) {
  if (!installed.includes(m.base)) {
    console.log(`SKIP ${m.name}: Basismodell ${m.base} nicht installiert`);
    continue;
  }
  const file = join(dir, `${m.name}.Modelfile`);
  writeFileSync(file, `FROM ${m.base}\nPARAMETER num_ctx ${m.ctx}\n`);
  execFileSync('ollama', ['create', m.name, '-f', file], { stdio: 'inherit' });
  console.log(`OK   ${m.name} (num_ctx ${m.ctx})`);
}
