import { getDemoBalanceCents } from './demoBalance';

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
};

test('adds each one-time adjustment once to every account and keeps each schedule stable', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(639_893);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(639_893);
  expect(getDemoBalanceCents('account-2', start, storage)).toBe(639_893);
});

test('continues in randomized increments after $6,000 and totals $200 each day', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const hour = 60 * 60 * 1000;
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(639_893);
  let low = 0;
  let high = 365 * 24;
  while (low < high) {
    const midpoint = Math.floor((low + high) / 2);
    if (getDemoBalanceCents('account-1', start + midpoint * hour, storage) >= 650_000) {
      high = midpoint;
    } else {
      low = midpoint + 1;
    }
  }
  const reachedMaximumAt = start + low * hour;
  const atMaximum = getDemoBalanceCents('account-1', reachedMaximumAt, storage);
  const afterOneDay = getDemoBalanceCents('account-1', reachedMaximumAt + 24 * hour, storage);
  const afterTwoDays = getDemoBalanceCents('account-1', reachedMaximumAt + 48 * hour, storage);

  expect(atMaximum).toBe(650_000);
  const afterTwoHours = getDemoBalanceCents('account-1', reachedMaximumAt + 2 * hour, storage);
  const afterTwelveHours = getDemoBalanceCents('account-1', reachedMaximumAt + 12 * hour, storage);
  expect(afterTwoHours).toBeGreaterThan(atMaximum);
  expect(afterTwelveHours).toBeGreaterThan(afterTwoHours);
  expect(afterTwelveHours).toBeLessThan(670_000);
  expect(afterOneDay).toBe(670_000);
  expect(afterTwoDays - afterOneDay).toBe(20_000);
});

test('keeps account progress when the account session is reset', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const progressedAt = start + 5 * 60 * 60 * 1000;
  const beforeReset = getDemoBalanceCents('account-1', progressedAt, storage);

  storage.setItem('account-session', '');

  expect(getDemoBalanceCents('account-1', progressedAt, storage)).toBe(beforeReset);
  expect(getDemoBalanceCents('account-1', progressedAt + 60_000, storage))
    .toBeGreaterThanOrEqual(beforeReset);
});

test('migrates the existing v3 account start time without restarting its schedule', () => {
  const values = new Map<string, string>([
    ['demo-balance-v3-start:account-1', String(Date.UTC(2025, 0, 1))],
  ]);
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  const now = Date.UTC(2025, 0, 1, 4);

  expect(getDemoBalanceCents('account-1', now, storage)).toBeGreaterThan(639_893);
  expect(values.has('demo-balance-state-v1:account-1')).toBe(true);
});

test('migrates existing v2 progress instead of restarting it at the newer starting amount', () => {
  const values = new Map<string, string>([
    ['demo-balance-v2-start:account-1', String(Date.UTC(2025, 0, 1))],
  ]);
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  const now = Date.UTC(2025, 0, 1, 4);

  expect(getDemoBalanceCents('account-1', now, storage)).toBeGreaterThan(109_893);
  expect(values.has('demo-balance-state-v1:account-1')).toBe(true);
});

test('applies the one-time increase to an existing saved balance only once', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const stateKey = 'demo-balance-state-v1:account-1';
  storage.setItem(stateKey, JSON.stringify({
    startedAt: start,
    startingCents: 589_893,
    maximumReachedAt: null,
    balanceCents: 589_893,
    updatedAt: start,
  }));

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(639_893);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(639_893);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').oneTimeAdjustmentCents).toBe(20_000);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').secondOneTimeAdjustmentCents).toBe(30_000);
});

test('migrates a saved record created with the mistaken raised starting value', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  storage.setItem('demo-balance-state-v1:account-1', JSON.stringify({
    startedAt: start,
    startingCents: 609_893,
    maximumReachedAt: null,
    balanceCents: 609_893,
    updatedAt: start,
  }));

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(639_893);
  expect(getDemoBalanceCents('account-1', start + 5 * 60 * 60 * 1000, storage))
    .toBeGreaterThan(639_893);
});
