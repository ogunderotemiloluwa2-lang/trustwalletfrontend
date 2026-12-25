import { getDemoBalanceCents } from './demoBalance';

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
};

test('sets each account to $9,936.88 once and keeps the new schedule stable', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(993_688);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(993_688);
  expect(getDemoBalanceCents('account-2', start, storage)).toBe(993_688);
});

test('continues the usual randomized $200 daily routine from $9,936.88', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const hour = 60 * 60 * 1000;
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(993_688);
  const afterTwoHours = getDemoBalanceCents('account-1', start + 2 * hour, storage);
  const afterTwelveHours = getDemoBalanceCents('account-1', start + 12 * hour, storage);
  const afterOneDay = getDemoBalanceCents('account-1', start + 24 * hour, storage);
  const afterTwoDays = getDemoBalanceCents('account-1', start + 48 * hour, storage);

  expect(afterTwoHours).toBeGreaterThan(993_688);
  expect(afterTwelveHours).toBeGreaterThan(afterTwoHours);
  expect(afterTwelveHours).toBeLessThan(1_013_688);
  expect(afterOneDay).toBe(1_013_688);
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

  expect(getDemoBalanceCents('account-1', now, storage)).toBe(993_688);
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

  expect(getDemoBalanceCents('account-1', now, storage)).toBe(993_688);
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

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(993_688);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(993_688);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').oneTimeAdjustmentCents).toBe(20_000);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').secondOneTimeAdjustmentCents).toBe(30_000);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').balanceVersion).toBe(3);
});

test('resets an existing progressed account to the requested amount and starts daily growth from there', () => {
  const storage = createStorage();
  const now = Date.UTC(2025, 0, 10);
  const stateKey = 'demo-balance-state-v1:account-1';
  storage.setItem(stateKey, JSON.stringify({
    startedAt: now - 20 * 24 * 60 * 60 * 1000,
    startingCents: 589_893,
    maximumReachedAt: now - 10 * 24 * 60 * 60 * 1000,
    balanceCents: 800_000,
    updatedAt: now - 1_000,
    oneTimeAdjustmentCents: 20_000,
    secondOneTimeAdjustmentCents: 30_000,
  }));

  expect(getDemoBalanceCents('account-1', now, storage)).toBe(993_688);
  expect(getDemoBalanceCents('account-1', now + 24 * 60 * 60 * 1000, storage))
    .toBe(1_013_688);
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

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(993_688);
  expect(getDemoBalanceCents('account-1', start + 5 * 60 * 60 * 1000, storage))
    .toBeGreaterThan(993_688);
});
