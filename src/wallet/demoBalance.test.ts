import { getDemoBalanceCents } from './demoBalance';

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
};

test('adds $4,800 once to each new account balance', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_572_378);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_572_378);
  expect(getDemoBalanceCents('account-2', start, storage)).toBe(1_572_378);
});

test('continues the usual randomized $200 daily routine after the one-time increase', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const hour = 60 * 60 * 1000;
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_572_378);
  const afterTwoHours = getDemoBalanceCents('account-1', start + 2 * hour, storage);
  const afterTwelveHours = getDemoBalanceCents('account-1', start + 12 * hour, storage);
  const afterOneDay = getDemoBalanceCents('account-1', start + 24 * hour, storage);
  const afterTwoDays = getDemoBalanceCents('account-1', start + 48 * hour, storage);

  expect(afterTwoHours).toBeGreaterThan(1_572_378);
  expect(afterTwelveHours).toBeGreaterThan(afterTwoHours);
  expect(afterTwelveHours).toBeLessThan(1_592_378);
  expect(afterOneDay).toBe(1_592_378);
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

  expect(getDemoBalanceCents('account-1', now, storage)).toBe(1_572_378);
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

  expect(getDemoBalanceCents('account-1', now, storage)).toBe(1_572_378);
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

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_141_893);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_141_893);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').oneTimeAdjustmentCents).toBe(20_000);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').secondOneTimeAdjustmentCents).toBe(30_000);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').accountIncreaseCents).toBe(22_000);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').additionalIncreaseCents).toBe(480_000);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').balanceVersion).toBe(4);
});

test('adds $4,800 to existing progressed balances without resetting daily growth', () => {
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

  expect(getDemoBalanceCents('account-1', now, storage)).toBe(1_352_000);
  expect(getDemoBalanceCents('account-1', now + 24 * 60 * 60 * 1000, storage))
    .toBe(1_372_000);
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

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_141_893);
  expect(getDemoBalanceCents('account-1', start + 5 * 60 * 60 * 1000, storage))
    .toBeGreaterThan(1_141_893);
});

test('adds $4,800 to a previously higher balance once', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const maximumReachedAt = start - 12 * 24 * 60 * 60 * 1000;
  const stateKey = 'demo-balance-state-v1:account-1';
  storage.setItem(stateKey, JSON.stringify({
    startedAt: maximumReachedAt,
    startingCents: 600_000,
    maximumReachedAt,
    balanceCents: 1_211_688,
    updatedAt: start,
    oneTimeAdjustmentCents: 20_000,
    secondOneTimeAdjustmentCents: 30_000,
    balanceAdjustmentCents: 321_688,
    balanceVersion: 2,
  }));

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_713_688);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_713_688);
  expect(JSON.parse(storage.getItem(stateKey) ?? '{}').additionalIncreaseCents).toBe(480_000);
});

test('adds $4,800 once to an account saved at the previous shared baseline', () => {
  const storage = createStorage();
  const start = Date.UTC(2025, 0, 1);
  const stateKey = 'demo-balance-state-v1:account-1';
  storage.setItem(stateKey, JSON.stringify({
    startedAt: start,
    startingCents: 600_000,
    maximumReachedAt: start,
    balanceCents: 1_092_378,
    updatedAt: start,
    oneTimeAdjustmentCents: 20_000,
    secondOneTimeAdjustmentCents: 30_000,
    balanceAdjustmentCents: 420_378,
    accountIncreaseCents: 22_000,
    balanceVersion: 4,
  }));

  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_572_378);
  expect(getDemoBalanceCents('account-1', start, storage)).toBe(1_572_378);
  expect(
    getDemoBalanceCents('account-1', start + 24 * 60 * 60 * 1000, storage)
  ).toBe(1_592_378);
});
