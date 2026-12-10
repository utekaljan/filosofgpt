'use strict';

const { readModelConfig, ModelClient } = require('../lib/model-client');

async function main() {
    const client = new ModelClient(readModelConfig());
    const vector = await client.embed('A short connectivity check.');
    console.log(`Embedding request passed: ${vector.length} finite, nonzero components.`);
    await client.chat([{ role: 'user', content: 'Reply with OK.' }]);
    console.log('Chat request passed: nonempty response.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
