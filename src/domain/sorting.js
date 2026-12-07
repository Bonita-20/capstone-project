import { DomainError } from './errors.js';

/**
 * Stable merge sort implemented without Array.prototype.sort.
 * Always returns a new array and never mutates the input array.
 */
export function mergeSort(items, compare) {
  if (!Array.isArray(items)) {
    throw new DomainError('VALIDATION', 'items must be an array');
  }
  if (typeof compare !== 'function') {
    throw new DomainError('VALIDATION', 'compare must be a function');
  }
  if (items.length <= 1) {
    return items.slice();
  }

  const mid = Math.floor(items.length / 2);
  const left = mergeSort(items.slice(0, mid), compare);
  const right = mergeSort(items.slice(mid), compare);

  return merge(left, right, compare);
}

function merge(left, right, compare) {
  const result = new Array(left.length + right.length);
  let i = 0;
  let j = 0;
  let k = 0;

  while (i < left.length && j < right.length) {
    // <= preserves stability: equal items keep left before right
    if (compare(left[i], right[j]) <= 0) {
      result[k] = left[i];
      i += 1;
    } else {
      result[k] = right[j];
      j += 1;
    }
    k += 1;
  }

  while (i < left.length) {
    result[k] = left[i];
    i += 1;
    k += 1;
  }

  while (j < right.length) {
    result[k] = right[j];
    j += 1;
    k += 1;
  }

  return result;
}
