import type { AnecdoteDto, MemoryDto, PersonInput, PersonRecord, Photo, VcardCandidate } from "@/lib/api";

type Shell = (id: string, when: string, at: number) => Pick<MemoryDto, "id" | "when" | "precision" | "dateFrom" | "dateTo" | "createdAt">;

const DAY = 86_400_000;
const AVATARS = [new URL("./preview-assets/sunset.png", import.meta.url).pathname, new URL("./preview-assets/sea.png", import.meta.url).pathname, new URL("./preview-assets/city.png", import.meta.url).pathname];
const hasPhoto = (i: number) => i % 7 === 0;
const NOW = Date.now();
const hex = (n: number, salt: string) => `${Math.floor(n).toString(16).padStart(12, "0")}${Array.from(salt).map((c) => c.charCodeAt(0).toString(16)).join("").padEnd(20, "0")}`.slice(0, 32);

const FIRST = ["Ahmet", "Ayşe", "Mehmet", "Fatma", "Mustafa", "Zeynep", "Emre", "Elif", "Can", "Deniz", "Burak", "Selin", "Kerem", "Ece", "Murat", "Gizem", "Onur", "Derya", "Serkan", "Pınar"];
const LAST = ["Yılmaz", "Kaya", "Demir", "Şahin", "Çelik", "Yıldız", "Aydın", "Öztürk", "Arslan", "Doğan", "Kılıç", "Aslan"];
const RELATIONS = ["Liseden arkadaşım", "Üniversiteden arkadaşım", "İş arkadaşım", "Komşum", "Kuzenim", null, null, "Eski ev arkadaşım"];
const ORGS = ["Acme Yazılım", "Boğaziçi Üniversitesi", null, "Anadolu Hastanesi", null, "Kadıköy Belediyesi"];

function seedPeople(): PersonRecord[] {
  const family: PersonRecord[] = [
    person(0, "Nermin Aksoy", { nickname: "Tonton", relation: "Annem", description: "Emekli öğretmen. Her pazar telefonda bir saat konuşuruz.", dates: [{ label: "Doğum günü", year: 1961, month: 4, day: 22 }], experiences: 4, anecdotes: 3, hasVoice: true }),
    person(1, "Hasan Aksoy", { relation: "Babam", title: "Mimar", dates: [{ label: "Doğum günü", year: 1958, month: 12, day: 19 }, { label: "Evlilik yıl dönümü", year: 1986, month: 6, day: 14 }] }),
    person(2, "Ahmet Yılmaz", { nickname: "Ahmo", relation: "Liseden arkadaşım", organization: "Acme Yazılım", title: "Mühendis", experiences: 2, anecdotes: 1 }),
    person(4, "Şükriye Gülümser Karaosmanoğlu Büyükçekmeceli", { nickname: "Gülümser Teyze", relation: "Teyzem", organization: "Büyükçekmece Halk Eğitim Merkezi" }),
    person(3, "Ahmet Kaya", { relation: "Üniversiteden arkadaşım", organization: "Boğaziçi Üniversitesi", dates: [{ label: "Doğum günü", year: null, month: new Date().getMonth() + 1, day: Math.min(28, new Date().getDate() + 3) }] }),
  ];
  const rest = Array.from({ length: 58 }, (_, i) => {
    const name = `${FIRST[(i * 7) % FIRST.length]} ${LAST[(i * 5) % LAST.length]}`;
    return person(10 + i, name, {
      relation: RELATIONS[i % RELATIONS.length],
      organization: ORGS[i % ORGS.length],
      dates: i % 4 === 0 ? [{ label: "Doğum günü", year: i % 8 === 0 ? 1985 + (i % 10) : null, month: (i % 12) + 1, day: (i % 27) + 1 }] : [],
      experiences: i % 9 === 0 ? 1 : 0,
      source: "vcard",
    });
  });
  return [...family, ...rest];
}

function person(n: number, name: string, extra: Partial<PersonRecord>): PersonRecord {
  return {
    id: hex(n, "person"),
    name,
    nickname: null,
    relation: null,
    title: null,
    organization: null,
    description: null,
    dates: [],
    contacts: [{ kind: "phone", label: "Cep", value: `+90 5${30 + (n % 60)} ${100 + n} ${10 + (n % 90)} ${20 + (n % 70)}` }],
    source: "manual",
    hasVoice: false,
    experiences: 0,
    lastTalked: extra.experiences ? "2026-11-28" : null,
    anecdotes: 0,
    createdAt: NOW - n * DAY,
    updatedAt: NOW - n * DAY,
    ...extra,
  };
}

let people: PersonRecord[] = seedPeople();
const anecdotes: Record<string, AnecdoteDto> = {};
let vcardToken = "";

function anecdote(shell: Shell, id: string, when: string, tellerIndex: number, text: string, at: number): AnecdoteDto {
  const teller = people[tellerIndex];
  return { ...shell(id, when, at), hasAudio: false, status: "transcribed", durationMs: 0, rawText: text, editedText: null, transcribedAt: null, editedAt: null, transcriptionMs: null, wordCount: text.split(/\s+/).length, updatedAt: at, teller: { personId: teller.id, name: teller.name } };
}

function seedAnecdotes(shell: Shell) {
  if (Object.keys(anecdotes).length) return;
  const rows: [string, number, string][] = [
    ["age:3", 0, "Sen üç yaşındayken bir gün bütün tencereleri mutfağın ortasına dizip davul çalmaya başlamıştın. Komşular kapıya geldi, sen de onlara konser verdin."],
    ["1999-summer", 0, "O yaz Ayvalık'ta denize girmekten korkuyordun. Baban seni omzuna aldı, bir saat sonra sudan çıkarmak mümkün olmadı."],
    ["2003", 0, "Liseye başladığın ilk gün kapıdan dönüp bana el sallamıştın; o an büyüdüğünü anladım."],
    ["2006-04", 2, "Matematik sınavından önce bütün gece bizim evde ders çalıştık, sabah ikimiz de sınavda uyuyakaldık."],
  ];
  rows.forEach(([when, teller, text], i) => {
    const id = hex(900 + i, "anecdote");
    anecdotes[id] = anecdote(shell, id, when, teller, text, NOW - (i + 1) * 3 * DAY);
  });
}

function vcardCandidates(): VcardCandidate[] {
  return Array.from({ length: 214 }, (_, i) => {
    const name = `${FIRST[(i * 3) % FIRST.length]} ${LAST[(i * 11) % LAST.length]}`;
    const existing = i % 17 === 0 ? people[(i / 17) % people.length] : null;
    const input: PersonInput = {
      name: existing?.name ?? name,
      nickname: null,
      relation: null,
      title: i % 5 === 0 ? "Avukat" : null,
      organization: ORGS[i % ORGS.length],
      description: null,
      dates: i % 6 === 0 ? [{ label: "Doğum günü", year: null, month: (i % 12) + 1, day: (i % 28) + 1 }] : [],
      contacts: [{ kind: "phone", label: "Cep", value: `+90 5${40 + (i % 50)} ${200 + i} ${10 + (i % 80)} ${30 + (i % 60)}` }, ...(i % 3 === 0 ? [{ kind: "email" as const, label: "İş", value: `kisi${i}@ornek.com` }] : [])],
    };
    return { index: i, person: input, thumbnail: hasPhoto(i) ? AVATARS[i % AVATARS.length] : null, existing: existing ? { id: existing.id, name: existing.name } : null };
  });
}

function tally() {
  const counts = new Map<string, number>();
  for (const a of Object.values(anecdotes)) if (a.teller.personId) counts.set(a.teller.personId, (counts.get(a.teller.personId) ?? 0) + 1);
  people = people.map((p) => ({ ...p, anecdotes: counts.get(p.id) ?? 0 }));
}

const NOT_HANDLED = Symbol("not handled");

export const previewPersonId = (n: number): string => hex(n, "person");

export function previewPeopleByIds(ids: string[]): PersonRecord[] {
  return ids.map((id) => people.find((p) => p.id === id)).filter((p): p is PersonRecord => Boolean(p));
}

export function previewPeopleIds(): string[] {
  return people.map((p) => p.id);
}

export function peoplePreviewStats(): { people: number; anecdotes: number } {
  return { people: people.filter((p) => p.relation || p.description || p.anecdotes || p.experiences).length, anecdotes: Object.keys(anecdotes).length };
}

export function peoplePreview(cmd: string, args: Record<string, unknown> | undefined, shell: Shell, photos: { get: () => Photo[]; set: (next: Photo[]) => void }): unknown {
  seedAnecdotes(shell);
  const text = (key: string) => String(args?.[key] ?? "");
  switch (cmd) {
    case "people_all":
      tally();
      return people;
    case "people_search": {
      tally();
      const fold = (v: string) => v.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i");
      const words = fold(String(args?.query ?? "")).split(/\s+/).filter(Boolean);
      const found = people.filter((p) => words.every((w) => fold([p.name, p.nickname, p.relation, p.organization, p.title, ...p.contacts.flatMap((c) => [c.value, c.value.replace(/\D/g, "")])].filter(Boolean).join(" ")).includes(w))).sort((a, b) => fold(a.name).localeCompare(fold(b.name)));
      const offset = Number(args?.offset ?? 0);
      return { items: found.slice(offset, offset + Number(args?.limit ?? 50)), total: found.length };
    }
    case "person_get":
      tally();
      return people.find((p) => p.id === String(args?.id)) ?? null;
    case "person_create": {
      const input = args?.person as PersonInput;
      const created = person(5000 + people.length, input.name, { ...input, source: "manual", createdAt: Date.now(), updatedAt: Date.now() });
      people = [...people, created];
      return created;
    }
    case "person_update": {
      const input = args?.person as PersonInput;
      people = people.map((p) => (p.id === args?.id ? { ...p, ...input, updatedAt: Date.now() } : p));
      for (const a of Object.values(anecdotes)) if (a.teller.personId === args?.id) anecdotes[a.id] = { ...a, teller: { ...a.teller, name: input.name } };
      return people.find((p) => p.id === args?.id);
    }
    case "person_delete":
      people = people.filter((p) => p.id !== args?.id);
      for (const a of Object.values(anecdotes)) if (a.teller.personId === args?.id) anecdotes[a.id] = { ...a, teller: { ...a.teller, personId: null } };
      photos.set(photos.get().filter((p) => !(p.ownerKind === "person" && p.ownerKey === args?.id)));
      return null;
    case "person_set_photo": {
      const id = String((args as { id?: string })?.id ?? "");
      const photo: Photo = { id: hex(Date.now() % 9999, "photo"), ownerKind: "person", ownerKey: id, questionId: "", caption: null, path: "", mime: "image/jpeg", byteSize: 1000, position: 0, createdAt: Date.now(), updatedAt: Date.now(), takenOn: null };
      photos.set([photo, ...photos.get().filter((p) => !(p.ownerKind === "person" && p.ownerKey === id))]);
      return photo;
    }
    case "vcard_read":
      vcardToken = hex(Date.now() % 9999, "vcard");
      return { token: vcardToken, candidates: vcardCandidates() };
    case "vcard_import": {
      const picks = (args?.picks as { index: number; mergeInto: string | null }[]) ?? [];
      const all = vcardCandidates();
      let created = 0;
      let merged = 0;
      let added = 0;
      for (const pick of picks) {
        const c = all[pick.index];
        if (!c) continue;
        if (pick.mergeInto) {
          merged += 1;
          people = people.map((p) =>
            p.id !== pick.mergeInto
              ? p
              : {
                  ...p,
                  nickname: p.nickname ?? c.person.nickname,
                  title: p.title ?? c.person.title,
                  organization: p.organization ?? c.person.organization,
                  description: p.description ?? c.person.description,
                  contacts: [...p.contacts, ...c.person.contacts.filter((x) => !p.contacts.some((y) => y.kind === x.kind && y.value === x.value))],
                  dates: [...p.dates, ...c.person.dates.filter((x) => !p.dates.some((y) => y.label === x.label))],
                  updatedAt: Date.now(),
                },
          );
        } else {
          const made = person(7000 + pick.index, c.person.name, { ...c.person, source: "vcard" });
          people = [...people, made];
          created += 1;
          if (hasPhoto(pick.index)) {
            const at = Date.now();
            photos.set([{ id: hex(90000 + pick.index, "photo"), ownerKind: "person", ownerKey: made.id, questionId: "", caption: null, path: AVATARS[pick.index % AVATARS.length], mime: "image/png", byteSize: 1000, position: 0, createdAt: at, updatedAt: at, takenOn: null }, ...photos.get()]);
            added += 1;
          }
        }
      }
      return { created, merged, photos: added, failed: 0 };
    }
    case "vcard_discard":
      return null;
    case "list_anecdotes":
      return Object.values(anecdotes);
    case "anecdote_save_text":
    case "anecdote_save_recording":
    case "anecdote_import_audio": {
      const id = text("anecdoteId");
      const current = anecdotes[id];
      const tellerId = current?.teller.personId ?? text("teller");
      const teller = people.find((p) => p.id === tellerId);
      if (!current && !teller) throw { code: "validation", message: "Anekdotu kimin anlattığını seç." };
      const base = current ?? { ...shell(id, text("when"), Date.now()), hasAudio: false, status: "recorded" as const, durationMs: 0, rawText: null, editedText: null, transcribedAt: null, editedAt: null, transcriptionMs: null, wordCount: null, updatedAt: Date.now(), teller: { personId: teller!.id, name: teller!.name } };
      const body = text("text").trim();
      const next: AnecdoteDto =
        cmd === "anecdote_save_text"
          ? { ...base, status: "transcribed", rawText: body, editedText: null, wordCount: body.split(/\s+/).length, updatedAt: Date.now() }
          : { ...base, hasAudio: true, durationMs: 42_000, status: "recorded", rawText: null, editedText: null, updatedAt: Date.now() };
      anecdotes[id] = next;
      return next;
    }
    case "anecdote_set_when": {
      const id = text("anecdoteId");
      anecdotes[id] = { ...anecdotes[id], ...shell(id, text("when"), anecdotes[id].createdAt), updatedAt: Date.now() };
      return anecdotes[id];
    }
    case "anecdote_set_teller": {
      const id = text("anecdoteId");
      const teller = people.find((p) => p.id === args?.personId)!;
      anecdotes[id] = { ...anecdotes[id], teller: { personId: teller.id, name: teller.name } };
      return anecdotes[id];
    }
    case "anecdote_transcribe": {
      const id = text("anecdoteId");
      const body = "Sen küçükken bahçedeki erik ağacına tırmanıp inemeyince bütün mahalleyi ayağa kaldırmıştın.";
      anecdotes[id] = { ...anecdotes[id], status: "transcribed", rawText: body, transcribedAt: Date.now(), transcriptionMs: 6000, wordCount: body.split(/\s+/).length };
      return anecdotes[id];
    }
    case "anecdote_save_edit": {
      const id = text("anecdoteId");
      anecdotes[id] = { ...anecdotes[id], status: "edited", editedText: text("text"), editedAt: Date.now(), updatedAt: Date.now() };
      return anecdotes[id];
    }
    case "anecdote_remove_audio": {
      const id = text("anecdoteId");
      const current = anecdotes[id];
      if (current.rawText === null) {
        delete anecdotes[id];
        return null;
      }
      anecdotes[id] = { ...current, hasAudio: false, durationMs: 0 };
      return anecdotes[id];
    }
    case "anecdote_delete":
      delete anecdotes[text("anecdoteId")];
      return null;
    case "anecdote_recording_file":
      return null;
    case "anecdote_recording_peaks":
      return [];
    default:
      return NOT_HANDLED;
  }
}

export { NOT_HANDLED };
