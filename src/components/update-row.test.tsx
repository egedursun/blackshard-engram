import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { t } from "@/i18n";
import type { UpdateStatus } from "@/lib/api";
import { fire, inLanguages } from "@/test/backend";
import { commandCalls, onCommands } from "@/test/ipc";
import { UpdateRow } from "./update-row";

const user = userEvent.setup({ delay: null });
const PAGE = "https://github.com/egedursun/blackshard-engram/releases/latest";

function status(over: Partial<UpdateStatus> = {}): UpdateStatus {
  return { current: "0.5.0", phase: "current", managed: "official", selfUpdate: true, version: null, notes: null, page: PAGE, downloaded: 0, total: null, lastCheck: Date.now() - 5 * 60_000, failure: null, asked: false, deferred: false, waiting: null, installWhenReady: false, ...over };
}

function show(initial: UpdateStatus, check: Partial<UpdateStatus> = { phase: "checking", asked: true }) {
  onCommands({
    updates_status: initial,
    updates_check: () => ({ ...initial, ...check }),
    updates_install: () => ({ ...initial, phase: "installing" }),
    "plugin:opener|open_url": null,
  });
  return render(<UpdateRow />);
}

describe("updates row", () => {
  test(
    "shows the last check and checks on request",
    inLanguages(async () => {
      const view = show(status());
      expect(await screen.findByText(t.updates.row.title)).toBeInTheDocument();
      expect(screen.getByText(t.updates.row.current, { exact: false })).toBeInTheDocument();
      expect(screen.getByText(t.updates.row.lastCheck(t.format.minutesAgo("5")), { exact: false })).toBeInTheDocument();
      expect(screen.queryByText(t.updates.row.manual)).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.row.check) }));
      expect(commandCalls("updates_check").length).toBeGreaterThan(0);
      expect(await screen.findByRole("button", { name: new RegExp(t.updates.row.checking) })).toBeDisabled();
      view.unmount();
    }),
  );

  test(
    "follows a download to a ready update",
    inLanguages(async () => {
      const view = show(status({ phase: "downloading", version: "0.6.0", downloaded: 25, total: 100 }));
      expect(await screen.findByText(t.updates.row.downloadingPercent(25), { exact: false })).toBeInTheDocument();
      expect(screen.getByRole("progressbar")).toBeInTheDocument();
      await fire("updates://status", status({ phase: "downloading", version: "0.6.0", downloaded: 10, total: null }));
      expect(screen.getByText(t.updates.row.downloading, { exact: false })).toBeInTheDocument();
      await fire("updates://status", status({ phase: "ready", version: "0.6.0", waiting: "dna" }));
      expect(screen.getByText(t.updates.row.ready("0.6.0"), { exact: false })).toBeInTheDocument();
      expect(screen.getByText(t.updates.notice.waiting(t.updates.jobs.dna))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(t.updates.notice.restart) })).toBeDisabled();
      await fire("updates://status", status({ phase: "ready", version: "0.6.0" }));
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.restart) }));
      expect(commandCalls("updates_install").length).toBeGreaterThan(0);
      expect(await screen.findByText(t.updates.notice.installing, { exact: false })).toBeInTheDocument();
      view.unmount();
    }),
  );

  test(
    "explains a failure only when it was asked for",
    inLanguages(async () => {
      const view = show(status({ phase: "failed", failure: "offline", asked: false, lastCheck: null }));
      expect(await screen.findByText(t.updates.row.never, { exact: false })).toBeInTheDocument();
      expect(screen.queryByText(t.updates.failures.offline)).not.toBeInTheDocument();
      await fire("updates://status", status({ phase: "failed", failure: "signature", asked: true }));
      expect(screen.getByText(t.updates.failures.signature)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.common.retry) }));
      expect(commandCalls("updates_check").length).toBeGreaterThan(0);
      view.unmount();
    }),
  );

  test(
    "an installation that cannot update itself links to the download page",
    inLanguages(async () => {
      const view = show(status({ phase: "available", selfUpdate: false, version: "0.6.0" }));
      expect(await screen.findByText(t.updates.row.available("0.6.0"), { exact: false })).toBeInTheDocument();
      expect(screen.getByText(t.updates.row.manual)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(t.updates.row.check) })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.openPage) }));
      await waitFor(() => expect(commandCalls("plugin:opener|open_url").at(-1)?.args).toMatchObject({ url: PAGE }));
      view.unmount();
    }),
  );

  test(
    "says when the organisation manages updates",
    inLanguages(async () => {
      const off = show(status({ phase: "off", managed: "off", lastCheck: null }));
      expect(await screen.findByText(t.updates.row.off)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(t.updates.row.check) })).not.toBeInTheDocument();
      off.unmount();
      const own = show(status({ managed: "organization" }));
      expect(await screen.findByText(t.updates.row.organization)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(t.updates.row.check) })).toBeEnabled();
      own.unmount();
      const managed = show(status({ managed: "organization", selfUpdate: false, page: null }));
      expect(await screen.findByText(`${t.updates.row.organization} ${t.updates.row.manualManaged}`)).toBeInTheDocument();
      expect(screen.queryByText(new RegExp(t.updates.row.manual))).not.toBeInTheDocument();
      managed.unmount();
      const wrong = show(status({ phase: "failed", managed: "organization", failure: "address", asked: true }));
      expect(await screen.findByText(t.updates.failures.address)).toBeInTheDocument();
      wrong.unmount();
      const dev = show(status({ phase: "off", managed: "unconfigured", lastCheck: null }));
      expect(await screen.findByText(t.updates.row.unconfigured)).toBeInTheDocument();
      dev.unmount();
    }),
  );

  test(
    "a failed install offers to try the install again",
    inLanguages(async () => {
      const view = show(status({ phase: "ready", version: "0.6.0", failure: "install", asked: true }));
      expect(await screen.findByText(t.updates.failures.install)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(t.common.retry) })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.restart) }));
      expect(commandCalls("updates_install").length).toBeGreaterThan(0);
      view.unmount();
    }),
  );
});
