'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { config, projectRoot } = require('../lib/corpus-pipeline');
const { readModelConfig } = require('../lib/model-client');

function main() {
    const args = process.argv.slice(2);
    const value = (name, fallback) => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
    const demo = args.includes('--demo');
    const input = demo ? 'test/fixtures/epub' : value('input', 'input');
    const output = demo ? 'output/demo' : value('output', 'output/local');
    const relative = path.relative(path.resolve(projectRoot, config.outputDir), path.resolve(projectRoot, output));
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error('--output must be a child directory of output/.');
    }
    if (!demo) readModelConfig();
    const selectors = args.filter(arg => arg.startsWith('--max-books=') || arg.startsWith('--corpus=') || arg === '--all');
    const steps = [
        ['src/cli/ingest.js', `--input=${input}`, `--output=${output}`,
            ...(demo ? ['--classifier=metadata', '--catalog=test/fixtures/epub/catalog.json'] : ['--classifier=none'])],
        ['src/cli/synthetic.js', `--from=${output}`, ...(demo ? ['--demo'] : []), ...selectors]
    ];
    for (const step of steps) {
        const result = spawnSync(process.execPath, step, { cwd: projectRoot, stdio: 'inherit' });
        if (result.error || result.status !== 0) throw new Error(result.error?.message || 'Build failed; see stage diagnostics.');
    }
}

try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
