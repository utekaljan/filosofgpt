'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluatePairs } = require('../src/lib/embedding-evaluation');

test('semantic evaluation counts paired ranking, controls and failures without treating ties as success', () => {
    const samples = [{ id: 'a1', group: 'a' }, { id: 'a2', group: 'a' },
        { id: 'b1', group: 'b' }, { id: 'b2', group: 'b' }];
    const scores = evaluatePairs(samples, [[1, 0], [1, 0.1], [0, 1], [0.1, 1]]);
    assert.equal(scores.top1Accuracy, 1);
    assert.equal(scores.correctNearestNeighbors, 4);
    assert.equal(scores.relatedAboveThreshold, 2);
    assert.equal(scores.unrelatedAboveThreshold, 0);
    assert.equal(scores.unrelatedPairs, 4);
    assert.ok(scores.minimumMargin > 0);
    const ties = evaluatePairs(samples, samples.map(() => [1, 0]));
    assert.equal(ties.correctNearestNeighbors, 0);
    assert.equal(ties.unrelatedAboveThreshold, 4);
    assert.throws(() => evaluatePairs(samples, [[1, 0]]), /one vector/);
    assert.throws(() => evaluatePairs(samples, [[0, 0], [1, 0], [0, 1], [0, 1]]), /nonzero/);
});
