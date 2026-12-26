import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { APP_VERSION } from "@/lib/version";

vi.mock("@/lib/preview-flag", () => ({ isRemote: true, isPreview: false, previewParams: () => ({ user: false, page: null, lang: null, world: false }) }));

import { AboutInfo } from "./info";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

afterEach(() => setDeviceLanguage("tr"));

describe.each(["tr", "en"] as const)("About info on the phone (%s)", (lang) => {
  test.each([
    ["iPhone", IPHONE],
    ["Android", ANDROID],
  ])("shows the version, Apache-2.0, the license and notices links and the phone's own platform (%s), with no Show logs", (expected, agent) => {
    setDeviceLanguage(lang);
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    render(<AboutInfo />);
    const r = t.about.info.release;
    const l = t.about.info.license;
    expect(screen.getByText(`v${APP_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText(APP_VERSION)).toBeInTheDocument();
    const platform = screen.getByText(r.platform).closest("div");
    expect(platform && within(platform).getByText(expected)).toBeInTheDocument();
    expect(screen.getByText("Apache-2.0")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(l.licenseLink) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(l.noticesLink) })).toBeInTheDocument();
    expect(screen.getByText(t.updates.row.phone)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: new RegExp(r.logs) })).not.toBeInTheDocument();
  });
});
