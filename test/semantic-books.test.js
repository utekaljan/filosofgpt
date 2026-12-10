'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { splitSource } = require('../src/lib/source-units');

const projectRoot = path.resolve(__dirname, '..');
const books = [
    {
        name: 'attention-and-the-measured-mind',
        title: 'Attention and the Measured Mind',
        companion: 'Confidence and the Reporting Mind',
        digest: 'e7cc1c93d87b6975602aacda00166b93716524136d4335d46b22f1ee33235ff5'
    },
    {
        name: 'confidence-and-the-reporting-mind',
        title: 'Confidence and the Reporting Mind',
        companion: 'Attention and the Measured Mind',
        digest: '28de3e39664b3b371ac42c72d469da81a549a364745d95b32136d1fca2d6ecbc'
    }
];

test('companion English EPUBs convert all chapters and preserve reciprocal source references', () => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'filosofgpt-semantic-books-'));
    try {
        for (const book of books) {
            const epub = path.join(projectRoot, 'examples', 'books', `${book.name}.epub`);
            assert.equal(crypto.createHash('sha256').update(fs.readFileSync(epub)).digest('hex'), book.digest);
            const metadata = spawnSync('unzip', ['-p', epub, 'OEBPS/content.opf'], { encoding: 'utf8' });
            assert.equal(metadata.status, 0, metadata.stderr);
            assert.ok(metadata.stdout.includes('<dc:language>en</dc:language>'));
            assert.ok(metadata.stdout.includes(book.title));
        }
        const result = spawnSync(process.execPath, ['src/cli/ingest.js',
            '--input=examples/books', `--output=${output}`, '--classifier=none'
        ], { cwd: projectRoot, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr || result.stdout);
        const catalog = JSON.parse(fs.readFileSync(path.join(output, 'catalog.json'), 'utf8'));
        const report = JSON.parse(fs.readFileSync(path.join(output, 'reports', 'conversion.json'), 'utf8'));
        assert.equal(report.length, 2);
        assert.ok(report.every(entry => entry.sourceType === 'epub' && entry.sectionCount === 3 && !entry.failed));
        for (const book of books) {
            const text = fs.readFileSync(path.join(output, 'markdown', `${book.name}.md`), 'utf8');
            assert.ok(text.includes(book.title));
            assert.ok(text.includes(book.companion));
            for (const ordinal of [1, 2, 3]) assert.ok(text.includes(`Chapter ${ordinal}:`));
            const units = splitSource(text, book.name);
            assert.equal(units.length, 3);
            const work = catalog.works.find(work => work.sourceName === `${book.name}.epub`);
            assert.equal(work.title, book.title);
            assert.match(work.author, /^Synthetic Author [AB]$/);
            for (const [index, unit] of units.entries()) assert.match(unit.title, new RegExp(`^Chapter ${index + 1}:`));
            assert.equal(units.map(unit => unit.text).join(''), text);
        }
    } finally { fs.rmSync(output, { recursive: true, force: true }); }
});
