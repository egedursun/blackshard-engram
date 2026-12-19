import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatAttachmentRef } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, inLanguages, installBackend, message, session } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

const user = userEvent.setup({ delay: null });
const M = () => t.chat.media;

const att = (id: string, kind: ChatAttachmentRef["kind"], name: string, over: Partial<ChatAttachmentRef> = {}): ChatAttachmentRef => ({ id: id.padEnd(32, "0"), kind, name, chars: kind === "document" ? 2400 : null, truncated: false, path: `/data/archive/${name}`, bytes: 120_000, ...over });

const files = [
  att("a1", "image", "deniz.jpg"),
  att("a2", "image", "kapadokya.png"),
  att("a3", "document", "kira.pdf"),
  att("a4", "video", "dogum-gunu.mp4"),
  att("a5", "audio", "sesli-not.m4a"),
  att("a6", "package", "tatil.zip"),
  att("a7", "file", "plan.psd"),
  att("a8", "image", "silinen.jpg", { missing: true }),
];

function renderChat() {
  const s = session({ title: "Ekler" });
  const sent = message({ sessionId: s.id, role: "user", seq: 1, content: { text: "Bunlara bak", attachments: files } });
  installBackend({ chat_sessions_page: { items: [s], nextOffset: null, total: 1 }, chat_messages: [sent, message({ sessionId: s.id, seq: 2 })] });
  localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(s.id));
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
});

afterEach(() => resetComposerDrafts());

describe("files sent in chat", () => {
  test(
    "every kind of file is shown with its name and a missing one says so",
    inLanguages(async () => {
      const view = renderChat();
      expect(await screen.findByText("Bunlara bak")).toBeInTheDocument();
      for (const name of ["kira.pdf", "tatil.zip", "plan.psd"]) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
      expect(screen.getByRole("button", { name: M().enlarge("deniz.jpg") })).toBeInTheDocument();
      expect(screen.getAllByText(new RegExp(M().missingShort + "|" + M().missingTitle)).length).toBeGreaterThan(0);
      view.unmount();
    }),
  );

  test("images open in a viewer that steps through the chat's images and skips missing ones", async () => {
    renderChat();
    await user.click(await screen.findByRole("button", { name: M().enlarge("deniz.jpg") }));
    const viewer = await screen.findByRole("dialog");
    expect(within(viewer).getAllByText(M().position("1", "2")).length).toBeGreaterThan(0);
    expect(within(viewer).getAllByRole("button", { name: M().previous })[0]).toBeDisabled();
    await user.click(within(viewer).getAllByRole("button", { name: M().next })[0]);
    expect(within(viewer).getAllByText(M().position("2", "2")).length).toBeGreaterThan(0);
    await user.keyboard("{ArrowLeft}");
    expect(within(viewer).getAllByText(M().position("1", "2")).length).toBeGreaterThan(0);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("downloading from the viewer saves a copy and says where", async () => {
    onCommand("archive_save_copy", "/Users/elif/Downloads/deniz.jpg");
    renderChat();
    await user.click(await screen.findByRole("button", { name: M().enlarge("deniz.jpg") }));
    const viewer = await screen.findByRole("dialog");
    await user.click(within(viewer).getByRole("button", { name: M().downloadNamed("deniz.jpg") }));
    await waitFor(() => expect(commandCalls("archive_save_copy")[0]?.args).toEqual({ id: files[0].id }));
    expect(await within(viewer).findByText(M().savedTo("/Users/elif/Downloads/deniz.jpg"))).toBeInTheDocument();
  });

  test("a failed download says why", async () => {
    onCommand("archive_save_copy", () => {
      throw { code: "io", message: "Disk dolu." };
    });
    renderChat();
    await screen.findByText("Bunlara bak");
    await user.click(screen.getAllByRole("button", { name: M().downloadNamed("kira.pdf") })[0]);
    expect(await screen.findByText(M().failed("Disk dolu."))).toBeInTheDocument();
  });

  test("a video opens its player", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    renderChat();
    await user.click(await screen.findByRole("button", { name: M().play("dogum-gunu.mp4") }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
