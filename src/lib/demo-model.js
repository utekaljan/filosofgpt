'use strict';

const { sha256 } = require('./source-units');
const { validateVector } = require('./model-client');

/** Deterministic protocol substitute for offline plumbing; NOT a semantic model. */
function demoModel() {
    const dimensions = 128;
    return {
        settings: { inputTokens: 8192, outputTokens: 768 },
        identity: {
            llm: { mode: 'demo', model: 'extractive-fixture-v1', inputTokens: 8192, outputTokens: 768 },
            embedding: { mode: 'demo', model: 'hashed-words-fixture-v1', dimensions, normalization: 'l2' }
        },
        async embed(text) {
            const vector = Array(dimensions).fill(0);
            for (const word of text.toLowerCase().match(/[a-z]{3,}/g) || ['empty']) {
                vector[parseInt(sha256(word).slice(0, 8), 16) % dimensions]++;
            }
            return validateVector(vector, dimensions);
        },
        async chat(messages) {
            const input = JSON.parse(messages.at(-1).content);
            if (input.question) {
                return `Offline demo: these are retrieved excerpts, not a generated answer.\n\n${input.sources.map(source => `[${source.id}] ${source.text.trim()}`).join('\n\n')}`;
            }
            const text = typeof input.source === 'string'
                ? input.source.replace(/^#{1,6}.*$/gm, '').replace(/\s+/g, ' ').trim()
                : input.source.map(item => item.summary).join(' ');
            return JSON.stringify({
                summary: text.slice(0, 650) || 'Synthetic fixture heading.',
                keyConcepts: ['synthetic fixture', 'conversion', 'source traceability'],
                caveats: 'Extractive offline fixture; no LLM or semantic quality evaluation.'
            });
        }
    };
}

module.exports = { demoModel };
