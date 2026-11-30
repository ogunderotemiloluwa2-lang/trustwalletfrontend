import { getDemoBalanceCents } from './demoBalance';

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
};

test('starts every account at $5,698.93 and keeps each demo schedule stable', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(569_893);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(569_893);
  expect(getDemoBalanceCents('account-2', start, storage)).toBe(569_893);
});

test('increases in cent amounts until $6,000, then by $200 per full day', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const hour = 60 * 60 * 1000;
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(569_893);
  let low = 0;
  let high = 365 * 24;
  while (low < high) {
    const midpoint = Math.floor((low + high) / 2);
    if (getDemoBalanceCents('account-1', start + midpoint * hour, storage) >= 600_000) {
      high = midpoint;
    } else {
      low = midpoint + 1;
    }
  }
  const reachedMaximumAt = start + low * hour;
  const atMaximum = getDemoBalanceCents('account-1', reachedMaximumAt, storage);
  const afterOneDay = getDemoBalanceCents('account-1', reachedMaximumAt + 24 * hour, storage);
  const afterTwoDays = getDemoBalanceCents('account-1', reachedMaximumAt + 48 * hour, storage);

  const firstIncreaseHour = getDemoBalanceCents('account-1', start + hour, storage) > 569_893 ? 1 : 2;
  expect(getDemoBalanceCents('account-1', start + firstIncreaseHour * hour, storage))
    .toBeGreaterThan(569_893);
  expect(atMaximum).toBe(600_000);
  expect(getDemoBalanceCents('account-1', reachedMaximumAt + 23 * hour, storage)).toBe(atMaximum);
  expect(afterOneDay).toBe(620_000);
  expect(afterTwoDays).toBe(640_000);
});
