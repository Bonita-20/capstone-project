import { randomInt, randomUUID } from 'node:crypto';

// Unambiguous alphabet safe to read aloud (omits 0, O, 1, I, L)
const READABLE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newId() {
  return randomUUID();
}

export function newReference() {
  const part = (length) => {
    let out = '';
    for (let i = 0; i < length; i += 1) {
      out += READABLE_ALPHABET[randomInt(READABLE_ALPHABET.length)];
    }
    return out;
  };
  return `${part(4)}-${part(4)}`;
}
