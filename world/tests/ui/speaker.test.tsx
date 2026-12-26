import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";

import { COACH_KEY } from "../../src/panel/status";
import { seriousViolations } from "./axe";
import { C1, C2, msg, rig, settle, snapshot } from "./rig";

type Rigged = Awaited<ReturnType<typeof rig>>;
const read = (r: Rigged) => (r.api.settings as unknown as () => Promise<Record<string, unknown>>)();

beforeAll(async () => {
  await import("../../src/panel/activity");
  await import("../../src/panel/settings");
});

const menuFor = async (name: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: "Sohbet seçenekleri" }), { key: "ArrowDown" });
  return screen.findByRole("menuitem", { name });
};

describe("who is writing", () => {
  it("asks “Kimsin?” in an empty chat in BlackShard's words, saves the name on that new conversation only and starts the next one empty", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot());
    await settle();
    await act(() => r.c.select(null));
    await settle();
    const fresh = r.$("[data-fresh]")!;
    const field = within(fresh).getByRole("textbox", { name: "Yazanın adı soyadı" }) as HTMLInputElement;
    expect(fresh.querySelector("[data-speaker-field]")!.textContent).toContain("Kimsin?");
    expect(field.placeholder).toBe("Adın soyadın (boşsa anonim)");
    expect(fresh.querySelector("[data-speaker-hint]")!.textContent).toBe("Söylersen engramın bu konuşmayı seninle yaptığını hatırlar; sana özel anıları yalnızca sana açar.");
    fireEvent.change(field, { target: { value: "  Mert   Yılmaz " } });
    fireEvent.submit(fresh.querySelector("[data-speaker-field]")!);
    await settle();
    expect(r.api.createConversation).toHaveBeenCalledTimes(1);
    expect(r.api.setSpeaker).toHaveBeenLastCalledWith(50, "Mert Yılmaz");
    expect(r.api.changeSettings).not.toHaveBeenCalled();
    expect(r.c.state.selected).toBe(50);
    expect(r.c.speakerOf(50)).toEqual({ name: "Mert Yılmaz", source: "person" });
    expect(r.$("[data-fresh] [data-speaker-hint]")!.textContent).toBe("Mert Yılmaz olarak hatırlanacak");
    expect(await seriousViolations(r.$("[data-fresh]")!)).toEqual([]);
    await act(() => r.c.select(null));
    await settle();
    const next = within(r.$("[data-fresh]")!).getByRole("textbox", { name: "Yazanın adı soyadı" }) as HTMLInputElement;
    expect(next.value).toBe("");
    expect(r.$("[data-fresh] [data-speaker-hint]")!.textContent).toBe("Söylersen engramın bu konuşmayı seninle yaptığını hatırlar; sana özel anıları yalnızca sana açar.");
    expect(r.c.speakerOf(50)?.name).toBe("Mert Yılmaz");
  });

  it("shows each conversation's own name under its title and in the list, says who set it and edits it from the options menu", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({
      conversations: [
        { ...C1, speaker: "Deniz", speaker_source: "person" },
        { ...C2, speaker: "Valencio", speaker_source: "agent" },
      ],
      messages: [msg({ message_id: 1, text: "selam" })],
    });
    r.push(snapshot());
    await settle();
    await act(() => r.c.select(1));
    await settle();
    await waitFor(() => expect(r.$("[data-speaker]")).not.toBeNull());
    expect(r.$("[data-speaker]")!.textContent).toContain("Deniz");
    expect(r.$("[data-speaker]")!.getAttribute("title")).toBe("Deniz · sen belirledin");
    expect(r.$('[data-conversation="1"] [data-row-speaker]')!.textContent).toContain("Deniz");
    expect(r.$('[data-conversation="2"] [data-row-speaker]')!.getAttribute("title")).toBe("Valencio · engramın konuşmadan çıkardı");
    await act(() => r.c.select(2));
    await settle();
    expect(r.$("[data-speaker]")!.textContent).toContain("Valencio");
    expect(r.$("[data-speaker]")!.getAttribute("data-speaker-source")).toBe("agent");
    fireEvent.click(await menuFor("Valencio · engramın konuşmadan çıkardı"));
    await settle();
    const field = screen.getByRole("textbox", { name: "Yazanın adı soyadı" }) as HTMLInputElement;
    expect(field.value).toBe("Valencio");
    fireEvent.change(field, { target: { value: "Ece" } });
    fireEvent.keyDown(field, { key: "Escape" });
    await settle();
    expect(r.$("[data-speaker-field]")).toBeNull();
    expect(r.api.setSpeaker).not.toHaveBeenCalled();
    fireEvent.click(await menuFor("Valencio · engramın konuşmadan çıkardı"));
    await settle();
    fireEvent.change(screen.getByRole("textbox", { name: "Yazanın adı soyadı" }), { target: { value: "Kumsal" } });
    fireEvent.submit(r.$("[data-speaker-field]")!);
    await settle();
    expect(r.api.setSpeaker).toHaveBeenLastCalledWith(2, "Kumsal");
    expect(r.$("[data-speaker]")!.getAttribute("title")).toBe("Kumsal · sen belirledin");
    expect(r.c.speakerOf(1)).toEqual({ name: "Deniz", source: "person" });
    fireEvent.click(await menuFor("Kumsal · sen belirledin"));
    await settle();
    fireEvent.change(screen.getByRole("textbox", { name: "Yazanın adı soyadı" }), { target: { value: "" } });
    fireEvent.submit(r.$("[data-speaker-field]")!);
    await settle();
    expect(r.api.setSpeaker).toHaveBeenLastCalledWith(2, null);
    expect(r.$("[data-speaker]")).toBeNull();
    expect(await menuFor("Yazanın adı")).toBeTruthy();
    expect(r.api.changeSettings).not.toHaveBeenCalled();
  });

  it("shows the key's “Kime ait” in BlackShard's words instead of a name field when the key belongs to a person", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ conversations: [{ ...C1, speaker: "Deniz", speaker_source: "person" }, C2], messages: [msg({ message_id: 1, text: "selam" })] });
    r.api.settings.mockResolvedValue({ ...(await read(r)), key_person: true });
    r.c.retryNow();
    await settle();
    r.push(snapshot());
    await settle();
    await act(() => r.c.select(1));
    await settle();
    await waitFor(() => expect(r.c.ui.keyPerson).toBe(true));
    expect(r.$("[data-speaker]")).toBeNull();
    expect(r.$("[data-row-speaker]")).toBeNull();
    await menuFor("Adını değiştir");
    expect(screen.queryByRole("menuitem", { name: /Yazanın adı|Deniz/ })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await act(() => r.c.select(null));
    await settle();
    const fresh = r.$("[data-fresh]")!;
    expect(fresh.querySelector("[data-speaker-field]")).toBeNull();
    expect(fresh.querySelector("[data-key-person]")!.textContent).toBe("Kime aitBu anahtarın ait olduğu, Kişiler'deki kişi. Onu kullanan uygulama hangi adı verirse versin, engramın bu anahtarı kullananı bu kişi sayar.");
  });
});

describe("a key that belongs to someone", () => {
  it("never shows “Kimsin?” first: it waits for the world's settings and then says “Kime ait” at once", async () => {
    localStorage.setItem(COACH_KEY, "1");
    let answer!: (v: Record<string, unknown>) => void;
    const r = await rig({ conversations: [], signed: false });
    r.api.settings.mockImplementation(() => new Promise((ok) => (answer = ok)));
    await act(async () => r.c.login(7, "bsk_kisi"));
    await settle();
    r.push(snapshot());
    await settle();
    expect(r.c.ui.keyPerson).toBeNull();
    expect(r.$("[data-fresh] [data-speaker-pending]")).not.toBeNull();
    expect(r.$("[data-speaker-field]")).toBeNull();
    expect(r.$("[data-fresh]")!.textContent).not.toContain("Kimsin?");
    await act(async () => answer({ key_person: true, gender: "female", body: null, shown_body: "female" }));
    await settle();
    expect(r.$("[data-speaker-pending]")).toBeNull();
    expect(r.$("[data-key-person]")!.textContent).toContain("Kime ait");
    expect(r.$("[data-speaker-field]")).toBeNull();
  });

  it("knows from the world's first snapshot, before the settings, and switches the moment the world learns whose key it is", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ conversations: [], signed: false });
    r.api.settings.mockImplementation(() => new Promise(() => {}));
    await act(async () => r.c.login(7, "bsk_kisi"));
    await settle();
    r.push(snapshot({ world: { world_id: 1, name: "", open: true, reason: null, key_person: true } }));
    await settle();
    expect(r.$("[data-key-person]")!.textContent).toContain("Kime ait");
    expect(r.$("[data-speaker-pending]")).toBeNull();
  });

  it("asks who is writing for a world not yet tied to anyone and switches to “Kime ait” when the world learns the person", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ conversations: [] });
    r.push(snapshot({ world: { world_id: 1, name: "", open: true, reason: null, key_person: false } }));
    await settle();
    expect(r.$("[data-speaker-field]")).not.toBeNull();
    r.push({ type: "world_state", world_id: 1, name: "", open: true, reason: null, key_person: true });
    await settle();
    expect(r.$("[data-speaker-field]")).toBeNull();
    expect(r.$("[data-key-person]")!.textContent).toContain("Kime ait");
  });

  it("asks who is writing once the settings say the key is nobody's, and when they can't be read", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ conversations: [], signed: false });
    r.api.settings.mockRejectedValue(new Error("down"));
    await act(async () => r.c.login(7, "bsk_kisi"));
    await settle();
    r.push(snapshot());
    await settle();
    expect(r.c.ui.keyPerson).toBe(false);
    expect(r.$("[data-speaker-field]")).not.toBeNull();
  });
});
