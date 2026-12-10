'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { projectRoot, stableHash, writeJsonAtomic } = require('../lib/corpus-pipeline');
const { readModelConfig, ModelClient } = require('../lib/model-client');
const { evaluatePairs } = require('../lib/embedding-evaluation');
const { ProgressTracker } = require('../lib/progress');

async function main() {
    const client = new ModelClient(readModelConfig());
    const fixture = JSON.parse(fs.readFileSync(path.join(projectRoot, 'test/fixtures/embedding-pairs.json'), 'utf8'));
    const progress = new ProgressTracker({ scope: 'embedding-evaluation', total: fixture.samples.length });
    const started = Date.now();
    const vectors = [];
    try {
        for (const [index, sample] of fixture.samples.entries()) {
            progress.start(sample.id, index + 1, sample.id);
            vectors.push(await client.embed(sample.text));
            progress.complete(sample.id);
        }
        const scores = evaluatePairs(fixture.samples, vectors);
        const report = { version: 1, fixtureHash: stableHash(fixture), embeddingProfile: client.identity.embedding,
            elapsedSeconds: (Date.now() - started) / 1000, ...scores };
        const output = path.join(projectRoot, 'output/evaluation/embedding-pairs.json');
        writeJsonAtomic(output, report);
        console.log(`Paired paraphrase ranked above every unrelated control: ${scores.correctNearestNeighbors}/${scores.queries}.`);
        console.log(`Cosine >= ${scores.threshold}: ${scores.relatedAboveThreshold}/${scores.relatedPairs} related pairs; ${scores.unrelatedAboveThreshold}/${scores.unrelatedPairs} unrelated pairs.`);
        console.log('Six invented passages test a small semantic contrast, not general corpus quality or threshold calibration.');
        console.log(`Report: ${path.relative(projectRoot, output)}`);
    } catch (error) {
        if (progress.active.size) progress.fail([...progress.active.keys()][0], error);
        throw error;
    } finally { progress.dispose(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
