'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { projectRoot, stableHash } = require('./corpus-pipeline');
const { tokenCount } = require('./token-counter');

function positiveInteger(value, name) {
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number <= 0) throw new Error(`${name} must be a positive integer.`);
    return number;
}

function baseUrl(value, name) {
    let url;
    try { url = new URL(value); } catch { throw new Error(`Set ${name} to an HTTP(S) API base URL, including /v1.`); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.port === '0') {
        throw new Error(`${name} must be an HTTP(S) URL without credentials, query, or fragment.`);
    }
    return url.toString().replace(/\/+$/, '');
}

function readModelConfig(env = process.env) {
    if (env === process.env && fs.existsSync(path.join(projectRoot, '.env'))) process.loadEnvFile(path.join(projectRoot, '.env'));
    const required = name => {
        if (!env[name]?.trim()) throw new Error(`Set ${name} in .env or the environment. See .env.example.`);
        const value = env[name].trim();
        if (/^(?:replace-with-|configure-me$|your-(?:chat|embedding)-model)/i.test(value)) {
            throw new Error(`${name} still contains a template value. Edit .env with your running model server settings; copying .env.example alone does not configure the models.`);
        }
        return value;
    };
    const settings = {
        llm: {
            baseUrl: baseUrl(required('LLM_BASE_URL'), 'LLM_BASE_URL'),
            model: required('LLM_MODEL'), revision: required('LLM_REVISION'), apiKey: env.LLM_API_KEY || '',
            tokenLimitField: env.LLM_TOKEN_LIMIT_FIELD || 'max_tokens'
        },
        embedding: {
            baseUrl: baseUrl(required('EMBEDDING_BASE_URL'), 'EMBEDDING_BASE_URL'),
            model: required('EMBEDDING_MODEL'), revision: required('EMBEDDING_REVISION'), apiKey: env.EMBEDDING_API_KEY || '',
            dimensions: positiveInteger(required('EMBEDDING_DIMENSIONS'), 'EMBEDDING_DIMENSIONS'),
            documentPrefix: env.EMBEDDING_DOCUMENT_PREFIX || ''
        },
        timeoutMs: positiveInteger(env.MODEL_TIMEOUT_SECONDS || 180, 'MODEL_TIMEOUT_SECONDS') * 1000,
        inputTokens: positiveInteger(env.MODEL_INPUT_TOKENS || 8192, 'MODEL_INPUT_TOKENS'),
        outputTokens: positiveInteger(env.MODEL_OUTPUT_TOKENS || 2048, 'MODEL_OUTPUT_TOKENS')
    };
    if (!['max_tokens', 'max_completion_tokens'].includes(settings.llm.tokenLimitField)) throw new Error('Invalid LLM_TOKEN_LIMIT_FIELD.');
    if (settings.inputTokens < 2048) throw new Error('MODEL_INPUT_TOKENS must be at least 2048.');
    return settings;
}

function validateVector(vector, dimensions) {
    if (!Array.isArray(vector) || vector.length !== dimensions || !vector.every(value => typeof value === 'number' && Number.isFinite(value))) {
        throw new Error(`Expected ${dimensions} finite numeric embedding components.`);
    }
    const norm = vector.reduce((value, component) => Math.hypot(value, component), 0);
    if (!Number.isFinite(norm) || norm === 0) throw new Error('Embedding must have a finite, nonzero norm.');
    return vector.map(value => value / norm);
}

function safeEndpoint(profile, suffix) {
    const endpoint = `${profile.baseUrl}/${suffix}`;
    return profile.apiKey ? endpoint.split(profile.apiKey).join('<redacted>') : endpoint;
}

function requestFailure(error, profile, suffix, timeoutMs) {
    const codes = new Set();
    const pending = [error];
    const seen = new Set();
    while (pending.length && seen.size < 20) {
        const item = pending.shift();
        if (!item || seen.has(item)) continue;
        seen.add(item);
        if (typeof item.code === 'string') codes.add(item.code);
        if (item.cause) pending.push(item.cause);
        if (Array.isArray(item.errors)) pending.push(...item.errors);
    }
    let detail;
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        detail = `timed out after ${timeoutMs / 1000} seconds`;
    } else if (codes.has('UND_ERR_CONNECT_TIMEOUT') || codes.has('ETIMEDOUT')) {
        detail = 'connection timed out before the request completed; check server reachability';
    } else if (codes.has('ECONNREFUSED')) {
        detail = 'connection refused (ECONNREFUSED); no model server is accepting connections at this address';
    } else if (codes.has('ENOTFOUND')) {
        detail = 'hostname not found (ENOTFOUND)';
    } else if (codes.has('EHOSTUNREACH') || codes.has('ENETUNREACH')) {
        detail = 'host or network is unreachable; check the LAN connection and server address';
    } else {
        const known = [...codes].filter(code => /^(?:ECONNRESET|EPIPE|UND_ERR_SOCKET|CERT_HAS_EXPIRED|DEPTH_ZERO_SELF_SIGNED_CERT|ERR_TLS_CERT_ALTNAME_INVALID)$/.test(code));
        detail = known.length ? `network or TLS failure (${known.join(', ')})` : 'network request failed; check the server address and network connection';
    }
    return new Error(`${suffix} failed at ${safeEndpoint(profile, suffix)}: ${detail}. No automatic retry was made.`);
}

class ModelClient {
    constructor(settings) {
        this.settings = settings;
        const { apiKey: llmKey, ...llm } = settings.llm;
        const { apiKey: embeddingKey, ...embedding } = settings.embedding;
        // Identity excludes credentials and includes endpoint, weights revision and prefixes.
        this.identity = {
            llm: { ...llm, inputTokens: settings.inputTokens, outputTokens: settings.outputTokens },
            embedding: { ...embedding, normalization: 'l2' }
        };
    }

    async request(profile, suffix, body) {
        let response;
        try {
            response = await fetch(`${profile.baseUrl}/${suffix}`, {
                method: 'POST', redirect: 'error', signal: AbortSignal.timeout(this.settings.timeoutMs),
                headers: { 'Content-Type': 'application/json', ...(profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {}) },
                body: JSON.stringify(body)
            });
        } catch (error) {
            throw requestFailure(error, profile, suffix, this.settings.timeoutMs);
        }
        // Do not echo server diagnostics: they can contain source text or credentials.
        if (!response.ok) throw new Error(`${suffix} returned HTTP ${response.status} at ${safeEndpoint(profile, suffix)}. Check the configured model and authentication; server response text was omitted.`);
        try { return await response.json(); } catch { throw new Error(`${suffix} returned invalid JSON.`); }
    }

    async chat(messages) {
        if (tokenCount(JSON.stringify(messages)) + 128 > this.settings.inputTokens) {
            throw new Error('Chat input exceeds MODEL_INPUT_TOKENS; reduce unit size or increase the configured budget.');
        }
        const result = await this.request(this.settings.llm, 'chat/completions', {
            model: this.settings.llm.model, messages, temperature: 0,
            [this.settings.llm.tokenLimitField]: this.settings.outputTokens
        });
        const choice = result.choices?.[0];
        if (choice?.finish_reason === 'length') throw new Error('Model output was truncated; increase MODEL_OUTPUT_TOKENS before retrying.');
        if (choice?.message?.refusal || typeof choice?.message?.content !== 'string' || !choice.message.content.trim()) {
            throw new Error('Chat endpoint returned a refusal or no usable text.');
        }
        return choice.message.content.trim();
    }

    async embed(text) {
        const profile = this.settings.embedding;
        const result = await this.request(profile, 'embeddings', {
            model: profile.model, input: `${profile.documentPrefix}${text}`, encoding_format: 'float'
        });
        if (result.model && result.model !== profile.model) throw new Error('Embedding response model differs from EMBEDDING_MODEL.');
        if (result.data?.length !== 1 || result.data[0]?.index !== 0) throw new Error('Embedding endpoint must return exactly one vector at index 0.');
        return validateVector(result.data[0].embedding, profile.dimensions);
    }
}

function embeddingIdentity(client) { return stableHash(client.identity.embedding); }

module.exports = { ModelClient, readModelConfig, validateVector, embeddingIdentity };
