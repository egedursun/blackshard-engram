import { configure } from "@testing-library/react";
import { vi } from "vitest";

configure({ asyncUtilTimeout: 4000 });
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
