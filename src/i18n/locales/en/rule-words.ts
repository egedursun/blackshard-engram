import { LOCAL_RULES, RULES } from "@/lib/rules.generated";

const MINUTES_PER_HOUR = 60;
const syncHours = LOCAL_RULES.syncEveryMinutes / MINUTES_PER_HOUR;

export const SYNC_EVERY =
  LOCAL_RULES.syncEveryMinutes % MINUTES_PER_HOUR
    ? `every ${LOCAL_RULES.syncEveryMinutes} minutes`
    : syncHours === 1
      ? "every hour"
      : `every ${syncHours} hours`;
export const PRICE_STEP = (RULES.priceStepHundredths / 100).toLocaleString(
  "en-US",
  { minimumFractionDigits: 2 },
);
export const PAYOUT_CAP = (100 / RULES.ownerSharePercent).toLocaleString(
  "en-US",
  { maximumFractionDigits: 2 },
);
export const COMMISSION = 100 - RULES.ownerSharePercent;
export const RATING_RANGE = `${RULES.ratingMin} to ${RULES.ratingMax}`;
const updateMinutes: number = LOCAL_RULES.updateFirstMinutes;
const updateHours: number = LOCAL_RULES.updateEveryHours;
export const UPDATE_FIRST = updateMinutes === 1 ? "1 minute" : `${updateMinutes} minutes`;
export const UPDATE_EVERY = updateHours === 1 ? "every hour" : `every ${updateHours} hours`;
