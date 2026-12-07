export const systemClock = Object.freeze({
  now() {
    return new Date();
  },
});

export function createFakeClock(initialTime = '2026-12-01T12:00:00.000Z') {
  let currentMs =
    initialTime instanceof Date ? initialTime.getTime() : Date.parse(initialTime);
  if (Number.isNaN(currentMs)) {
    throw new Error(`Invalid initial clock time: ${initialTime}`);
  }

  return {
    now() {
      return new Date(currentMs);
    },
    advance(ms) {
      currentMs += ms;
      return new Date(currentMs);
    },
    set(nextTime) {
      const parsed = nextTime instanceof Date ? nextTime.getTime() : Date.parse(nextTime);
      if (Number.isNaN(parsed)) {
        throw new Error(`Invalid clock time: ${nextTime}`);
      }
      currentMs = parsed;
      return new Date(currentMs);
    },
  };
}
