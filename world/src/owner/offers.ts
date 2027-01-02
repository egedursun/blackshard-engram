import { animations } from "../anim/animations";
import { ACTIVITIES, ITEMS, type Name } from "../names";
import { CHANNELS } from "../tv/channels";
import books from "../../assets/books.json";
import cinema from "../../assets/cinema.json";

// What the person can do at an item with F in first person (DUNYAYA-GIRIS.md "Etkileşim", "Alan ve eşyalar"): the
// same moves the engram plays there, read from the moves' timing table (assets/animations.json: each move names the
// item kind it is played at). A kind's moves group by their family (the id up to the first dot): a family of several
// named variants (the coffee machine's drinks, the synthesizer's meals) is one option with a choice of them. The
// TV offers its channels, the cinema seats their genres, and reading the book shelves' genres.
//
// Left out: the engram's work (the tools' items, its chores), the games played with it from the panel, the moves
// that need a robot partner, the capsule, the wardrobe (the person's look is its own), the brief sit-downs, and what
// the venues' waiter robots serve (the café, the restaurant, the bar street, the beach's orders: a later step).

export type Pick = "tv" | "cinema" | "book" | null;

export type Choice = { id: string; move: string; name: Name; detail?: string };

export type Offer = { id: string; name: Name; move: string | null; pick: Pick; choices: Choice[] };

export type Offers = { kind: string; name: Name; work: boolean; offers: Offer[] };

const LIFE = new Set(["activity", "idle_time"]);
// The games played with the engram from the panel (their moves are the engram's side of the game): never a pastime
// of the person's own. The console's video game is a pastime (`video_game`), not one of them.
export const PANEL_GAMES = ["board_game", "go_game", "never_game", "darts_game", "pool_game", "bowling_game", "archery_game", "pong_game"];
export const LEFT_OUT = new RegExp(`(^cryo_|^wardrobe|^(${PANEL_GAMES.join("|")})$|\\.duel$|\\.robot$|^sit_brief|^tablet|^kafe_|^restoran_|^barsokak_|^plaj_(eat|drink|snack|ice_cream))`);
const WATCH = new Set(["film", "series", "documentary"]);

type Genre = { id: string; name: Name; books?: { title: Name }[] };
const BOOK_GENRES = (books as { genres: Genre[] }).genres;
const CINEMA_GENRES = new Map((cinema as { genres: Genre[] }).genres.map((g) => [g.id, g.name]));
const CINEMA_KINDS = new Map((cinema as { kinds: { id: string; genres: { id: string; titles: { title: Name }[] }[] }[] }).kinds.map((k) => [k.id, k.genres]));

function family(id: string): string {
  const dot = id.indexOf(".");
  return dot < 0 ? id : id.slice(0, dot);
}

function nameOf(id: string): Name {
  return ACTIVITIES[id] ?? { tr: id, en: id };
}

// A variant's own name: what its full name says after the family's (" · "), or all of it.
function tail(n: Name): Name {
  const cut = (s: string) => (s.includes(" · ") ? s.slice(s.indexOf(" · ") + 3) : s);
  return { tr: cut(n.tr), en: cut(n.en) };
}

function head(n: Name): Name {
  const cut = (s: string) => (s.includes(" · ") ? s.slice(0, s.indexOf(" · ")) : s);
  return { tr: cut(n.tr), en: cut(n.en) };
}

function pickOf(move: string): Pick {
  if (move === "tv") return "tv";
  if (WATCH.has(move)) return "cinema";
  if (family(move) === "read") return "book";
  return null;
}

/// The choices of a move that takes one (a TV channel, a cinema genre, a book genre).
export function choicesOf(move: string, pick: Pick): Choice[] {
  if (pick === "tv") return CHANNELS.map((c) => ({ id: c.id, move, name: c.name, detail: c.id }));
  if (pick === "cinema") return (CINEMA_KINDS.get(move) ?? []).map((g) => ({ id: g.id, move, name: CINEMA_GENRES.get(g.id) ?? { tr: g.id, en: g.id }, detail: g.id }));
  if (pick === "book") return BOOK_GENRES.map((g) => ({ id: g.id, move, name: g.name, detail: g.id }));
  return [];
}

/// A title of the genre for a book or a cinema show, the same each time for the same `seed`.
export function titleOf(pick: Pick, move: string, genre: string, seed: number): Name | null {
  const list = pick === "book" ? BOOK_GENRES.find((g) => g.id === genre)?.books?.map((b) => b.title) : CINEMA_KINDS.get(move)?.find((g) => g.id === genre)?.titles.map((t) => t.title);
  if (!list?.length) return null;
  return list[Math.abs(Math.floor(seed)) % list.length];
}

const cache = new Map<string, Offers>();

/// What the person may do at an item of `kind`.
export function offersFor(kind: string): Offers {
  const hit = cache.get(kind);
  if (hit) return hit;
  const at = animations.filter((a) => a.item === kind);
  const life = at.filter((a) => LIFE.has(a.group) && !LEFT_OUT.test(a.id));
  const work = at.some((a) => a.group === "tool" || a.group === "chore") && life.length === 0;
  const groups = new Map<string, string[]>();
  for (const a of life) {
    const f = family(a.id);
    const list = groups.get(f) ?? [];
    list.push(a.id);
    groups.set(f, list);
  }
  const offers: Offer[] = [];
  for (const [f, ids] of groups) {
    // A family of named variants (its moves' names are "Family · Variant"): one option, the variants its choices
    // (the bare family move, where there is one, is the same thing unnamed, so it is left out).
    const variants = ids.filter((id) => id !== f && nameOf(id).tr.includes(" · ") && id.startsWith(`${f}.`) && !/^(read|listen_music|nap|massage)\./.test(id));
    if (variants.length > 1) {
      const name = head(nameOf(variants[0]));
      offers.push({ id: f, name, move: null, pick: null, choices: variants.map((id) => ({ id, move: id, name: tail(nameOf(id)) })) });
      for (const id of ids) if (id !== f && !variants.includes(id)) offers.push(single(id));
      continue;
    }
    for (const id of ids) offers.push(single(id));
  }
  const out: Offers = { kind, name: ITEMS[kind] ?? { tr: kind, en: kind }, work, offers };
  cache.set(kind, out);
  return out;
}

function single(id: string): Offer {
  const pick = pickOf(id);
  return { id, name: nameOf(id), move: id, pick, choices: choicesOf(id, pick) };
}
