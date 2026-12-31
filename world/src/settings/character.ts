import { bodyFor, serveLooks, type BodyType, type Gender } from "../character/outfit";
import type { BodyLooks } from "../protocol";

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
  serve(looks: BodyLooks | null | undefined): void;
  subscribe(f: (body: BodyType) => void): () => void;
  redraw(): void;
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
    serve(looks) {
      if (!serveLooks(looks)) return;
      for (const f of subs) f(current);
    },
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
    // Draws every look again as it is (the chest's layering arrived after a look was dressed).
    redraw() {
      for (const f of subs) f(current);
    },
  };
}

export const character: CharacterStore = characterStore();

export function applyServer(store: CharacterStore, s: ServerCharacter): void {
  store.apply({ body: s.body ?? null }, { gender: s.gender ?? null });
}
