'use strict';

const path = require('node:path');
const { config, projectRoot, readJsonIfExists, stableHash } = require('../lib/corpus-pipeline');

function main() {
    const args = process.argv.slice(2);
    const value = (name, fallback) => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
    const corpus = value('corpus', 'FilosofGPT');
    if (!config.corpora.includes(corpus)) throw new Error('Unknown corpus.');
    const root = path.resolve(projectRoot, value('from', 'output/semantic-books'), 'synthetic', corpus);
    const pointer = readJsonIfExists(path.join(root, 'current.json'));
    if (!/^[a-f0-9]{64}$/.test(pointer?.generation || '')) throw new Error('No active corpus generation. Build the corpus first.');
    const catalog = readJsonIfExists(path.join(root, 'generations', pointer.generation, 'index.json'));
    if (!catalog || stableHash(catalog) !== pointer.indexHash) throw new Error('Corpus catalog integrity check failed.');
    const books = new Map(catalog.books.map(book => [book.id, book]));
    const units = new Map(catalog.units.map(unit => [unit.id, unit]));
    const describe = unit => ({
        book: books.get(unit.bookId).title,
        unitId: unit.id,
        title: unit.text.match(/^#{1,6}[ \t]+(Chapter\s+\d+[:.].+)$/im)?.[1] || unit.title
    });
    const edges = catalog.units.flatMap(unit => (unit.related || [])
        .filter(neighbor => unit.id < neighbor.id)
        .map(neighbor => ({ source: unit, target: units.get(neighbor.id), cosine: neighbor.similarity })));
    const crossBook = edges.filter(edge => edge.source.bookId !== edge.target.bookId)
        .sort((a, b) => b.cosine - a.cosine || a.source.id.localeCompare(b.source.id))
        .map(edge => ({ source: describe(edge.source), target: describe(edge.target), cosine: edge.cosine }));
    const report = {
        generation: pointer.generation, books: catalog.books.length, sourceUnits: catalog.units.length,
        totalRelationships: edges.length, crossBookRelationships: crossBook
    };
    if (args.includes('--json')) { console.log(JSON.stringify(report, null, 2)); return; }
    console.log(`${report.books} books; ${report.sourceUnits} source units; ${report.totalRelationships} reciprocal relationships; ${crossBook.length} cross-book relationships.`);
    for (const edge of crossBook) {
        console.log(`\n${edge.cosine.toFixed(3)}  ${edge.source.book} / ${edge.source.title}`);
        console.log(`    <-> ${edge.target.book} / ${edge.target.title}`);
    }
}

try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
