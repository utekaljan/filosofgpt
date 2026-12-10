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
const { buildCorpus } = require('../src/pipeline/synthetic/build-corpus');
const { loadIndex, answerQuestion } = require('../src/retrieval/local-rag');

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
            const input = JSON.parse(body.messages.at(-1).content);
            const content = input.question ? `Supported source [${input.sources[0].id}].` : JSON.stringify({
                summary: state.malformed ? '' : 'A generated retrieval representation, distinct from the original evidence.',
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
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'filosofgpt-rag-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return root;
}

test('source slices preserve every character and token limits, including code fences and Unicode', () => {
    const text = '# A\n\n' + 'Žluťoučký 🦉 original paragraph. '.repeat(200) + '\n\n```md\n## Fake heading\n```\n\n## B\n\nEnd.\n';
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

test('real HTTP protocol, cached rebuild, source-grounded answer and incompatible embedding guard', async t => {
    const root = temporaryRoot(t);
    const { client, requests } = await serverFixture(t);
    const first = await buildCorpus({ root, books: [book()], client });
    assert.ok(first.audit.ok);
    const count = requests.length;
    const second = await buildCorpus({ root, books: [book()], client });
    assert.equal(requests.length, count, 'a matching rebuild makes no model calls');
    assert.equal(second.destination, first.destination);
    assert.ok(requests.findIndex(request => request.path.includes('embeddings')) > requests.map(request => request.path).lastIndexOf('/chat/v1/chat/completions'));
    const index = loadIndex(root, client);
    assert.equal(index.units.map(unit => unit.text).join(''), book().text);
    const answer = await answerQuestion(index, client, 'What distinguishes the records?', { minSimilarity: 0 });
    assert.ok(answer.sources.length);
    const context = JSON.parse(requests.at(-1).body.messages.at(-1).content);
    assert.ok(context.sources.some(source => source.text.includes('The original evidence')));
    assert.ok(context.sources.every(source => !source.text.includes('generated retrieval representation')));
    assert.ok(answer.sources.every(source => source.text === index.units.find(unit => unit.id === source.id).text));
    const changed = new ModelClient({ ...client.settings, embedding: { ...client.settings.embedding, revision: '2' } });
    assert.throws(() => loadIndex(root, changed), /Rebuild/);
    const before = requests.length;
    await buildCorpus({ root, books: [book()], client: changed });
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
    assert.ok(loadIndex(root, client).books.length);
    state.fail = false;
    state.malformed = true;
    await assert.rejects(buildCorpus({ root, books: [changed], client }), /Invalid synthesis JSON/);
    assert.equal(fs.readFileSync(path.join(root, 'current.json'), 'utf8'), pointer);
});

test('capacity selection keeps Knowledge and retrieval on the same complete book set', async t => {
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

test('retrieval abstains on missing evidence and rejects invented source identifiers', async t => {
    const { client } = await serverFixture(t);
    const root = temporaryRoot(t);
    await buildCorpus({ root, books: [book()], client });
    const index = loadIndex(root, client);
    const noMatch = { ...index, units: index.units.map(unit => ({ ...unit, vector: [-1, 0, 0] })) };
    let chatCalls = 0;
    client.chat = async () => { chatCalls++; return '[unit-000000000000000000000000]'; };
    assert.deepEqual((await answerQuestion(noMatch, client, 'Missing evidence')).sources, []);
    assert.equal(chatCalls, 0);
    await assert.rejects(answerQuestion(index, client, 'Existing evidence', { minSimilarity: 0 }), /outside/);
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
    await exec(process.execPath, ['src/cli/build-rag.js'], { cwd: root, env: processEnv });
    const { stdout } = await exec(process.execPath, ['src/cli/ask.js', '--json', 'What distinguishes the records?'], { cwd: root, env: processEnv });
    const result = JSON.parse(stdout);
    assert.ok(result.sources.some(source => source.text.includes('The original evidence')));
    const syntheticRoot = path.join(root, 'output', 'local', 'synthetic', 'FilosofGPT');
    for (const name of fs.readdirSync(syntheticRoot, { recursive: true })) {
        const file = path.join(syntheticRoot, name);
        if (fs.statSync(file).isFile()) assert.ok(!fs.readFileSync(file, 'utf8').includes('synthetic-secret'));
    }
});
