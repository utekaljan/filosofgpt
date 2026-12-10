'use strict';

const { spawnSync } = require('node:child_process');
const { projectRoot } = require('../lib/corpus-pipeline');

const demo = process.argv.includes('--demo');
const all = process.argv.includes('--all');
const maxBooks = process.argv.find(arg => arg.startsWith('--max-books='));
const corpus = process.argv.find(arg => arg.startsWith('--corpus='));
const steps = [
    ['src/cli/ingest.js', demo ? '--input=examples/synthetic' : '--input=input', demo ? '--output=output/demo' : '--output=output/local',
        ...(demo ? ['--classifier=metadata', '--catalog=examples/synthetic-catalog.json'] : ['--classifier=none'])],
    ['src/cli/synthetic.js', ...(demo ? ['--demo'] : []), ...(all ? ['--all'] : []), ...[maxBooks, corpus].filter(Boolean)]
];
for (const step of steps) {
    const result = spawnSync(process.execPath, step, { cwd: projectRoot, stdio: 'inherit' });
    if (result.error || result.status !== 0) { console.error(result.error?.message || 'Build failed; see stage diagnostics.'); process.exitCode = 1; break; }
}
