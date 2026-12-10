'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { stableHash, readJsonIfExists, writeJsonAtomic, ensureDirectory } = require('./corpus-pipeline');
const { countTokens } = require('./token-counter');
const { sha256 } = require('./source-units');
const { ProgressTracker } = require('./progress');

const inline = value => String(value || '').replace(/[\r\n|]+/g, ' ').trim();
const nested = value => String(value || '').replace(/^(#{1,6})\s+/gm, (_match, hashes) => `${'#'.repeat(Math.min(6, hashes.length + 3))} `);

function renderCards(books, chapters) {
    const booksById = new Map(books.map(book => [book.id, book]));
    const chaptersById = new Map(chapters.map(chapter => [chapter.id, chapter]));
    if (chaptersById.size !== chapters.length) throw new Error('Duplicate chapter IDs in Knowledge export.');
    for (const chapter of chapters) {
        if (!booksById.has(chapter.bookId)) throw new Error(`Unknown book for chapter ${chapter.id}.`);
        for (const relation of chapter.related || []) {
            if (!chaptersById.has(relation.id)) throw new Error(`Unknown related chapter ${relation.id}.`);
        }
    }
    return books.flatMap(book => {
        const sourceChapters = chapters.filter(chapter => chapter.bookId === book.id);
        const relatedBookIds = [...new Set(sourceChapters.flatMap(chapter => (chapter.related || [])
            .map(relation => chaptersById.get(relation.id).bookId)))].filter(id => id !== book.id).sort();
        const bookCard = [
            `## BOOK_CARD: ${inline(book.author)} — ${inline(book.title)}`, '',
            `BOOK_ID: ${book.id}`, `AUTHOR: ${inline(book.author)}`, `TITLE: ${inline(book.title)}`,
            `CHAPTER_IDS: ${sourceChapters.map(chapter => chapter.id).join(', ')}`,
            `RELATED_BOOK_IDS: ${relatedBookIds.join(', ')}`, '', '### Book synthesis', '',
            nested(book.synthesis.summary), '', `KEY_CONCEPTS: ${book.synthesis.keyConcepts.map(inline).join('; ')}`,
            `CAVEATS: ${inline(book.synthesis.caveats)}`, ''
        ].join('\n');
        const chapterCards = sourceChapters.map(chapter => [
            `## CHAPTER_CARD: ${inline(book.author)} — ${inline(book.title)} — ${inline(chapter.title)}`, '',
            `BOOK_ID: ${book.id}`, `CHAPTER_ID: ${chapter.id}`, `AUTHOR: ${inline(book.author)}`,
            `BOOK_TITLE: ${inline(book.title)}`, `CHAPTER_INDEX: ${chapter.index}`, `CHAPTER_TITLE: ${inline(chapter.title)}`,
            'SOURCE_CATALOG: ../index.json', `ORIGINAL_TEXT_LOOKUP: units[id=${chapter.id}]`,
            `SOURCE_TEXT_SHA256: ${chapter.textSha256}`, `SOURCE_OFFSETS_UTF16: ${chapter.start}:${chapter.end}`,
            `BOOK_SYNTHESIS_ID: ${book.id}`, '', '### Chapter synthesis', '', nested(chapter.synthesis.summary), '',
            `KEY_CONCEPTS: ${chapter.synthesis.keyConcepts.map(inline).join('; ')}`,
            `RETRIEVAL_TERMS: ${chapter.synthesis.keyConcepts.map(inline).join('; ')}`,
            `RELATED_CHAPTER_IDS: ${(chapter.related || []).map(relation => relation.id).join(', ')}`,
            `CAVEATS: ${inline(chapter.synthesis.caveats)}`, ''
        ].join('\n'));
        return [bookCard, ...chapterCards];
    });
}

function packKnowledge(cards, limits, corpus = 'FilosofGPT') {
    const files = [];
    const heading = index => `# SYNTHETIC KNOWLEDGE MAP — ${corpus} — FILE ${String(index + 1).padStart(2, '0')}\n\n` +
        'Book and chapter syntheses are generated knowledge aids. CHAPTER_ID identifies the exact original slice in the local index.json source catalog.\n\n';
    let current = heading(0);
    const fits = text => Buffer.byteLength(text) <= limits.maxBytes && countTokens(text).tokens <= limits.maxTokens;
    for (const card of cards) {
        const piece = `${card}\n`;
        if (!fits(heading(files.length) + piece)) throw new Error('A single Knowledge card exceeds the configured file limit.');
        if (!fits(current + piece)) { files.push(current); current = heading(files.length); }
        current += piece;
    }
    if (current !== heading(files.length)) files.push(current);
    return files;
}

function buildKnowledgeExport(books, chapters, limits) {
    return packKnowledge(renderCards(books, chapters), limits, books[0].corpus);
}

function auditKnowledgeContent(files, books, chapters, limits) {
    if (!files.length || files.length > limits.maxFiles) throw new Error('Knowledge file count exceeds the allocated slots.');
    const text = files.join('\n');
    const ids = [...text.matchAll(/^CHAPTER_ID: (.+)$/gm)].map(match => match[1]);
    if (ids.length !== chapters.length || new Set(ids).size !== chapters.length || chapters.some(chapter => !ids.includes(chapter.id))) {
        throw new Error('Knowledge chapter cards do not match the final source catalog.');
    }
    const bookCards = [...text.matchAll(/^## BOOK_CARD:/gm)].length;
    if (bookCards !== books.length) throw new Error('Knowledge book card count does not match the final selection.');
    for (const match of text.matchAll(/^RELATED_CHAPTER_IDS:([^\r\n]*)$/gm)) {
        for (const id of match[1].split(',').map(value => value.trim()).filter(Boolean)) {
            if (!ids.includes(id)) throw new Error(`Knowledge links to an excluded chapter: ${id}`);
        }
    }
    const metrics = files.map(content => {
        const tokens = countTokens(content);
        const bytes = Buffer.byteLength(content);
        if (bytes > limits.maxBytes || tokens.tokens > limits.maxTokens) throw new Error('Written Knowledge file failed its byte/token audit.');
        return { bytes, ...tokens, sha256: sha256(content) };
    });
    return { bookCardCount: bookCards, chapterCardCount: ids.length, metrics };
}

function writeTextAtomic(file, text) {
    ensureDirectory(path.dirname(file));
    const temporary = `${file}.tmp-${process.pid}-${Date.now()}`;
    try { fs.writeFileSync(temporary, text, 'utf8'); fs.renameSync(temporary, file); }
    finally { if (fs.existsSync(temporary)) fs.rmSync(temporary); }
}

function publishKnowledgeGeneration(root, index, files, limits) {
    const generation = stableHash({ index, limits, files: files.map(sha256) });
    const destination = path.join(root, 'generations', generation);
    const names = files.map((_text, i) => `${String(i + 1).padStart(2, '0')}_${index.corpus}.md`);
    let reused = false;
    try {
        const previousIndex = readJsonIfExists(path.join(destination, 'index.json'));
        const previousAudit = readJsonIfExists(path.join(destination, 'audit.json'));
        reused = previousAudit?.ok === true && stableHash(previousIndex) === stableHash(index) &&
            previousAudit.files?.length === files.length && names.every((name, i) => (
                previousAudit.files[i].name === name && fs.readFileSync(path.join(destination, 'knowledge', name), 'utf8') === files[i]
            ));
    } catch { reused = false; }
    const progress = new ProgressTracker({ scope: 'knowledge-export', total: files.length + 1 });
    try {
        if (!reused) writeJsonAtomic(path.join(destination, 'index.json'), index);
        const actualFiles = [];
        for (const [i, name] of names.entries()) {
            progress.start(name, i + 1, `${name}; tagged book/chapter cards${reused ? '; reuse verified generation' : ''}`);
            const file = path.join(destination, 'knowledge', name);
            if (!reused) writeTextAtomic(file, files[i]);
            actualFiles.push(fs.readFileSync(file, 'utf8'));
            progress.complete(name);
        }
        progress.start('audit', files.length + 1, 'Audit tags, final selection, references, bytes and tokens');
        const checked = auditKnowledgeContent(actualFiles, index.books, index.units, limits);
        const audit = { ok: true, limits, bookCardCount: checked.bookCardCount, chapterCardCount: checked.chapterCardCount,
            files: checked.metrics.map((metrics, i) => ({ name: names[i], ...metrics })),
            selectedBookIds: index.selection.selectedBookIds,
            totalBytes: checked.metrics.reduce((sum, item) => sum + item.bytes, 0),
            totalTokens: checked.metrics.reduce((sum, item) => sum + item.tokens, 0) };
        if (!reused) writeJsonAtomic(path.join(destination, 'audit.json'), audit);
        writeJsonAtomic(path.join(root, 'current.json'), { version: 1, generation, indexHash: stableHash(index) });
        progress.complete('audit', `${audit.bookCardCount} BOOK_CARD; ${audit.chapterCardCount} CHAPTER_CARD; active generation verified`);
        return { index, audit, destination, reused };
    } catch (error) { progress.fail([...progress.active.keys()][0], error); throw error; }
    finally { progress.dispose(); }
}

module.exports = { buildKnowledgeExport, packKnowledge, renderCards, auditKnowledgeContent, publishKnowledgeGeneration };
