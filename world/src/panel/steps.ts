import type { ActivityRecord } from "../protocol";
import type { Api } from "./client";

const STEP_PAGE = 100;
const STEP_PAGES = 10;

export async function allSteps(api: Pick<Api, "activity">, job: string): Promise<ActivityRecord[]> {
  const all: ActivityRecord[] = [];
  let offset: number | null = 0;
  for (let i = 0; i < STEP_PAGES && offset !== null; i++) {
    const page = await api.activity({ job, kind: "tool", sort: "oldest", limit: STEP_PAGE, offset });
    all.push(...page.records);
    offset = page.next_offset;
  }
  return all;
}
