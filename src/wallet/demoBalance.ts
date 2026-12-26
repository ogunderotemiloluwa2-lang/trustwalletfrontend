const STARTING_CENTS = 589_893;
const ONE_TIME_INCREASE_CENTS = 20_000;
const SECOND_ONE_TIME_INCREASE_CENTS = 30_000;
const BALANCE_TARGET_CENTS = 1_092_378;
const ACCOUNT_INCREASE_CENTS = 22_000;
const ADDITIONAL_INCREASE_CENTS = 480_000;
const BALANCE_VERSION = 4;
const MAX_CENTS = 600_000;
const STEP_MIN_CENTS = 100;
const STEP_RANGE_CENTS = 500;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DAILY_INCREASE_CENTS = 20_000;
const MAX_STEPS = 10_000;
const DAILY_EVENT_COUNT = 12;
const BALANCE_STATE_PREFIX = 'demo-balance-state-v1:';
const LEGACY_START_PREFIXES = ['demo-balance-v3-start:', 'demo-balance-v2-start:', 'demo-balance-start:'];

interface DemoBalanceState {
  startedAt: number;
  startingCents: number;
  oneTimeAdjustmentCents?: number;
  secondOneTimeAdjustmentCents?: number;
  balanceAdjustmentCents?: number;
  accountIncreaseCents?: number;
  additionalIncreaseCents?: number;
  balanceVersion?: number;
  maximumReachedAt: number | null;
  balanceCents: number;
  updatedAt: number;
}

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
  const accountKey = encodeURIComponent(accountId);
  const stateKey = `${BALANCE_STATE_PREFIX}${accountKey}`;
  let state: DemoBalanceState | null = null;
  let hasSavedBalance = false;
  const rawState = storage.getItem(stateKey);
  if (rawState) {
    try {
      const parsed: unknown = JSON.parse(rawState);
      if (parsed && typeof parsed === 'object') {
        const candidate = parsed as Partial<DemoBalanceState>;
        if (
          Number.isFinite(candidate.startedAt) &&
          Number.isFinite(candidate.startingCents) &&
          Number.isFinite(candidate.balanceCents) &&
          Number.isFinite(candidate.updatedAt) &&
          (candidate.maximumReachedAt === null || Number.isFinite(candidate.maximumReachedAt))
        ) {
          state = candidate as DemoBalanceState;
          hasSavedBalance = true;
          if (state.startingCents === 609_893 && state.maximumReachedAt === null) {
            state.startingCents = STARTING_CENTS;
          }
          state.oneTimeAdjustmentCents ??= ONE_TIME_INCREASE_CENTS;
          state.secondOneTimeAdjustmentCents ??= SECOND_ONE_TIME_INCREASE_CENTS;
        }
      }
    } catch {
      state = null;
    }
  }

  if (!state) {
    let startedAt = now;
    let startingCents = STARTING_CENTS;
    for (const prefix of LEGACY_START_PREFIXES) {
      const savedStart = Number(storage.getItem(`${prefix}${accountKey}`));
      if (Number.isFinite(savedStart) && savedStart > 0) {
        startedAt = savedStart;
        if (prefix.includes('v2')) startingCents = 59_893;
        break;
      }
    }
    state = {
      startedAt,
      startingCents,
      oneTimeAdjustmentCents: ONE_TIME_INCREASE_CENTS,
      secondOneTimeAdjustmentCents: SECOND_ONE_TIME_INCREASE_CENTS,
      maximumReachedAt: null,
      balanceCents: startingCents,
      updatedAt: startedAt,
    };
  }

  state.oneTimeAdjustmentCents ??= ONE_TIME_INCREASE_CENTS;
  state.secondOneTimeAdjustmentCents ??= SECOND_ONE_TIME_INCREASE_CENTS;
  state.accountIncreaseCents ??= ACCOUNT_INCREASE_CENTS;
  state.additionalIncreaseCents ??= ADDITIONAL_INCREASE_CENTS;
  if (state.balanceVersion !== BALANCE_VERSION) {
    if (!hasSavedBalance) {
      state.startedAt = now;
      state.startingCents = MAX_CENTS;
      state.maximumReachedAt = now;
      state.balanceAdjustmentCents =
        BALANCE_TARGET_CENTS -
        MAX_CENTS -
        state.oneTimeAdjustmentCents -
        state.secondOneTimeAdjustmentCents -
        state.accountIncreaseCents;
    } else {
      state.balanceAdjustmentCents ??= 0;
    }
    state.balanceVersion = BALANCE_VERSION;
  }

  let balance = state.startingCents;
  let reachedMaximumAt: number | null = null;
  let step = 0;
  let nextAt = state.startedAt;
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

  const maximumAt = state.maximumReachedAt ?? reachedMaximumAt;
  if (maximumAt !== null && now > maximumAt) {
    const elapsed = now - maximumAt;
    const completedDays = Math.floor(elapsed / DAY_MS);
    balance = MAX_CENTS + completedDays * DAILY_INCREASE_CENTS;

    const dayIndex = completedDays;
    const weights = Array.from({ length: DAILY_EVENT_COUNT }, (_, eventIndex) =>
      500 + (hash(`${accountId}:${dayIndex}:${eventIndex}:weight`) % 1000)
    );
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    let allocated = 0;

    weights.forEach((weight, eventIndex) => {
      const amount = eventIndex === DAILY_EVENT_COUNT - 1
        ? DAILY_INCREASE_CENTS - allocated
        : Math.floor(DAILY_INCREASE_CENTS * weight / totalWeight);
      allocated += amount;
      const eventAt = maximumAt + completedDays * DAY_MS +
        eventIndex * 2 * HOUR_MS + HOUR_MS +
        (hash(`${accountId}:${dayIndex}:${eventIndex}:time`) % HOUR_MS);
      if (eventAt <= now) balance += amount;
    });
  }

  state.maximumReachedAt = maximumAt;
  balance += state.oneTimeAdjustmentCents ?? ONE_TIME_INCREASE_CENTS;
  balance += state.secondOneTimeAdjustmentCents ?? SECOND_ONE_TIME_INCREASE_CENTS;
  balance += state.balanceAdjustmentCents ?? 0;
  balance += state.accountIncreaseCents;
  balance += state.additionalIncreaseCents;
  state.balanceCents = balance;
  state.updatedAt = now;
  storage.setItem(stateKey, JSON.stringify(state));
  return balance;
};
