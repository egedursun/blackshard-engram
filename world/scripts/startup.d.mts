export declare const STARTUP_BUDGET: { firstFrameMs: number; interactiveMs: number; signedInMs: number; longestMs: number };
export declare const PHASES: string[];
export type StartupLine = { [field: string]: number | string };
export declare function startupProblems(line: StartupLine, budget?: typeof STARTUP_BUDGET): string[];
export declare function startupLines(text: string): StartupLine[];
