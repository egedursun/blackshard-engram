import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMemo, useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { MediaItem, Photo } from "@/lib/api";
import { MediaProvider, type MediaStore } from "@/lib/media-context";
import { fixture, inLanguages } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { AttachmentsSection } from "./attachments-section";

const user = userEvent.setup({ delay: null });
const KEY = "m".repeat(32);
const owner = { kind: "memory", key: KEY } as const;
const basePhoto = (fixture("list_photos") as Photo[])[0];
const baseMedia = fixture("media_list") as MediaItem[];
const photo = (i: number): Photo => ({ ...basePhoto, id: `p${i}`.padEnd(32, "0"), ownerKind: "memory", ownerKey: KEY, caption: i === 1 ? "Bodrum'da deniz" : null, position: i });
const media = (kind: "audio" | "video", i: number): MediaItem => ({ ...baseMedia.find((m) => m.kind === kind)!, id: `${kind}${i}`.padEnd(32, "0"), ownerKind: "memory", ownerKey: KEY, position: i, originalName: `${kind}-${i}.${kind === "audio" ? "m4a" : "mov"}`, caption: null });

function Harness({ photos: start = [], items = [], hasOwner = true }: { photos?: Photo[]; items?: MediaItem[]; hasOwner?: boolean }) {
  const [photos, setPhotos] = useState(start);
  const [store, setStore] = useState(items);
  const value = useMemo<MediaStore>(
    () => ({
      media: store,
      add: (list) => setStore((s) => [...s, ...list]),
      update: (item) => setStore((s) => s.map((m) => (m.id === item.id ? item : m))),
      remove: (id) => setStore((s) => s.filter((m) => m.id !== id)),
      removeOwner: () => undefined,
    }),
    [store],
  );
  return (
    <MediaProvider value={value}>
      <AttachmentsSection
        owner={owner}
        photos={photos}
        hasOwner={hasOwner}
        emptyHint="Önce anıyı kaydet."
        onAdded={(p) => setPhotos((list) => [...list, p])}
        onUpdated={(p) => setPhotos((list) => list.map((x) => (x.id === p.id ? p : x)))}
        onRemoved={(id) => setPhotos((list) => list.filter((x) => x.id !== id))}
      />
    </MediaProvider>
  );
}

const A = () => t.attachments;

beforeEach(() => {
  setDeviceLanguage("tr");
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
});

describe("attachments", () => {
  test(
    "with nothing attached it invites to add, and before saving it explains why it can't",
    inLanguages(async () => {
      const view = render(<Harness hasOwner={false} />);
      expect(screen.getByText(A().emptyTitle)).toBeInTheDocument();
      expect(screen.getByText("Önce anıyı kaydet.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(A().add) })).not.toBeInTheDocument();
      view.unmount();
    }),
  );

  test("added files appear by kind and rejected ones are listed with the reason", async () => {
    onCommand("attachments_add", { photos: [photo(1)], media: [media("video", 1), media("audio", 1)], rejected: [{ name: "dev.mkv", reason: "Desteklenmeyen biçim" }] });
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: new RegExp(A().add) }));
    expect(await screen.findByText("Bodrum'da deniz")).toBeInTheDocument();
    expect(screen.getByText("video-1.mov")).toBeInTheDocument();
    expect(screen.getByText("audio-1.m4a")).toBeInTheDocument();
    expect(screen.getByText("dev.mkv")).toBeInTheDocument();
    expect(screen.getByText(A().rejected)).toBeInTheDocument();
    expect(commandCalls("attachments_add")[0]?.args).toEqual({ ownerKind: "memory", ownerKey: KEY });
    expect(screen.getByTitle(A().usageLabel(A().usage.photos, 1, 5))).toBeInTheDocument();
  });

  test("a failed add shows the reason", async () => {
    onCommand("attachments_add", () => {
      throw { code: "io", message: "Dosyalar kopyalanamadı." };
    });
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: new RegExp(A().add) }));
    expect(await screen.findByText("Dosyalar kopyalanamadı.")).toBeInTheDocument();
  });

  test("a caption is edited and saved, and an emptied caption is cleared", async () => {
    onCommand("update_photo_caption", (a: { photoId: string; caption: string | null }) => ({ ...photo(1), caption: a.caption }));
    render(<Harness photos={[photo(1)]} />);
    await user.click(screen.getByRole("button", { name: A().edit }));
    const box = screen.getByRole("textbox", { name: t.photos.section.captionLabel });
    await user.clear(box);
    await user.type(box, "  Gün batımı  ");
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.save) }));
    await waitFor(() => expect(commandCalls("update_photo_caption")[0]?.args).toEqual({ photoId: photo(1).id, caption: "Gün batımı" }));
    expect(await screen.findByText("Gün batımı")).toBeInTheDocument();
    await user.click(screen.getByText("Gün batımı"));
    await user.clear(screen.getByRole("textbox", { name: t.photos.section.captionLabel }));
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(commandCalls("update_photo_caption")[1]?.args).toEqual({ photoId: photo(1).id, caption: null }));
  });

  test("a failed caption save keeps the editor open with the reason", async () => {
    onCommand("media_update_caption", () => {
      throw { code: "validation", message: "Açıklama çok uzun." };
    });
    render(<Harness items={[media("audio", 1)]} />);
    await user.click(screen.getByRole("button", { name: A().edit }));
    await user.type(screen.getByRole("textbox", { name: A().captionLabel.audio }), "Şarkı");
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.save) }));
    expect(await screen.findByText("Açıklama çok uzun.")).toBeInTheDocument();
    await user.click(screen.getByRole("textbox", { name: A().captionLabel.audio }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: A().captionLabel.audio })).not.toBeInTheDocument();
  });

  test("removing a photo or a recording asks first", async () => {
    onCommands({ delete_photo: null, media_delete: null });
    render(<Harness photos={[photo(1)]} items={[media("audio", 1)]} />);
    await user.click(screen.getAllByRole("button", { name: A().remove })[0]);
    let confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(t.photos.section.confirmTitle);
    await user.click(within(confirm).getByRole("button", { name: A().deleteForever }));
    await waitFor(() => expect(commandCalls("delete_photo")[0]?.args).toEqual({ photoId: photo(1).id }));
    await waitFor(() => expect(screen.queryByText("Bodrum'da deniz")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: A().remove }));
    confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(A().confirmTitle.audio);
    await user.click(within(confirm).getByRole("button", { name: A().deleteForever }));
    await waitFor(() => expect(screen.queryByText("audio-1.m4a")).not.toBeInTheDocument());
  });

  test("a full set of attachments disables adding and says so", async () => {
    render(<Harness photos={[1, 2, 3, 4, 5].map(photo)} items={[...[1, 2, 3, 4, 5].map((i) => media("video", i)), ...[1, 2, 3, 4, 5].map((i) => media("audio", i))]} />);
    expect(screen.getByText(A().full)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(A().add) })).toBeDisabled();
  });

  test("photos open in the lightbox and step through", async () => {
    render(<Harness photos={[photo(1), photo(2)]} />);
    await user.click(screen.getAllByRole("button", { name: A().enlarge })[0]);
    const box = await screen.findByRole("dialog");
    await user.keyboard("{ArrowRight}");
    await user.keyboard("{ArrowLeft}");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(box).not.toBeInTheDocument();
  });
});
