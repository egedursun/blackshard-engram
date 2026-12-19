import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { Photo } from "@/lib/api";
import { fixture, inLanguages } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { PhotoLightbox } from "./photo-lightbox";

const user = userEvent.setup({ delay: null });
const base = (fixture("list_photos") as Photo[])[0];
const photo = (over: Partial<Photo>): Photo => ({ ...base, ...over });
const L = () => t.photos.lightbox;

function Harness({ photos, start = 0, ...handlers }: { photos: Photo[]; start?: number } & Partial<Parameters<typeof PhotoLightbox>[0]>) {
  const [index, setIndex] = useState<number | null>(start);
  return <PhotoLightbox photos={photos} index={index} onIndexChange={setIndex} onClose={() => setIndex(null)} {...handlers} />;
}

beforeEach(() => {
  setDeviceLanguage("tr");
  onCommand("specters_hidden", []);
});

describe("photo lightbox", () => {
  test(
    "steps through photos with buttons and arrows and closes with Escape",
    inLanguages(async () => {
      const photos = [photo({ id: "1".repeat(32), caption: "Bir" }), photo({ id: "2".repeat(32), caption: "İki" })];
      const view = render(<Harness photos={photos} onPhotoUpdated={() => undefined} />);
      expect(screen.getByText(L().position("1", "2"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: L().previous })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: L().next }));
      expect(screen.getByText(L().position("2", "2"))).toBeInTheDocument();
      await user.keyboard("{ArrowLeft}");
      expect(screen.getByText(L().position("1", "2"))).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      view.unmount();
    }),
  );

  test("a photo attached elsewhere leads to its owner", async () => {
    const onOpenMemory = vi.fn();
    const onOpenWriting = vi.fn();
    const onOpenPerson = vi.fn();
    const photos = [photo({ id: "a".repeat(32), ownerKind: "memory", ownerKey: "m1" }), photo({ id: "b".repeat(32), ownerKind: "writing", ownerKey: "w1" }), photo({ id: "c".repeat(32), ownerKind: "person", ownerKey: "p1" })];
    render(<Harness photos={photos} onOpenMemory={onOpenMemory} onOpenWriting={onOpenWriting} onOpenPerson={onOpenPerson} writingTitles={{ w1: "Anneme mektup" }} peopleTitles={{ p1: "Deniz" }} />);
    await user.click(screen.getByRole("button", { name: new RegExp(L().goToMemory) }));
    expect(onOpenMemory).toHaveBeenCalledWith("m1");
    await user.click(screen.getByRole("button", { name: L().next }));
    expect(screen.getByText(L().writing("Anneme mektup"))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(L().goToWriting) }));
    expect(onOpenWriting).toHaveBeenCalledWith("w1");
    await user.click(screen.getByRole("button", { name: L().next }));
    await user.click(screen.getByRole("button", { name: new RegExp(L().goToPerson) }));
    expect(onOpenPerson).toHaveBeenCalledWith("p1");
  });

  test("a standalone photo's caption and date are edited and saved", async () => {
    const standalone = photo({ ownerKind: "standalone", caption: "Eski", takenOn: null });
    onCommands({
      update_photo_caption: (a: { caption: string | null }) => ({ ...standalone, caption: a.caption }),
      update_photo_date: (a: { date: string | null }) => ({ ...standalone, caption: "Yeni", takenOn: a.date }),
    });
    const onPhotoUpdated = vi.fn();
    render(<Harness photos={[standalone]} onPhotoUpdated={onPhotoUpdated} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.edit) }));
    const box = screen.getByPlaceholderText(L().captionPlaceholder);
    await user.clear(box);
    await user.type(box, " Yeni ");
    await user.click(screen.getByRole("button", { name: t.photos.date }));
    const days = screen.getAllByRole("gridcell").filter((d) => !(d as HTMLButtonElement).disabled);
    await user.click(days[0]);
    await user.click(screen.getByRole("button", { name: new RegExp(`^${t.common.save}$`) }));
    await waitFor(() => expect(onPhotoUpdated).toHaveBeenCalled());
    expect(commandCalls("update_photo_caption")[0]?.args).toMatchObject({ caption: "Yeni" });
    expect(commandCalls("update_photo_date")).toHaveLength(1);
  });

  test("Escape leaves editing without closing the lightbox, and a failed save shows why", async () => {
    const standalone = photo({ ownerKind: "standalone", caption: "Eski" });
    onCommand("update_photo_caption", () => {
      throw { code: "io", message: "Kaydedilemedi." };
    });
    render(<Harness photos={[standalone]} onPhotoUpdated={() => undefined} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.edit) }));
    await user.type(screen.getByPlaceholderText(L().captionPlaceholder), "!");
    await user.click(screen.getByRole("button", { name: new RegExp(`^${t.common.save}$`) }));
    expect(await screen.findByText("Kaydedilemedi.")).toBeInTheDocument();
    await user.click(screen.getByPlaceholderText(L().captionPlaceholder));
    await user.keyboard("{Escape}");
    expect(screen.queryByPlaceholderText(L().captionPlaceholder)).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("a standalone photo is deleted after confirming", async () => {
    const standalone = photo({ ownerKind: "standalone" });
    onCommand("delete_photo", null);
    const onPhotoRemoved = vi.fn();
    render(<Harness photos={[standalone]} onPhotoUpdated={() => undefined} onPhotoRemoved={onPhotoRemoved} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.delete) }));
    expect(screen.getByText(L().confirmDelete)).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: new RegExp(`^${t.common.delete}$`) }).at(-1)!);
    await waitFor(() => expect(onPhotoRemoved).toHaveBeenCalledWith(standalone.id));
  });
});
