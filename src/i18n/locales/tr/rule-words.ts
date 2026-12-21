import { LOCAL_RULES, RULES } from "@/lib/rules.generated";

const MINUTES_PER_HOUR = 60;
const syncHours = LOCAL_RULES.syncEveryMinutes / MINUTES_PER_HOUR;

export const SYNC_EVERY =
  LOCAL_RULES.syncEveryMinutes % MINUTES_PER_HOUR
    ? `${LOCAL_RULES.syncEveryMinutes} dakikada bir`
    : syncHours === 1
      ? "saatte bir"
      : `${syncHours} saatte bir`;
export const PRICE_STEP = (RULES.priceStepHundredths / 100).toLocaleString(
  "tr-TR",
  { minimumFractionDigits: 2 },
);
export const PAYOUT_CAP = (100 / RULES.ownerSharePercent).toLocaleString(
  "tr-TR",
  { maximumFractionDigits: 2 },
);
export const COMMISSION = 100 - RULES.ownerSharePercent;
export const RATING_RANGE = `${RULES.ratingMin} ile ${RULES.ratingMax}`;
const updateMinutes: number = LOCAL_RULES.updateFirstMinutes;
const updateHours: number = LOCAL_RULES.updateEveryHours;
export const UPDATE_FIRST = `${updateMinutes} dakika`;
export const UPDATE_EVERY = updateHours === 1 ? "saatte bir" : `${updateHours} saatte bir`;
