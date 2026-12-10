'use strict';

const { validateVector } = require('./model-client');

/** Each passage should rank its paired paraphrase above every unrelated control. */
function evaluatePairs(samples, vectors, threshold = 0.6) {
    if (!Array.isArray(samples) || samples.length < 4 || samples.length !== vectors.length ||
        samples.some(sample => !sample.id || !sample.group) || new Set(samples.map(sample => sample.id)).size !== samples.length) {
        throw new Error('Evaluation requires unique passage IDs, groups and one vector per passage.');
    }
    const groups = new Map();
    for (const sample of samples) groups.set(sample.group, (groups.get(sample.group) || 0) + 1);
    if (groups.size < 2 || [...groups.values()].some(count => count !== 2)) {
        throw new Error('Evaluation requires exactly two passages per group and at least two groups.');
    }
    const normalized = vectors.map(vector => validateVector(vector, vectors[0].length));
    const similarity = (a, b) => normalized[a].reduce((sum, value, index) => sum + value * normalized[b][index], 0);
    const queries = samples.map((sample, index) => {
        const candidates = samples.map((other, otherIndex) => ({
            id: other.id, related: other.group === sample.group, similarity: similarity(index, otherIndex)
        })).filter((_other, otherIndex) => otherIndex !== index);
        const paired = candidates.find(other => other.related);
        const strongestControl = Math.max(...candidates.filter(other => !other.related).map(other => other.similarity));
        return { id: sample.id, pairedId: paired.id, positiveSimilarity: paired.similarity,
            strongestControl, margin: paired.similarity - strongestControl };
    });
    const pairs = samples.flatMap((sample, index) => samples.slice(index + 1).map((other, offset) => ({
        left: sample.id, right: other.id, related: sample.group === other.group,
        similarity: similarity(index, index + offset + 1)
    })));
    const positives = pairs.filter(pair => pair.related);
    const negatives = pairs.filter(pair => !pair.related);
    const correct = queries.filter(query => query.margin > 0).length;
    return {
        queries: samples.length, correctNearestNeighbors: correct, top1Accuracy: correct / samples.length,
        minimumMargin: Math.min(...queries.map(query => query.margin)),
        threshold, relatedPairs: positives.length, unrelatedPairs: negatives.length,
        relatedAboveThreshold: positives.filter(pair => pair.similarity >= threshold).length,
        unrelatedAboveThreshold: negatives.filter(pair => pair.similarity >= threshold).length,
        details: queries, pairs
    };
}

module.exports = { evaluatePairs };
