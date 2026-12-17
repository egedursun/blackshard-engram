import { LOCAL_RULES } from "@/lib/rules.generated";
export const SAMPLE_RATE = 16_000;
export const MAX_DURATION_MS_CLIENT = LOCAL_RULES.recordingMinutes * 60 * 1000;
export const MIN_DURATION_MS = 800;
export const MAX_PROFILE_NAME_CHARS = 256;

export const DELETE_COUNTDOWN_SECONDS = import.meta.env.DEV ? 3 : 60;
