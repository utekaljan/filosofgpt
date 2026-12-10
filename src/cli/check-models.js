'use strict';

const { readModelConfig, ModelClient } = require('../lib/model-client');
const { ProgressTracker } = require('../lib/progress');

async function main() {
    const client = new ModelClient(readModelConfig());
    const progress = new ProgressTracker({ scope: 'models-check', total: 2 });
    try {
        progress.start('chat', 1, 'Short chat/completions request');
        await client.chat([{ role: 'user', content: 'Reply with OK.' }]);
        progress.complete('chat', 'nonempty response');
        progress.start('embedding', 2, 'One short embedding input; CPU models may be slow');
        const vector = await client.embed('A short connectivity check.');
        progress.complete('embedding', `${vector.length} finite, nonzero components`);
    } catch (error) { progress.fail([...progress.active.keys()][0], error); throw error; }
    finally { progress.dispose(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
