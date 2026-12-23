import { bodyFor, type BodyType, type Gender } from "../character/outfit";

export type BodySetting = BodyType | null;

export type CharacterSettings = { body: BodySetting };

export type CharacterPatch = { body?: BodySetting };

export type Profile = { gender?: Gender | null };

export type ServerCharacter = { body?: BodySetting; gender?: Gender | null };

export const CHARACTER_TEXT = {
  title: { tr: "Karakter", en: "Character" },
  male: { tr: "Erkek", en: "Male" },
  female: { tr: "Kadın", en: "Female" },
  hint: {
    tr: "Seçmezsen BlackShard profilindeki cinsiyet kullanılır.",
    en: "If you don't choose, the gender in your BlackShard profile is used.",
  },
  settings: { tr: "Ayarlar", en: "Settings" },
};

export const BODY_CHOICES: BodyType[] = ["male", "female"];

export function resolveBody(setting: BodySetting | undefined, profile: Profile | null | undefined, dev: BodyType | null = null): BodyType {
  if (dev) return dev;
  if (setting) return setting;
  return bodyFor(profile?.gender ?? null);
}

export type CharacterStore = {
  get(): BodyType;
  setting(): BodySetting;
  apply(s: Partial<CharacterSettings>, profile?: Profile | null): void;
  choose(body: BodyType): CharacterPatch;
  subscribe(f: (body: BodyType) => void): () => void;
};

export function characterStore(initial: CharacterSettings = { body: null }, profile: Profile | null = null, dev: BodyType | null = null): CharacterStore {
  let setting: BodySetting = initial.body;
  let prof: Profile | null = profile;
  const subs = new Set<(body: BodyType) => void>();
  let current = resolveBody(setting, prof, dev);
  const emit = () => {
    const next = resolveBody(setting, prof, dev);
    if (next === current) return;
    current = next;
    for (const f of subs) f(current);
  };
  return {
    get: () => current,
    setting: () => setting,
    apply(s, p) {
      if (s.body !== undefined) setting = s.body;
      if (p !== undefined) prof = p;
      emit();
    },
    choose(body) {
      setting = body;
      emit();
      return { body };
    },
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

export type FieldLang = "tr" | "en" | "both";

function word(t: { tr: string; en: string }, lang: FieldLang): string {
  return lang === "both" ? `${t.tr} / ${t.en}` : t[lang];
}

export function characterField(doc: Document, store: CharacterStore, onPatch: (p: CharacterPatch) => void, lang: FieldLang = "both"): HTMLFieldSetElement {
  const T = CHARACTER_TEXT;
  const box = doc.createElement("fieldset");
  box.className = "setting character";
  const legend = doc.createElement("legend");
  legend.textContent = word(T.title, lang);
  box.append(legend);
  const inputs: HTMLInputElement[] = [];
  for (const body of BODY_CHOICES) {
    const label = doc.createElement("label");
    const input = doc.createElement("input");
    input.type = "radio";
    input.name = "character-body";
    input.value = body;
    input.checked = store.get() === body;
    input.addEventListener("change", () => {
      if (input.checked) onPatch(store.choose(body));
    });
    inputs.push(input);
    label.append(input, ` ${word(T[body], lang)}`);
    box.append(label);
  }
  const hint = doc.createElement("p");
  hint.className = "hint";
  hint.textContent = lang === "both" ? `${T.hint.tr}\n${T.hint.en}` : T.hint[lang];
  box.append(hint);
  store.subscribe((b) => {
    for (const i of inputs) i.checked = i.value === b;
  });
  return box;
}

export const character: CharacterStore = characterStore();

export function applyServer(store: CharacterStore, s: ServerCharacter): void {
  store.apply({ body: s.body ?? null }, { gender: s.gender ?? null });
}
