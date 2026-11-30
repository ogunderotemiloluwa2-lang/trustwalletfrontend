import { getDemoBalanceCents } from './demoBalance';

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
};

test('starts at $5,893.00 and keeps the demo schedule stable per account', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(589_300);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(589_300);
  expect(getDemoBalanceCents('account-2', start, storage)).toBe(589_300);
});

test('increases in cent amounts until $6,000, then by $200 per full day', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const hour = 60 * 60 * 1000;
  let reachedMaximumAt = start;
  while (getDemoBalanceCents('account-1', reachedMaximumAt, storage) < 600_000) {
    reachedMaximumAt += hour;
  }
  const atMaximum = getDemoBalanceCents('account-1', reachedMaximumAt, storage);
  const afterOneDay = getDemoBalanceCents('account-1', reachedMaximumAt + 24 * hour, storage);
  const afterTwoDays = getDemoBalanceCents('account-1', reachedMaximumAt + 48 * hour, storage);

  expect(atMaximum).toBe(600_000);
  expect(getDemoBalanceCents('account-1', reachedMaximumAt + 23 * hour, storage)).toBe(atMaximum);
  expect(afterOneDay).toBe(620_000);
  expect(afterTwoDays).toBe(640_000);
});
