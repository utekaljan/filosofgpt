'use strict';

const path = require('node:path');
const { projectRoot, config } = require('../lib/corpus-pipeline');
const { readModelConfig, ModelClient } = require('../lib/model-client');
const { demoModel } = require('../lib/demo-model');
const { loadIndex, answerQuestion } = require('../retrieval/local-rag');

async function main() {
    const args = process.argv.slice(2);
    const value = (name, fallback) => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
    const demo = args.includes('--demo');
    const corpus = value('corpus', 'FilosofGPT');
    if (!config.corpora.includes(corpus)) throw new Error('Unknown corpus.');
    const from = path.resolve(projectRoot, value('from', demo ? 'output/demo' : 'output/local'));
    const question = args.filter(arg => !arg.startsWith('--')).join(' ');
    const client = demo ? demoModel() : new ModelClient(readModelConfig());
    const index = loadIndex(path.join(from, 'synthetic', corpus), client);
    const result = await answerQuestion(index, client, question, {
        limit: Number(value('limit', 3)), minSimilarity: Number(value('min-similarity', 0.25))
    });
    if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
    else {
        console.log(result.answer);
        for (const source of result.sources) console.log(`\n[${source.id}] ${source.author} — ${source.bookTitle} / ${source.title}; cosine=${source.similarity.toFixed(3)}; offsets=${source.start}:${source.end}`);
        if (result.citationWarning) console.error(result.citationWarning);
    }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
