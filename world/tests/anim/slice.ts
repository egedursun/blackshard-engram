// One slice of a long suite, so a test file over about ten minutes can be split into files that a CI shard can take
// (.github/workflows/world-ci.yml): slice `index` of `of` takes every `of`-th move and runs the same tests on it.
export type Slice = { index: number; of: number };

export function inSlice<T>(list: readonly T[], slice?: Slice): T[] {
  return slice ? list.filter((_, i) => i % slice.of === slice.index - 1) : [...list];
}

export function sliceName(slice?: Slice): string {
  return slice ? ` (slice ${slice.index} of ${slice.of})` : "";
}
