export const RULES = {
  ownerSharePercent: 80,
  earningBlockDays: 30,
  payoutMicroUsdPerCredit: 70000,
  replyTrafficHoldCredits: 1,
  priceStepHundredths: 1,
  balanceGraceDays: 90,
  daysPerBillingMonth: 30,
  storageCreditsPerGbMonth: 1,
  serverShareCreditsPerMonth: 30,
  trafficCreditsPerGb: 4,
  storageReservationCreditsPerGb: 3,
  indexCreditsPerGbMonth: 4,
  indexReservationCreditsPerGb: 12,
  ratingWindowMonths: 6,
  ratingWindowDays: 183,
  ratingMin: 1,
  ratingMax: 5,
  ratingHistoryMonths: 12,
  searchPerMinute: 100,
  staleAfterDays: 30,
  resultsPerPage: 10,
  topDocs: 10000,
  maxInspect: 10,
  maxCriteria: 8,
  maxRankTerms: 16,
  maxMessageMb: 250,
  queuePerEngram: 10,
  queueTotal: 100,
  queueTtlHours: 24,
  maxQueueTtlDays: 30,
  maxQueue: 1000,
  maxSpecters: 20,
  maxCustom: 16,
  descriptionMinChars: 100,
  descriptionMaxChars: 300,
  lockFreeAttempts: 5,
  lockBaseSeconds: 30,
  lockMaxMinutes: 15,
  codeMinutes: 15,
  quoteMinutes: 10,
  nameMaxChars: 40,
  specterNameMaxChars: 64,
  maxQuotes: 3,
  offerValidDays: 7,
  offerDeadlineFactor: 2,
  offerMaxDeliveryDays: 365,
} as const;

export const LOCAL_RULES = {
  engramTokensPerHour: 1000000,
  totalTokensPerHour: 3000000,
  concurrentTurns: 4,
  workDiskGb: 20,
  cachedInputDivisor: 10,
  syncEveryMinutes: 60,
  recordingMinutes: 15,
  voiceSampleSeconds: 30,
  experienceAudioHours: 24,
  summaryIdleMinutes: 15,
  compactionPercent: 80,
  maxMessageFiles: 10,
  reachLookbackDays: 7,
  innerStates: 10,
  innerStateChars: 1000,
  innerStateWakes: 1000,
  updateFirstMinutes: 1,
  updateEveryHours: 6,
} as const;

export const MICRO_PER_CREDIT = 1000000;

export const SECOND_MS = 1000;
export const MINUTE_MS = 60000;
export const HOUR_MS = 3600000;
export const DAY_MS = 86400000;

export const RULES_FINGERPRINT =
  "a5fde71b4223588a0ccba0f6094b66d0451eb7c944271a62702a04f3bf87ca0f";
