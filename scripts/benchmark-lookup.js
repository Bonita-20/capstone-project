import { performance } from 'node:perf_hooks';
import { newId, newReference } from '../src/domain/ids.js';

const BOOKINGS = 100_000;
const LOOKUPS = 500;

const bookingsArray = [];
const bookingsMap = new Map();

for (let i = 0; i < BOOKINGS; i += 1) {
  const ref = `${newReference()}-${i}`;
  const booking = { id: newId(), reference: ref, quantity: 1, totalCents: 250000 };
  bookingsArray.push(booking);
  bookingsMap.set(ref, booking);
}

// Spread lookup targets across the dataset
const sampleRefs = [];
for (let i = 0; i < LOOKUPS; i += 1) {
  const index = Math.floor((BOOKINGS * (i + 1)) / (LOOKUPS + 1));
  sampleRefs.push(bookingsArray[index].reference);
}

const mapStart = performance.now();
let mapHits = 0;
for (const ref of sampleRefs) {
  if (bookingsMap.get(ref)) mapHits += 1;
}
const mapMs = performance.now() - mapStart;

const arrStart = performance.now();
let arrHits = 0;
for (const ref of sampleRefs) {
  if (bookingsArray.find((b) => b.reference === ref)) arrHits += 1;
}
const arrMs = performance.now() - arrStart;

console.log('=== Booking Reference Lookup Benchmark ===');
console.log(`Dataset: ${BOOKINGS.toLocaleString()} bookings | Lookups: ${LOOKUPS.toLocaleString()}`);
console.log(`Map.get    (O(1)): ${mapMs.toFixed(3)} ms (${mapHits} hits)`);
console.log(`Array.find (O(n)): ${arrMs.toFixed(3)} ms (${arrHits} hits)`);
console.log(`Speedup: ${(arrMs / Math.max(mapMs, 0.001)).toFixed(1)}x faster with Map.get`);
console.log(
  '\nWhy: Map.get computes a hash to jump straight to the entry in O(1) average time,\n' +
    'while Array.find scans elements one by one in O(n) time.\n' +
    'Try doubling BOOKINGS and running again: Array.find roughly doubles while Map.get stays flat.',
);
