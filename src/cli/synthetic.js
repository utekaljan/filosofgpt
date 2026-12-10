'use strict';

const path = require('node:path');
const { projectRoot, config } = require('../lib/corpus-pipeline');
const { readModelConfig, ModelClient } = require('../lib/model-client');
const { demoModel } = require('../lib/demo-model');
const { buildCorpus, loadBooks } = require('../pipeline/synthetic/build-corpus');

async function main() {
    const args = process.argv.slice(2);
    const value = (name, fallback) => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
    const demo = args.includes('--demo');
    const canonical = args.includes('--canonical');
    const inputRoot = path.resolve(projectRoot, value('from', demo ? 'output/demo' : canonical ? 'output' : 'output/local'));
    const outputRoot = path.resolve(projectRoot, config.outputDir);
    const relative = path.relative(outputRoot, inputRoot);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error('--from must point to a converted run under output/.');
    }
    const corpus = value('corpus', 'FilosofGPT');
    if (!config.corpora.includes(corpus)) throw new Error('Unknown corpus.');
    const maxBooks = Number(value('max-books', args.includes('--all') || demo ? Infinity : 1));
    if (!(maxBooks === Infinity || Number.isSafeInteger(maxBooks) && maxBooks > 0)) throw new Error('max-books must be a positive integer.');
    const unitTokens = Number(value('unit-tokens', 1200));
    const client = demo ? demoModel() : new ModelClient(readModelConfig());
    if (demo) console.error('OFFLINE DEMO: extractive summaries and hashed word vectors; no semantic model is used.');
    const { books, excluded } = loadBooks(inputRoot, { canonical, corpus, maxBooks });
    const root = path.join(inputRoot, 'synthetic', corpus);
    const result = await buildCorpus({ books, excluded, root, client, unitTokens });
    console.log(`Activated local corpus generation: ${result.index.books.length} books, ${result.index.units.length} source chapters/units, ${result.audit.files.length} audited Knowledge files.`);
    console.log(`Tagged cards: ${result.audit.bookCardCount} BOOK_CARD, ${result.audit.chapterCardCount} CHAPTER_CARD.`);
    console.log(`Knowledge Markdown: ${path.relative(projectRoot, path.join(result.destination, 'knowledge'))}`);
    console.log('Final Markdown files for GPT:');
    for (const file of result.audit.files) console.log(`  ${path.join(result.destination, 'knowledge', file.name)}`);
    console.log(`Artifacts: ${path.relative(projectRoot, result.destination)}`);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
