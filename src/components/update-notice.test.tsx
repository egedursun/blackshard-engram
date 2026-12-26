import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { t } from "@/i18n";
import type { UpdateStatus } from "@/lib/api";
import { fire, inLanguages } from "@/test/backend";
import { commandCalls, onCommands } from "@/test/ipc";
import { noticeKind, UpdateNotice } from "./update-notice";
import { UpdateRow } from "./update-row";

const user = userEvent.setup({ delay: null });
const PAGE = "https://github.com/egedursun/blackshard-engram/releases/latest";

function status(over: Partial<UpdateStatus> = {}): UpdateStatus {
  return { current: "0.5.0", phase: "ready", managed: "official", selfUpdate: true, version: "0.6.0", notes: "Hafıza daha sakin.", page: PAGE, downloaded: 10, total: 10, lastCheck: 1, failure: null, asked: false, deferred: false, waiting: null, installWhenReady: false, ...over };
}

function show(initial: UpdateStatus) {
  onCommands({
    updates_status: initial,
    updates_install: () => ({ ...initial, phase: "installing" }),
    updates_later: () => ({ ...initial, deferred: true }),
    "plugin:opener|open_url": null,
  });
  return render(<UpdateNotice />);
}

describe("update notice", () => {
  test("decides which notice belongs to a status", () => {
    expect(noticeKind(null)).toBeNull();
    expect(noticeKind(status({ phase: "downloading" }))).toBeNull();
    expect(noticeKind(status({ deferred: true }))).toBeNull();
    expect(noticeKind(status({ version: null }))).toBeNull();
    expect(noticeKind(status())).toBe("ready");
    expect(noticeKind(status({ phase: "installing" }))).toBe("installing");
    expect(noticeKind(status({ phase: "available", selfUpdate: false }))).toBe("available");
    expect(noticeKind(status({ phase: "failed", failure: "offline", asked: true }))).toBeNull();
  });

  test(
    "a ready update offers a restart with its notes and can wait for later",
    inLanguages(async () => {
      const view = show(status());
      expect(await screen.findByText(t.updates.notice.readyTitle)).toBeInTheDocument();
      expect(screen.getByText(t.updates.notice.readyBody("0.6.0"))).toBeInTheDocument();
      expect(screen.getByText(t.updates.notice.laterHint)).toBeInTheDocument();
      expect(screen.queryByText("Hafıza daha sakin.")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.showNotes) }));
      expect(screen.getByText("Hafıza daha sakin.")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.hideNotes) }));
      expect(screen.queryByText("Hafıza daha sakin.")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.restart) }));
      expect(commandCalls("updates_install").length).toBeGreaterThan(0);
      expect(await screen.findByText(t.updates.notice.installing)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(t.updates.notice.restart) })).not.toBeInTheDocument();
      view.unmount();
    }),
  );

  test(
    "later hides the notice",
    inLanguages(async () => {
      const view = show(status());
      await user.click(await screen.findByRole("button", { name: t.updates.notice.later }));
      expect(commandCalls("updates_later").length).toBeGreaterThan(0);
      expect(screen.queryByText(t.updates.notice.readyTitle)).not.toBeInTheDocument();
      view.unmount();
    }),
  );

  test(
    "a running job holds the restart back and says which job",
    inLanguages(async () => {
      const view = show(status({ waiting: "engrave" }));
      expect(await screen.findByText(t.updates.notice.waiting(t.updates.jobs.engrave))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(t.updates.notice.restart) })).toBeDisabled();
      await fire("updates://status", status({ waiting: null }));
      expect(screen.getByRole("button", { name: new RegExp(t.updates.notice.restart) })).toBeEnabled();
      view.unmount();
    }),
  );

  test(
    "a failed install is explained with a retry",
    inLanguages(async () => {
      const view = show(status({ failure: "disk", asked: true }));
      expect(await screen.findByText(t.updates.failures.disk)).toBeInTheDocument();
      expect(screen.getByText(t.updates.notice.failedTitle)).toBeInTheDocument();
      expect(screen.queryByText(t.updates.notice.readyTitle)).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.restart) }));
      expect(commandCalls("updates_install").length).toBeGreaterThan(0);
      view.unmount();
    }),
  );

  test(
    "a package that cannot update itself points to the download page",
    inLanguages(async () => {
      const view = show(status({ phase: "available", selfUpdate: false, notes: null }));
      expect(await screen.findByText(t.updates.notice.availableTitle)).toBeInTheDocument();
      expect(screen.getByText(t.updates.notice.availableBody("0.6.0"))).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(t.updates.notice.showNotes) })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.notice.openPage) }));
      await waitFor(() => expect(commandCalls("plugin:opener|open_url").at(-1)?.args).toMatchObject({ url: PAGE }));
      view.unmount();
    }),
  );

  test(
    "an organisation's own feed without a page sends people to their IT team",
    inLanguages(async () => {
      const view = show(status({ phase: "available", selfUpdate: false, managed: "organization", page: null }));
      expect(await screen.findByText(t.updates.notice.availableManaged("0.6.0"))).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(t.updates.notice.openPage) })).not.toBeInTheDocument();
      view.unmount();
    }),
  );

  test("nothing is shown while nothing is ready", async () => {
    show(status({ phase: "current", version: null }));
    await fire("updates://status", status({ phase: "downloading", downloaded: 4 }));
    expect(screen.queryByRole("status", { name: t.updates.notice.label })).not.toBeInTheDocument();
    await fire("updates://status", status());
    expect(screen.getByRole("status", { name: t.updates.notice.label })).toBeInTheDocument();
  });

  test(
    "the updates row is the only place while it is on screen",
    inLanguages(async () => {
      onCommands({ updates_status: status() });
      const view = render(
        <>
          <UpdateNotice />
          <UpdateRow />
        </>,
      );
      expect(await screen.findByText(t.updates.row.ready("0.6.0"))).toBeInTheDocument();
      expect(screen.queryByRole("status", { name: t.updates.notice.label })).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: new RegExp(t.updates.notice.restart) })).toHaveLength(1);
      view.rerender(<UpdateNotice />);
      expect(await screen.findByRole("status", { name: t.updates.notice.label })).toBeInTheDocument();
      view.unmount();
    }),
  );
});
