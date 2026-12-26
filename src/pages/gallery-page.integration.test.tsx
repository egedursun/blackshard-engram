import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { MediaItem, Photo } from "@/lib/api";
import { MediaProvider } from "@/lib/media-context";
import { commandCalls, onCommands } from "@/test/ipc";
import { NOW, media, photo, visionReady, idleTask } from "@/test/engram-fixtures";

import { GalleryPage } from "./gallery-page";

const seedPhotos = () => [
  photo("s1", { ownerKind: "standalone", takenOn: "2010-08-01", caption: "Sahilde", createdAt: NOW - 1000 }),
  photo("m1", { ownerKind: "memory", ownerKey: "mem", caption: null, createdAt: NOW - 2000 }),
  photo("w1", { ownerKind: "writing", ownerKey: "wr", caption: "Zarf", createdAt: NOW - 3000 }),
];

function Harness({ initialMedia = [] as MediaItem[], initialPhotos = seedPhotos(), handlers = {} as Record<string, (id: string) => void> }) {
  const [photos, setPhotos] = useState<Photo[]>(initialPhotos);
  const [items, setItems] = useState(initialMedia);
  const store = {
    media: items,
    add: (next: MediaItem[]) => setItems((prev) => [...prev, ...next]),
    update: (item: MediaItem) => setItems((prev) => prev.map((m) => (m.id === item.id ? item : m))),
    remove: (id: string) => setItems((prev) => prev.filter((m) => m.id !== id)),
    removeOwner: () => undefined,
  };
  return (
    <MediaProvider value={store}>
      <GalleryPage
        photos={photos}
        vision={visionReady}
        visionDownload={idleTask()}
        birthDate="1990-06-15"
        onPhotoAdded={(p) => setPhotos((prev) => [...prev, p])}
        onPhotoUpdated={(p) => setPhotos((prev) => prev.map((x) => (x.id === p.id ? p : x)))}
        onPhotoRemoved={(id) => setPhotos((prev) => prev.filter((x) => x.id !== id))}
        onOpenQuestion={handlers.question ?? vi.fn()}
        onOpenMemory={handlers.memory ?? vi.fn()}
        onOpenWriting={handlers.writing ?? vi.fn()}
        writingTitles={{ wr: "Anneme mektup" }}
        memoryOwners={{ mem: { from: "2001-06-01", to: "2001-08-31", label: "2001 yazı" } }}
        onOpenExperience={vi.fn()}
        onOpenPerson={vi.fn()}
        onOpenAnecdote={vi.fn()}
        peopleTitles={{}}
        anecdoteTitles={{}}
        experienceTitles={{}}
        profileId="prof1"
      />
    </MediaProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  onCommands({ specters_hidden: [] });
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => setDeviceLanguage("tr"));

describe.each(["tr", "en"] as const)("gallery page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("filters by source, searches and switches to videos", async () => {
    const user = userEvent.setup();
    render(<Harness initialMedia={[media("v1", { kind: "video", originalName: "dugun.mp4" })]} />);
    const sources = screen.getByRole("radiogroup", { name: t.gallery.categoriesLabel });
    await user.click(within(sources).getByRole("radio", { name: new RegExp(t.gallery.tabs.writings) }));
    expect(screen.getAllByText("Anneme mektup").length).toBeGreaterThan(0);
    expect(screen.queryByText("Sahilde")).not.toBeInTheDocument();
    await user.click(within(sources).getByRole("radio", { name: new RegExp(t.gallery.tabs.all) }));
    await user.type(screen.getByRole("searchbox", { name: t.gallery.searchLabel }), "sahil");
    await waitFor(() => expect(screen.queryByText("Zarf")).not.toBeInTheDocument());
    expect(screen.getByText("Sahilde")).toBeInTheDocument();
    const mediaTabs = screen.getByRole("tablist", { name: t.gallery.mediaTabsLabel });
    await user.click(within(mediaTabs).getByRole("tab", { name: new RegExp(t.gallery.mediaTabs.videos) }));
    await user.clear(screen.getByRole("searchbox", { name: t.gallery.searchLabel }));
    expect(await screen.findByText(/dugun/)).toBeInTheDocument();
  });
});

describe("adding photo memories", () => {
  test("the page size control shows only when the photos fill more than the smallest page", async () => {
    const { unmount } = render(<Harness />);
    expect(screen.queryByRole("combobox", { name: t.gallery.perPage })).not.toBeInTheDocument();
    unmount();
    render(<Harness initialPhotos={Array.from({ length: 13 }, (_, i) => photo(`p${i}`, { ownerKind: "standalone", takenOn: "2010-08-01", caption: `Foto ${i}`, createdAt: NOW - i }))} />);
    expect(screen.getByRole("combobox", { name: t.gallery.perPage })).toBeInTheDocument();
  });

  test("chosen photos get previews, captions and are saved one by one", async () => {
    setDeviceLanguage("en");
    let n = 0;
    onCommands({ save_photo: () => photo(`new${++n}`, { ownerKind: "standalone", caption: "Kar", createdAt: NOW + n }) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.gallery.addMemory.photos) }));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText(t.photos.addDialog.choose);
    await user.upload(input, [new File(["a"], "kar.jpg", { type: "image/jpeg" }), new File(["b"], "tatil.png", { type: "image/png" })]);
    expect(await within(dialog).findByText(t.photos.addDialog.count(2))).toBeInTheDocument();
    await user.type(within(dialog).getAllByPlaceholderText(t.photos.addDialog.captionPlaceholder)[0], "Kar");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.photos.addDialog.addN(2)) }));
    await waitFor(() => expect(commandCalls("save_photo")).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("unsupported files are refused with a reason", async () => {
    setDeviceLanguage("en");
    const user = userEvent.setup({ applyAccept: false });
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.gallery.addMemory.photos) }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText(t.photos.addDialog.choose), new File(["x"], "notlar.pdf", { type: "application/pdf" }));
    expect(await within(dialog).findByText(t.photos.addDialog.unsupported("notlar.pdf"))).toBeInTheDocument();
    expect(within(dialog).getByText(t.photos.addDialog.noneSelected)).toBeInTheDocument();
  });

  test("a failed save keeps the photo for a retry", async () => {
    setDeviceLanguage("en");
    let fail = true;
    onCommands({ save_photo: () => (fail ? Promise.reject({ message: "disk full" }) : photo("ok", { ownerKind: "standalone" })) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.gallery.addMemory.photos) }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText(t.photos.addDialog.choose), new File(["a"], "kar.jpg", { type: "image/jpeg" }));
    await user.click(await within(dialog).findByRole("button", { name: new RegExp(t.photos.addDialog.addN(1)) }));
    expect(await within(dialog).findByText(/disk full/)).toBeInTheDocument();
    fail = false;
    await user.click(within(dialog).getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
