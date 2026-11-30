const STARTING_CENTS = 569_893;
const MAX_CENTS = 600_000;
const STEP_MIN_CENTS = 100;
const STEP_RANGE_CENTS = 500;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DAILY_INCREASE_CENTS = 20_000;
const MAX_STEPS = 10_000;

const hash = (value: string): number => {
  let result = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    result = Math.imul(result ^ value.charCodeAt(index), 16_777_619);
  }
  return result >>> 0;
};

export const getDemoBalanceCents = (
  accountId: string,
  now = Date.now(),
  storage: Pick<Storage, 'getItem' | 'setItem'> = window.localStorage
): number => {
  const key = `demo-balance-v3-start:${encodeURIComponent(accountId)}`;
  const savedStart = Number(storage.getItem(key));
  const startedAt = Number.isFinite(savedStart) && savedStart > 0
    ? savedStart
    : now;
  if (startedAt !== savedStart) storage.setItem(key, String(startedAt));

  let balance = STARTING_CENTS;
  let reachedMaximumAt: number | null = null;
  let step = 0;
  let nextAt = startedAt;
  while (balance < MAX_CENTS && step < MAX_STEPS) {
    const seed = hash(`${accountId}:${step}`);
    nextAt += (1 + (seed % 2)) * HOUR_MS;
    if (nextAt > now) break;
    balance += STEP_MIN_CENTS + (hash(`${accountId}:${step}:amount`) % STEP_RANGE_CENTS);
    step += 1;
    if (balance >= MAX_CENTS) {
      balance = MAX_CENTS;
      reachedMaximumAt = nextAt;
    }
  }

  if (reachedMaximumAt !== null && now > reachedMaximumAt) {
    balance += Math.floor((now - reachedMaximumAt) / DAY_MS) * DAILY_INCREASE_CENTS;
  }
  return balance;
};
