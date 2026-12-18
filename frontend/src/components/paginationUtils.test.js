import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaginationItems,
  getPaginationSlice,
} from './paginationUtils.js';

test('buildPaginationItems renders all pages cleanly when totalPages <= 7', () => {
  assert.deepEqual(buildPaginationItems(1, 1), [1]);
  assert.deepEqual(buildPaginationItems(2, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(buildPaginationItems(4, 7), [1, 2, 3, 4, 5, 6, 7]);
});

test('buildPaginationItems renders exact symmetric 1 | 2 | 3 | ... | 12 pattern across states', () => {
  assert.deepEqual(buildPaginationItems(1, 12), [1, 2, 3, 'ellipsis-right', 12]);
  assert.deepEqual(buildPaginationItems(2, 12), [1, 2, 3, 'ellipsis-right', 12]);
  assert.deepEqual(buildPaginationItems(3, 12), [1, 2, 3, 4, 'ellipsis-right', 12]);
  assert.deepEqual(buildPaginationItems(4, 12), [1, 2, 3, 4, 5, 'ellipsis-right', 12]);
  assert.deepEqual(buildPaginationItems(6, 12), [
    1,
    'ellipsis-left',
    5,
    6,
    7,
    'ellipsis-right',
    12,
  ]);
  assert.deepEqual(buildPaginationItems(9, 12), [1, 'ellipsis-left', 8, 9, 10, 11, 12]);
  assert.deepEqual(buildPaginationItems(10, 12), [1, 'ellipsis-left', 9, 10, 11, 12]);
  assert.deepEqual(buildPaginationItems(11, 12), [1, 'ellipsis-left', 10, 11, 12]);
  assert.deepEqual(buildPaginationItems(12, 12), [1, 'ellipsis-left', 10, 11, 12]);
});

test('buildPaginationItems clamps invalid or out-of-range inputs safely', () => {
  assert.deepEqual(buildPaginationItems(0, 0), [1]);
  assert.deepEqual(buildPaginationItems(-5, 12), [1, 2, 3, 'ellipsis-right', 12]);
  assert.deepEqual(buildPaginationItems(99, 12), [1, 'ellipsis-left', 10, 11, 12]);
});

test('getPaginationSlice computes totalPages, clamps page bounds, and slices cleanly', () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ id: i + 1 }));

  const first = getPaginationSlice(rows, 1, 10);
  assert.equal(first.safePage, 1);
  assert.equal(first.totalPages, 3);
  assert.equal(first.startIndex, 0);
  assert.deepEqual(
    first.pagedItems.map((r) => r.id),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );

  // When dataset shrinks after filtering while on page 5, clamps safely to page 3
  const clamped = getPaginationSlice(rows, 5, 10);
  assert.equal(clamped.safePage, 3);
  assert.equal(clamped.totalPages, 3);
  assert.equal(clamped.startIndex, 20);
  assert.deepEqual(
    clamped.pagedItems.map((r) => r.id),
    [21, 22, 23, 24, 25]
  );

  const empty = getPaginationSlice([], 3, 10);
  assert.equal(empty.safePage, 1);
  assert.equal(empty.totalPages, 1);
  assert.deepEqual(empty.pagedItems, []);
});
