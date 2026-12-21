import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { Experience, ExperienceSpeaker, Profile } from "@/lib/api";
import { resetExperienceImport } from "@/lib/experience-import";
import { experienceShortDate } from "@/lib/experiences";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { prefs } from "@/lib/utils";
import { NOW, experience, idleTask, modelReady } from "@/test/engram-fixtures";

import { ExperiencesPage } from "./experiences-page";

const profile = { id: "prof1", displayName: "Ege", createdAt: 0, lastSignedInAt: null, birthDate: "1990-06-15", passwordChangeRequired: false, language: "tr", gender: "other" } as Profile;

const speaker = (over: Partial<ExperienceSpeaker>): ExperienceSpeaker => ({ key: "s1", name: "Konuşmacı 1", label: null, personId: null, isSelf: false, automatic: true, segments: 2, speakMs: 0, hasVoice: false, ...over });

const E1 = experience("e1", { source: "text", hasAudio: false, occurredOn: "2026-03-05", startTime: "10:30", preview: "Toplantıda bütçeyi konuştuk.", speakers: [speaker({ key: "me", name: "Ege", isSelf: true }), speaker({ key: "s1", name: "Ayşe", label: "Ayşe" })] });
const E2 = experience("e2", { source: "text", hasAudio: false, occurredOn: "2025-12-24", startTime: null, preview: "Yılbaşı hazırlığı", speakers: [] });

function detail(e: Experience) {
  return {
    experience: e,
    segments: [
      { seq: 1, startMs: null, endMs: null, speaker: "me", text: "Bütçeyi konuşalım." },
      { seq: 2, startMs: null, endMs: null, speaker: "s1", text: "Tamam, başlayalım." },
    ],
    people: [],
    audioPath: null,
  };
}

function backend(items: Experience[], over: Record<string, unknown> = {}) {
  onCommands({
    experiences_list: { items, progress: [], modelsReady: true, transcriberReady: true },
    experience_resume: null,
    experience_get: (args: unknown) => detail(items.find((e) => e.id === (args as { id: string }).id) ?? items[0]),
    experience_search: [],
    specters_hidden: [],
    ...over,
  });
}

function renderPage() {
  return render(<ExperiencesPage profile={profile} model={modelReady} modelDownload={idleTask()} photos={[]} onPhotoAdded={() => undefined} onPhotoUpdated={() => undefined} onPhotoRemoved={() => undefined} />);
}

const aside = () => within(document.querySelector("aside")!);

beforeEach(() => {
  window.localStorage.clear();
  resetExperienceImport();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe.each(["tr", "en"] as const)("experiences page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a list that fails to load names what failed, never keeps loading beside it, and retries", async () => {
    let fail = true;
    backend([E1], {
      experiences_list: () => {
        if (fail) throw { code: "io", message: "experiences_list" };
        return { items: [E1], progress: [], modelsReady: true, transcriberReady: true };
      },
      experience_resume: () => {
        if (fail) throw { code: "io", message: "experience_resume" };
        return null;
      },
    });
    renderPage();
    expect(await aside().findByText(t.experiences.page.loadFailed)).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: t.common.loading })).not.toBeInTheDocument();
    expect(aside().getAllByRole("alert")).toHaveLength(1);
    fail = false;
    await userEvent.click(aside().getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(aside().queryByText(t.experiences.page.loadFailed)).not.toBeInTheDocument());
  });

  test("unfinished transcripts that cannot resume say so above the list", async () => {
    backend([E1], {
      experience_resume: () => {
        throw { code: "io", message: "experience_resume" };
      },
    });
    renderPage();
    expect(await aside().findByText(t.experiences.page.resumeFailedTitle)).toBeInTheDocument();
  });

  test("lists experiences by month, opens the newest and shows its dialogue", async () => {
    backend([E2, E1]);
    const user = userEvent.setup();
    renderPage();
    expect(await aside().findByText(t.experiences.page.count(2))).toBeInTheDocument();
    expect(await screen.findByText("Bütçeyi konuşalım.")).toBeInTheDocument();
    expect(screen.getByText("Tamam, başlayalım.")).toBeInTheDocument();
    await user.click(aside().getByText("Yılbaşı hazırlığı"));
    await waitFor(() => expect(commandCalls("experience_get").at(-1)?.args).toEqual({ id: "e2" }));
    await user.type(aside().getByRole("searchbox"), "bütçe");
    await waitFor(() => expect(aside().getByText(t.experiences.page.countFiltered(1, 2))).toBeInTheDocument());
    await waitFor(() => expect(commandCalls("experience_search").at(-1)?.args).toEqual({ query: "bütçe" }));
  });
});

describe("experience editing", () => {
  test("a line can be edited and the date changed", async () => {
    setDeviceLanguage("en");
    backend([E1], {
      experience_update_segment: null,
      experience_update_when: (args: unknown) => detail({ ...E1, occurredOn: (args as { date: string }).date, startTime: (args as { time: string | null }).time }),
    });
    const user = userEvent.setup();
    renderPage();
    const line = await screen.findByText("Tamam, başlayalım.");
    const bubble = line.closest("[data-seq]") as HTMLElement;
    await user.click(within(bubble).getByRole("button", { name: t.common.edit }));
    const box = screen.getByLabelText(t.experiences.dialogue.editLine);
    await user.clear(box);
    await user.type(box, "Tamam, başlayalım hemen.{Control>}{Enter}{/Control}");
    await waitFor(() => expect(commandCalls("experience_update_segment")[0]?.args).toEqual({ id: "e1", seq: 2, text: "Tamam, başlayalım hemen.", speaker: null, clearSpeaker: false }));
    expect(await screen.findByText("Tamam, başlayalım hemen.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.experiences.view.dateAndTime) }));
    const time = screen.getByLabelText(t.experiences.when.startTime);
    await user.clear(time);
    await user.type(time, "09:15");
    await user.click(screen.getAllByRole("button", { name: t.common.save }).at(-1)!);
    await waitFor(() => expect(commandCalls("experience_update_when")[0]?.args).toEqual({ id: "e1", date: "2026-03-05", time: "09:15" }));
  });

  test("deleting asks first and moves to the next experience", async () => {
    setDeviceLanguage("en");
    const items = [E1, E2];
    backend(items, { experience_delete: null });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Bütçeyi konuşalım.");
    await user.click(screen.getByRole("button", { name: new RegExp(`^${t.common.delete}`) }));
    const dialog = await screen.findByRole("alertdialog");
    onCommand("experiences_list", { items: [E2], progress: [], modelsReady: true, transcriberReady: true });
    await user.click(within(dialog).getByRole("button", { name: t.experiences.view.deleteForever }));
    await waitFor(() => expect(commandCalls("experience_delete")[0]?.args).toEqual({ id: "e1" }));
    await waitFor(() => expect(aside().getByText(t.experiences.page.count(1))).toBeInTheDocument());
  });

  test("a failed experience can be retried and a processing one shows progress", async () => {
    setDeviceLanguage("en");
    const failed = experience("e3", { status: "failed", error: "decoder crashed", processedMs: 0, source: "audio" });
    const running = experience("e4", { status: "processing", stage: "transcribing", processedMs: 900_000, durationMs: 1_800_000, occurredOn: "2026-01-01" });
    backend([failed, running], { experience_retry: null, experience_get: (args: unknown) => ({ ...detail((args as { id: string }).id === "e3" ? failed : running), segments: [] }) });
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText(t.experiences.view.failedTitle)).toBeInTheDocument();
    expect(aside().getByText(t.experiences.list.failed)).toBeInTheDocument();
    await user.click(aside().getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(commandCalls("experience_retry")[0]?.args).toEqual({ id: "e3" }));
    const inDetail = screen.getAllByRole("button", { name: t.common.retry }).find((b) => !aside().queryAllByRole("button").includes(b));
    await user.click(inDetail as HTMLElement);
    await waitFor(() => expect(commandCalls("experience_retry")).toHaveLength(2));
    await user.click(aside().getByText(experienceShortDate("2026-01-01"), { exact: false }));
    expect(await screen.findByText(t.experiences.stage.transcribing)).toBeInTheDocument();
    expect(screen.getByText(t.experiences.percent(50))).toBeInTheDocument();
  });
});

describe("experience import", () => {
  test("pasting a transcript saves it and opens it", async () => {
    setDeviceLanguage("en");
    const pasted = experience("e9", { source: "text", hasAudio: false, preview: "Ben: Merhaba" });
    let items: Experience[] = [];
    backend([], { experience_import_text: () => { items = [pasted]; return "e9"; }, experience_get: () => detail(pasted) });
    onCommand("experiences_list", () => ({ items, progress: [], modelsReady: true, transcriberReady: true }));
    const user = userEvent.setup();
    renderPage();
    expect(await aside().findByText(t.experiences.page.empty)).toBeInTheDocument();
    await user.click(aside().getByRole("button", { name: t.common.add }));
    await user.click(aside().getByRole("menuitem", { name: new RegExp(t.experiences.page.pasteAria) }));
    expect(screen.getByText(t.experiences.importPanel.pasteNeedText)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: t.common.add }).find((b) => !document.querySelector("aside")?.contains(b))).toBeDisabled();
    await user.type(screen.getByLabelText(t.experiences.importPanel.pasteLabel), "Ben: Merhaba{Enter}Annem: Selam");
    expect(screen.getByText(t.experiences.importPanel.pasteReady)).toBeInTheDocument();
    expect(screen.getByText(t.experiences.importPanel.speakersFound)).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: t.common.add }).find((b) => !document.querySelector("aside")?.contains(b)) as HTMLElement);
    await waitFor(() => expect(commandCalls("experience_import_text")).toHaveLength(1));
    expect(commandCalls("experience_import_text")[0]?.args).toMatchObject({ text: "Ben: Merhaba\nAnnem: Selam", time: null });
  });

  test("picked files are listed, a duplicate is flagged and the import runs", async () => {
    setDeviceLanguage("en");
    backend([E1], {
      experience_pick_files: [
        { path: "/a/toplanti.m4a", name: "toplanti.m4a", bytes: 2_000_000, kind: "audio", date: "2026-03-05", time: "10:30", durationMs: 600_000, conversations: 1, error: null },
        { path: "/a/notlar.txt", name: "toplanti2.txt", bytes: 200, kind: "text", date: null, time: null, durationMs: null, conversations: 3, error: null },
        { path: "/a/bozuk.bin", name: "bozuk.bin", bytes: 10, kind: "text", date: null, time: null, durationMs: null, conversations: 0, error: "Unsupported file" },
      ],
      experience_import_file: (args: unknown) => [`id-${(args as { path: string }).path}`],
    });
    onCommand("experiences_list", { items: [{ ...E1, sourceName: "toplanti.m4a" }], progress: [], modelsReady: true, transcriberReady: true });
    const user = userEvent.setup();
    renderPage();
    await aside().findByText(t.experiences.page.count(1));
    await user.click(aside().getByRole("button", { name: t.common.add }));
    await user.click(aside().getByRole("menuitem", { name: new RegExp(t.experiences.page.addFiles) }));
    expect(await screen.findByText(t.experiences.importPanel.title)).toBeInTheDocument();
    expect(screen.getByText(t.experiences.importPanel.duplicate)).toBeInTheDocument();
    expect(screen.getByText("Unsupported file")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.experiences.importPanel.importN(2) }));
    await waitFor(() => expect(commandCalls("experience_import_file")).toHaveLength(2));
  });
});

describe("speakers and line speakers", () => {
  test("a speaker gets a known person, the self flag, or loses the name", async () => {
    setDeviceLanguage("en");
    const audioExp = { ...E1, source: "audio" as const, hasAudio: true };
    backend([audioExp], {
      people_search: { items: [{ id: "p9", name: "Zeynep", nickname: null, relation: null, title: null, organization: null, description: null, dates: [], contacts: [], source: "manual", hasVoice: false, experiences: 0, lastTalked: null, anecdotes: 0, createdAt: 0, updatedAt: 0 }], total: 1 },
      experience_set_speaker: () => detail(audioExp),
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Bütçeyi konuşalım.");
    const section = screen.getByText(t.experiences.speakers.title).closest("section, div")!.parentElement!;
    await user.click(within(section).getByText("Ayşe"));
    const search = await screen.findByRole("combobox", { name: t.people.picker.search });
    expect(screen.getByRole("switch", { name: new RegExp(t.experiences.speakerEditor.rememberVoice) })).toBeChecked();
    await user.type(search, "zey");
    await user.click(await screen.findByText("Zeynep"));
    await waitFor(() => expect(commandCalls("experience_set_speaker")[0]?.args).toEqual({ id: "e1", key: "s1", name: "Zeynep", personId: "p9", isSelf: false, remember: true }));
    await user.click(within(section).getByText("Ayşe"));
    await user.click(await screen.findByRole("button", { name: new RegExp(t.experiences.speakerEditor.clearName) }));
    await waitFor(() => expect(commandCalls("experience_set_speaker")[1]?.args).toMatchObject({ key: "s1", name: null, isSelf: false }));
    await user.click(within(section).getByText("Ayşe"));
    await user.click(await screen.findByRole("button", { name: new RegExp(t.experiences.speakerEditor.thisIsMe) }));
    await waitFor(() => expect(commandCalls("experience_set_speaker")[2]?.args).toMatchObject({ key: "s1", isSelf: true }));
  });

  test("a line can be moved to another or a new speaker", async () => {
    setDeviceLanguage("en");
    backend([E1], { experience_update_segment: null, experience_new_speaker: "s9" });
    const user = userEvent.setup();
    renderPage();
    const line = await screen.findByText("Tamam, başlayalım.");
    const bubble = line.closest("[data-seq]") as HTMLElement;
    await user.click(within(bubble).getByRole("button", { name: t.experiences.dialogue.changeLineSpeaker }));
    const menu = await screen.findByRole("menu", { name: t.experiences.dialogue.changeLineSpeaker });
    expect(within(menu).getByRole("menuitemradio", { checked: true })).toBeInTheDocument();
    await user.click(within(menu).getByRole("menuitemradio", { name: t.experiences.me }));
    await waitFor(() => expect(commandCalls("experience_update_segment")[0]?.args).toMatchObject({ seq: 2, speaker: "me" }));
    const again = (await screen.findByText("Tamam, başlayalım.")).closest("[data-seq]") as HTMLElement;
    await user.click(within(again).getByRole("button", { name: t.experiences.dialogue.changeLineSpeaker }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await user.click(within(again).getByRole("button", { name: t.experiences.dialogue.changeLineSpeaker }));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: t.experiences.dialogue.newSpeaker }));
    await waitFor(() => expect(commandCalls("experience_update_segment")[1]?.args).toMatchObject({ speaker: "s9" }));
    expect(commandCalls("experience_new_speaker")[0]?.args).toEqual({ id: "e1" });
  });
});

describe("experience list filters", () => {
  test("two filter changes in the same moment both stick", async () => {
    setDeviceLanguage("en");
    backend([E1, E2]);
    renderPage();
    await aside().findByText(t.experiences.page.count(2));
    fireEvent.click(aside().getByRole("button", { name: new RegExp(t.common.filters) }));
    fireEvent.click(aside().getByRole("button", { name: t.experiences.page.filterByPerson }));
    const person = await within(await screen.findByRole("listbox", { name: t.experiences.page.filterByPerson })).findByRole("option", { name: /^Ayşe\s*\d+$/ });
    const kind = aside().getByLabelText(t.experiences.page.filterByKind);
    const onChange = (el: HTMLElement) => {
      const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"))!;
      return (el as unknown as Record<string, { onChange: (e: { target: { value: string } }) => void }>)[key].onChange;
    };
    await act(async () => {
      await new Promise<void>((done) =>
        setTimeout(() => {
          fireEvent.click(person);
          onChange(kind)({ target: { value: "text" } });
          done();
        }, 0),
      );
    });
    const saved = JSON.parse(prefs.get("blackshard.experiences.view.prof1") ?? "{}");
    expect(saved).toMatchObject({ person: "Ayşe", kind: "text" });
    expect(aside().getByText(t.experiences.page.countFiltered(1, 2))).toBeInTheDocument();
  });
});
