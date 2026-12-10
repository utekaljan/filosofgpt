'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const test = require('node:test');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { splitSource, sha256 } = require('../src/lib/source-units');
const { tokenCount } = require('../src/lib/token-counter');
const { ModelClient, readModelConfig, validateVector } = require('../src/lib/model-client');
const { buildCorpus, relatedUnits } = require('../src/pipeline/synthetic/build-corpus');
const { publishKnowledgeGeneration, buildKnowledgeExport } = require('../src/lib/synthetic-export');

function settings(url) {
    return readModelConfig({
        LLM_BASE_URL: `${url}/chat/v1`, LLM_MODEL: 'test-chat', LLM_REVISION: '1',
        EMBEDDING_BASE_URL: `${url}/vector/v1`, EMBEDDING_MODEL: 'test-embedding',
        EMBEDDING_DIMENSIONS: '3', EMBEDDING_REVISION: '1'
    });
}

async function serverFixture(t) {
    const requests = [];
    const state = { fail: false, malformed: false };
    const server = http.createServer(async (request, response) => {
        let raw = '';
        for await (const chunk of request) raw += chunk;
        const body = JSON.parse(raw);
        requests.push({ path: request.url, body });
        response.setHeader('content-type', 'application/json');
        if (state.fail) { response.writeHead(503); response.end(JSON.stringify({ error: 'Do not echo this source text.' })); return; }
        if (request.url === '/vector/v1/embeddings') {
            response.end(JSON.stringify({ model: 'test-embedding', data: [{ index: 0, embedding: [1, 0, 0] }] }));
        } else if (request.url === '/chat/v1/chat/completions') {
            const content = JSON.stringify({
                summary: state.malformed ? '' : 'An English knowledge synthesis, distinct from the original source text.',
                keyConcepts: ['evidence'], caveats: 'Synthetic protocol test.'
            });
            response.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }));
        } else { response.writeHead(404); response.end('{}'); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    return { client: new ModelClient(settings(`http://127.0.0.1:${server.address().port}`)), requests, state };
}

function book(id = 'book-example') {
    const text = '# Example\n\n## Evidence\n\n' + 'The original evidence distinguishes reports from physical measurements. '.repeat(30);
    return { id, title: 'Example', author: 'Invented Author', corpus: 'FilosofGPT', sourceName: `${id}.md`,
        text, textSha256: sha256(text), conflicts: [], mustInclude: false, priority: 1 };
}

function temporaryRoot(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'filosofgpt-corpus-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return root;
}

test('source slices preserve every character and token limits, including code fences and Unicode', () => {
    const text = '# A\n\n' + 'An owl 🦉 visits the café in this original paragraph. '.repeat(200) + '\n\n```md\n## Fake heading\n```\n\n## B\n\nEnd.\n';
    const units = splitSource(text, 'book-test', 80);
    assert.equal(units.map(unit => unit.text).join(''), text);
    assert.ok(units.length > 3);
    for (const unit of units) {
        assert.equal(text.slice(unit.start, unit.end), unit.text);
        assert.equal(sha256(unit.text), unit.textSha256);
        assert.ok(tokenCount(unit.text) <= 80);
        assert.doesNotMatch(unit.text, /^\uDC00|\uD800$/);
        assert.notEqual(unit.title, 'Fake heading');
    }
});

test('validates endpoint configuration and vectors without accepting zero or malformed embeddings', () => {
    assert.throws(() => readModelConfig({}), /LLM_BASE_URL/);
    assert.throws(() => settings('file:///tmp'), /HTTP/);
    assert.throws(() => validateVector([0, 0], 2), /nonzero/);
    assert.throws(() => validateVector([1, '2'], 2), /numeric/);
    assert.throws(() => validateVector([1], 2), /2/);
    assert.deepEqual(validateVector([3, 4], 2), [0.6, 0.8]);
});

test('real HTTP protocol, cached rebuild and independent embedding revision', async t => {
    const root = temporaryRoot(t);
    const { client, requests } = await serverFixture(t);
    const first = await buildCorpus({ root, books: [book()], client });
    assert.ok(first.audit.ok);
    const knowledge = path.join(first.destination, 'knowledge', first.audit.files[0].name);
    const beforeStat = fs.statSync(knowledge);
    const count = requests.length;
    const second = await buildCorpus({ root, books: [book()], client });
    assert.equal(requests.length, count, 'a matching rebuild makes no model calls');
    assert.equal(second.destination, first.destination);
    assert.equal(second.reused, true);
    assert.equal(fs.statSync(knowledge).mtimeMs, beforeStat.mtimeMs, 'healthy active Knowledge is not rewritten');
    const markdown = fs.readFileSync(knowledge, 'utf8');
    assert.equal([...markdown.matchAll(/^## BOOK_CARD:/gm)].length, first.index.books.length);
    assert.equal([...markdown.matchAll(/^CHAPTER_ID:/gm)].length, first.index.units.length);
    assert.ok(markdown.includes('SOURCE_CATALOG: ../index.json'));
    assert.equal(first.audit.chapterCardCount, first.index.units.length);
    assert.ok(requests.findIndex(request => request.path.includes('embeddings')) > requests.map(request => request.path).lastIndexOf('/chat/v1/chat/completions'));
    assert.equal(first.index.units.map(unit => unit.text).join(''), book().text);
    const changed = new ModelClient({ ...client.settings, embedding: { ...client.settings.embedding, revision: '2' } });
    const before = requests.length;
    const rebuilt = await buildCorpus({ root, books: [book()], client: changed });
    assert.notEqual(rebuilt.index.embeddingIdentity, first.index.embeddingIdentity);
    assert.ok(requests.length > before);
    assert.ok(requests.slice(before).every(request => request.path.includes('embeddings')), 'only embeddings need recomputation');
});

test('model failure preserves the active generation and compatible unit checkpoints', async t => {
    const root = temporaryRoot(t);
    const { client, state } = await serverFixture(t);
    await buildCorpus({ root, books: [book()], client });
    const pointer = fs.readFileSync(path.join(root, 'current.json'), 'utf8');
    state.fail = true;
    const changed = book('book-new');
    changed.text += '\nNew source evidence.';
    await assert.rejects(buildCorpus({ root, books: [changed], client }), /HTTP 503/);
    assert.equal(fs.readFileSync(path.join(root, 'current.json'), 'utf8'), pointer);
    const active = JSON.parse(pointer);
    assert.ok(fs.existsSync(path.join(root, 'generations', active.generation, 'index.json')));
    state.fail = false;
    state.malformed = true;
    await assert.rejects(buildCorpus({ root, books: [changed], client }), /Invalid synthesis JSON/);
    assert.equal(fs.readFileSync(path.join(root, 'current.json'), 'utf8'), pointer);
});

test('capacity selection keeps Knowledge and the source catalog on the same complete book set', async t => {
    const root = temporaryRoot(t);
    const { client } = await serverFixture(t);
    const pilot = await buildCorpus({ root, books: [book()], client });
    const capacity = pilot.audit.totalTokens + 50;
    const result = await buildCorpus({ root, books: [book(), book('book-other')], client, limits: { maxFiles: 1, maxTokens: capacity } });
    assert.equal(result.audit.files.length, 1);
    assert.deepEqual(result.audit.selectedBookIds, result.index.books.map(item => item.id));
    assert.ok(result.index.selection.excluded.some(item => item.reason === 'knowledge_capacity'));
    const guide = fs.readFileSync(path.join(result.destination, 'knowledge', result.audit.files[0].name), 'utf8');
    for (const unit of result.index.units) assert.ok(guide.includes(unit.id));
    for (const item of result.index.selection.excluded) assert.ok(!guide.includes(`BOOK_ID: ${item.id}\n`));
    assert.ok(result.audit.files.every(item => item.tokens <= capacity));
});

test('relationships connect reciprocal semantic neighbors and preserve unrelated units', () => {
    const units = [
        { id: 'unit-a', vector: validateVector([1, 0, 0], 3) },
        { id: 'unit-b', vector: validateVector([1, 0.1, 0], 3) },
        { id: 'unit-c', vector: validateVector([-1, 0, 0], 3) }
    ];
    const result = relatedUnits(units, 1, 0.6);
    assert.deepEqual(result[0].related.map(item => item.id), ['unit-b']);
    assert.deepEqual(result[1].related.map(item => item.id), ['unit-a']);
    assert.deepEqual(result[2].related, []);
    assert.equal(result.length, units.length);
});

test('a fresh input folder and .env run through the real-model CLI path', async t => {
    const root = temporaryRoot(t);
    const { client } = await serverFixture(t);
    const project = path.resolve(__dirname, '..');
    fs.cpSync(path.join(project, 'src'), path.join(root, 'src'), { recursive: true });
    fs.copyFileSync(path.join(project, 'pipeline-config.json'), path.join(root, 'pipeline-config.json'));
    fs.symlinkSync(path.join(project, 'node_modules'), path.join(root, 'node_modules'));
    fs.mkdirSync(path.join(root, 'input'));
    fs.writeFileSync(path.join(root, 'input', 'example.md'), book().text);
    const env = {
        LLM_BASE_URL: client.settings.llm.baseUrl, LLM_MODEL: 'test-chat', LLM_REVISION: '1',
        EMBEDDING_BASE_URL: client.settings.embedding.baseUrl, EMBEDDING_MODEL: 'test-embedding',
        EMBEDDING_DIMENSIONS: '3', EMBEDDING_REVISION: '1', LLM_API_KEY: 'synthetic-secret'
    };
    fs.writeFileSync(path.join(root, '.env'), Object.entries(env).map(([key, value]) => `${key}=${value}`).join('\n'));
    const processEnv = { ...process.env };
    for (const key of Object.keys(env)) delete processEnv[key];
    fs.writeFileSync(path.join(root, '.env'), Object.entries({ ...env, LLM_MODEL: 'replace-with-your-chat-model-id' }).map(([key, value]) => `${key}=${value}`).join('\n'));
    await assert.rejects(exec(process.execPath, ['src/cli/build-corpus.js'], { cwd: root, env: processEnv }), /template value/);
    assert.equal(fs.existsSync(path.join(root, 'output')), false, 'invalid configuration fails before conversion');
    fs.writeFileSync(path.join(root, '.env'), Object.entries(env).map(([key, value]) => `${key}=${value}`).join('\n'));
    await exec(process.execPath, ['src/cli/build-corpus.js'], { cwd: root, env: processEnv });
    const syntheticRoot = path.join(root, 'output', 'local', 'synthetic', 'FilosofGPT');
    const pointer = JSON.parse(fs.readFileSync(path.join(syntheticRoot, 'current.json'), 'utf8'));
    const generation = path.join(syntheticRoot, 'generations', pointer.generation);
    const catalog = JSON.parse(fs.readFileSync(path.join(generation, 'index.json'), 'utf8'));
    assert.equal(catalog.mode, 'model');
    assert.equal(catalog.books.length, 1);
    const converted = fs.readFileSync(path.join(root, 'output', 'local', 'markdown', 'example.md'), 'utf8');
    assert.equal(catalog.units.map(unit => unit.text).join(''), converted);
    const guide = fs.readFileSync(path.join(generation, 'knowledge', '01_FilosofGPT.md'), 'utf8');
    assert.ok(guide.includes('An English knowledge synthesis'));
    assert.ok(catalog.units.every(unit => guide.includes(unit.id)));
    for (const name of fs.readdirSync(syntheticRoot, { recursive: true })) {
        const file = path.join(syntheticRoot, name);
        if (fs.statSync(file).isFile()) assert.ok(!fs.readFileSync(file, 'utf8').includes('synthetic-secret'));
    }
});


test('failed Knowledge publication leaves the previous generation intact and can resume', async t => {
    const root = temporaryRoot(t);
    const { client } = await serverFixture(t);
    const first = await buildCorpus({ root, books: [book()], client });
    const pointer = fs.readFileSync(path.join(root, 'current.json'), 'utf8');
    const knowledge = path.join(first.destination, 'knowledge', first.audit.files[0].name);
    const original = fs.readFileSync(knowledge, 'utf8');
    const next = structuredClone(first.index);
    next.units[0].synthesis.summary += ' Additional synthesis evidence.';
    const files = buildKnowledgeExport(next.books, next.units, first.audit.limits);
    const write = fs.writeFileSync;
    try {
        fs.writeFileSync = (file, ...args) => {
            if (String(file).includes('.md.tmp-')) {
                write(file, 'Interrupted temporary file.');
                throw new Error('Simulated disk write failure.');
            }
            return write(file, ...args);
        };
        assert.throws(() => publishKnowledgeGeneration(root, next, files, first.audit.limits), /Simulated disk write failure/);
    } finally { fs.writeFileSync = write; }
    assert.equal(fs.readFileSync(path.join(root, 'current.json'), 'utf8'), pointer);
    assert.equal(fs.readFileSync(knowledge, 'utf8'), original);
    const recovered = publishKnowledgeGeneration(root, next, files, first.audit.limits);
    assert.notEqual(recovered.destination, first.destination);
    assert.ok(recovered.audit.ok);
    assert.ok(fs.readFileSync(path.join(recovered.destination, 'knowledge', recovered.audit.files[0].name), 'utf8').includes('Additional synthesis evidence.'));
});

test('network diagnostics distinguish refusal and timeout while omitting server bodies and keys', async t => {
    const probe = http.createServer();
    await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
    const port = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    const unavailable = new ModelClient(settings(`http://127.0.0.1:${port}`));
    await assert.rejects(unavailable.chat([{ role: 'user', content: 'Test.' }]), error => {
        assert.match(error.message, /ECONNREFUSED/);
        assert.match(error.message, /chat\/v1\/chat\/completions/);
        assert.doesNotMatch(error.message, /timed out/);
        return true;
    });
    const waiting = http.createServer((_request, _response) => {});
    await new Promise(resolve => waiting.listen(0, '127.0.0.1', resolve));
    t.after(() => { waiting.closeAllConnections(); waiting.close(); });
    const slow = new ModelClient({ ...settings(`http://127.0.0.1:${waiting.address().port}`), timeoutMs: 40 });
    await assert.rejects(slow.chat([{ role: 'user', content: 'Test.' }]), /timed out after 0.04 seconds/);
    const { client, state } = await serverFixture(t);
    state.fail = true;
    client.settings.llm.apiKey = 'synthetic-sensitive-key';
    await assert.rejects(client.chat([{ role: 'user', content: 'Test.' }]), error => {
        assert.match(error.message, /HTTP 503/);
        assert.doesNotMatch(error.message, /Do not echo|synthetic-sensitive-key/);
        return true;
    });
});
