import { act, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { STRINGS, type Key, type Lang } from "../../src/panel/strings";
import { seriousViolations } from "./axe";
import { named, rig, snapshot } from "./rig";

const BLACKSHARD = import.meta.glob<string>(["../../../src/components/chat/approval-bar.tsx", "../../../src/i18n/locales/en/chat.ts", "../../../src/i18n/locales/tr/chat.ts"], { query: "?raw", import: "default", eager: true });
const WORLD = import.meta.glob<string>("../../src/panel/approvals.tsx", { query: "?raw", import: "default", eager: true });

const original = (name: string) => Object.entries(BLACKSHARD).find(([k]) => k.endsWith(name))![1];
const copy = Object.values(WORLD)[0];

type Words = Record<Lang, string>;

type Kind = {
  kind: string;
  tool: string;
  scope: string | null;
  input: string | null;
  said?: Lang;
  cwd?: string;
  suggestion: string | null;
  title: Words;
  grant: Words | null;
  session: boolean;
  note?: Words;
};

const WORDS = {
  deny: { tr: "Reddet", en: "Deny" },
  session: { tr: "Bu sohbette hep izin ver", en: "Always allow in this chat" },
  once: { tr: "İzin ver", en: "Allow" },
};

const CONTACT_TR = "Deniz Kaya adlı kişinin Specter'larına yazmak: cevap başına 3 kredi";

const KINDS: Kind[] = [
  { kind: "shell", tool: "shell_run", scope: "shell", input: JSON.stringify("git log --oneline"), cwd: "/Users/elif/Proje", suggestion: "git log *", title: { tr: "Deniz bir komut çalıştırmak istiyor", en: "Deniz wants to run a command" }, grant: { tr: "“git log” komutlarına her zaman izin ver", en: "Always allow “git log” commands" }, session: true },
  { kind: "shell with a raw rule", tool: "shell_run", scope: "shell", input: JSON.stringify("sleep"), suggestion: "3000000 *", title: { tr: "Deniz bir komut çalıştırmak istiyor", en: "Deniz wants to run a command" }, grant: null, session: true },
  { kind: "read", tool: "file_view", scope: "read", input: JSON.stringify("/Users/elif/Notes/plan.md"), suggestion: "/Users/elif/Notes/**", title: { tr: "Deniz çalışma klasörü dışındaki bir dosyayı okumak istiyor", en: "Deniz wants to read a file outside the workspace" }, grant: { tr: "“Notes” klasöründeki dosyaları okumaya her zaman izin ver", en: "Always allow reading files in “Notes”" }, session: true },
  { kind: "write", tool: "file_create", scope: "write", input: JSON.stringify("/Users/elif/Notes/plan.md"), suggestion: "/Users/elif/Notes/**", title: { tr: "Deniz bir dosyayı değiştirmek istiyor", en: "Deniz wants to change a file" }, grant: { tr: "“Notes” klasöründeki dosyaları değiştirmeye her zaman izin ver", en: "Always allow changing files in “Notes”" }, session: true },
  { kind: "shell redirect", tool: "shell_run", scope: "write", input: JSON.stringify("/Users/elif/Notes/log.txt"), suggestion: "/Users/elif/Notes/**", title: { tr: "Deniz bir dosyayı değiştirmek istiyor", en: "Deniz wants to change a file" }, grant: { tr: "“Notes” klasöründeki dosyaları değiştirmeye her zaman izin ver", en: "Always allow changing files in “Notes”" }, session: true },
  { kind: "write into an id folder", tool: "file_create", scope: "write", input: JSON.stringify("/tmp/9f86d081884c7d659a2feaa0c55ad015/a.md"), suggestion: "/tmp/9f86d081884c7d659a2feaa0c55ad015/**", title: { tr: "Deniz bir dosyayı değiştirmek istiyor", en: "Deniz wants to change a file" }, grant: null, session: true },
  { kind: "delete", tool: "file_delete", scope: "write", input: JSON.stringify("/Users/elif/Notes/old.md"), suggestion: "/Users/elif/Notes/**", title: { tr: "Deniz bunu silmek istiyor; sohbeti geri sarınca geri gelir", en: "Deniz wants to delete this; rewinding the chat brings it back" }, grant: { tr: "“Notes” klasöründeki dosyaları değiştirmeye her zaman izin ver", en: "Always allow changing files in “Notes”" }, session: true },
  { kind: "move", tool: "file_move", scope: "write", input: JSON.stringify("/Users/elif/Notes/old.md"), suggestion: "/Users/elif/Notes/**", title: { tr: "Deniz bunu taşımak istiyor", en: "Deniz wants to move this" }, grant: { tr: "“Notes” klasöründeki dosyaları değiştirmeye her zaman izin ver", en: "Always allow changing files in “Notes”" }, session: true },
  { kind: "screen", tool: "computer", scope: "screen", input: JSON.stringify("screenshot"), suggestion: null, title: { tr: "Deniz ekranını görmek istiyor", en: "Deniz wants to see your screen" }, grant: null, session: true },
  { kind: "app", tool: "computer", scope: "app", input: JSON.stringify("Notes"), suggestion: "Notes", title: { tr: "Deniz, Notes uygulamasını kullanmak istiyor", en: "Deniz wants to use Notes" }, grant: { tr: "“Notes” uygulamasını kullanmaya her zaman izin ver", en: "Always allow using “Notes”" }, session: true },
  { kind: "open", tool: "file_open", scope: "open", input: JSON.stringify("/Users/elif/report.pdf"), suggestion: null, title: { tr: "Deniz bunu varsayılan uygulamada açmak istiyor", en: "Deniz wants to open this in the default app" }, grant: null, session: true },
  {
    kind: "contact an engram",
    tool: "engram_contact",
    scope: "pay",
    input: JSON.stringify(CONTACT_TR),
    said: "tr",
    suggestion: "3000000",
    title: { tr: "Deniz ücretli bir Specter'a yazmak istiyor", en: "Deniz wants to write to a paid Specter" },
    grant: { tr: "Bundan sonra 3 krediye kadar sorma", en: "Don't ask again up to 3 credits" },
    session: false,
    note: { tr: `${CONTACT_TR}. Fiyat ve trafik bakiyenden ayrılır; cevap gelmezse geri döner.`, en: "The price and traffic are held from your balance and come back if no reply arrives." },
  },
  { kind: "contact from an older BlackShard", tool: "engram_contact", scope: null, input: JSON.stringify(CONTACT_TR), suggestion: "3000000", title: { tr: "Deniz ücretli bir Specter'a yazmak istiyor", en: "Deniz wants to write to a paid Specter" }, grant: { tr: "Bundan sonra 3 krediye kadar sorma", en: "Don't ask again up to 3 credits" }, session: false },
  { kind: "accept an offer", tool: "engram_offer_accept", scope: "pay", input: JSON.stringify("Accept Deniz Kaya's offer: 45 credits, delivery time 12 hours"), said: "en", suggestion: "45000000", title: { tr: "Deniz bir teklifi kabul etmek istiyor", en: "Deniz wants to accept an offer" }, grant: { tr: "Bundan sonra 45 krediye kadar sorma", en: "Don't ask again up to 45 credits" }, session: false },
  { kind: "write to a room", tool: "engram_room_ask", scope: "pay", input: JSON.stringify("Odaya gidecek mesajın ödemeleri sormadan ödeme sınırını aşıyor"), said: "tr", suggestion: "2500000", title: { tr: "Deniz ücretli bir Specter'a yazmak istiyor", en: "Deniz wants to write to a paid Specter" }, grant: { tr: "Bundan sonra 2,5 krediye kadar sorma", en: "Don't ask again up to 2.5 credits" }, session: false },
  { kind: "pay with no amount", tool: "engram_contact", scope: "pay", input: JSON.stringify(CONTACT_TR), said: "tr", suggestion: "paid", title: { tr: "Deniz ücretli bir Specter'a yazmak istiyor", en: "Deniz wants to write to a paid Specter" }, grant: null, session: false },
  { kind: "another tool with ids, limits and timeouts", tool: "notion__search", scope: null, input: JSON.stringify({ to: "9f86d081884c7d659a2feaa0c55ad015", limit: 3000000, timeout_ms: "600000", filter: { a: 1 } }), suggestion: "3000000", title: { tr: "Deniz şu aracı kullanmak istiyor: Dış bir hizmet", en: "Deniz wants to use An outside service" }, grant: null, session: true },
];

const RAW = /\d{4,}|[0-9a-f]{12,}|\*|[{}[\]]|_ms\b|undefined|null/i;

function card(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-approval]")!;
}

function shown(el: HTMLElement): string {
  return [el.textContent ?? "", ...[...el.querySelectorAll("[title]")].map((n) => n.getAttribute("title") ?? "")].join(" ");
}

function blackshardOrder(): string[] {
  const bar = original("approval-bar.tsx");
  return [...bar.matchAll(/onClick=\{\(\) => choose\("(\w+)"\)\}/g)].map((m) => m[1]);
}

describe("World's approval card is BlackShard's card, in plain words, in the panel's language", () => {
  for (const lang of ["tr", "en"] as const) {
    it(`renders every kind of approval in ${lang} with BlackShard's buttons in BlackShard's order and never a raw value`, async () => {
      const r = await rig();
      r.push(snapshot(named("Deniz")));
      await act(() => r.c.select(1));
      act(() => r.c.setLang(lang));
      const order = blackshardOrder();
      expect(order).toEqual(["always", "deny", "session", "once"]);
      for (const [i, k] of KINDS.entries()) {
        r.push({ type: "approval", actor: "agent", job_id: `j${i}`, call_id: "c", tool: k.tool, state: "waiting", item: null, input: k.input, conversation_id: 1, robot: null, approval_id: `ap${i}`, suggestion: k.suggestion, scope: k.scope, cwd: k.cwd ?? null, lang: k.said ?? "tr" });
        const box = card();
        expect(box.querySelector("[data-approval-title]")!.textContent, k.kind).toBe(k.title[lang]);
        const choices = [...box.querySelectorAll<HTMLElement>("[data-approval-choice]")];
        const ids = choices.map((b) => b.getAttribute("data-approval-choice")!);
        expect(ids, k.kind).toEqual(order.filter((c) => (c === "always" ? k.grant !== null : c === "session" ? k.session : true)));
        expect(
          choices.map((b) => b.textContent!.trim()),
          k.kind,
        ).toEqual(ids.map((c) => (c === "always" ? k.grant![lang] : WORDS[c as keyof typeof WORDS][lang])));
        const subject = k.input && typeof JSON.parse(k.input) === "string" ? (JSON.parse(k.input) as string) : "";
        expect(shown(box).replaceAll(subject, ""), k.kind).not.toMatch(RAW);
        if (k.note) expect(box.querySelector("[data-approval-note]")!.textContent, k.kind).toBe(k.note[lang]);
        if (k.said && k.said !== lang) expect(box.textContent, k.kind).not.toContain(JSON.parse(k.input!) as string);
        if (lang === "en") expect(box.textContent!.replace(CONTACT_TR, ""), k.kind).not.toMatch(/[ğışçöüİĞŞÇÖÜ]/);
        expect(screen.getByRole("alertdialog", { name: k.title[lang] }), k.kind).toBeTruthy();
        r.push({ type: "approval", actor: "agent", job_id: `j${i}`, call_id: "c", tool: k.tool, state: "allowed", item: null, input: k.input, conversation_id: 1, robot: null, approval_id: `ap${i}`, suggestion: k.suggestion, scope: k.scope, cwd: null, lang: "tr" });
        expect(card(), k.kind).toBeNull();
      }
      r.push({ type: "approval", actor: "agent", job_id: "last", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: JSON.stringify("ls"), conversation_id: 1, robot: null, approval_id: "apz", suggestion: "ls *", scope: "shell", cwd: "/Users/elif/Proje", lang: "tr" });
      expect(await seriousViolations()).toEqual([]);
    });
  }

  it("keeps BlackShard's card markup: the same classes on the card, the header, the body, the error and the buttons", () => {
    const literal = (source: string) => [...source.matchAll(/className=(?:\{cn\()?"([^"]+)"/g)].map((m) => m[1]);
    const missing = literal(original("approval-bar.tsx")).filter((c) => !copy.includes(`"${c}"`));
    expect(missing).toEqual([]);
  });

  it("says every word BlackShard's card says, with BlackShard's settings named where World points to them", () => {
    const keys: [Key, string][] = [
      ["approvalAllow", "allow"],
      ["approvalSession", "session"],
      ["approvalDeny", "deny"],
      ["approvalFolder", "folder"],
      ["approvalShell", "title.shell"],
      ["approvalRead", "title.read"],
      ["approvalWrite", "title.write"],
      ["approvalScreen", "title.screen"],
      ["approvalOpen", "title.open"],
      ["approvalApp", "title.app"],
      ["approvalPay", "title.pay"],
      ["approvalPayOffer", "payOfferTitle"],
      ["approvalDelete", "deleteTitle"],
      ["approvalMove", "moveTitle"],
      ["approvalScreenNote", "screenNote"],
      ["approvalAppNote", "appNote"],
      ["approvalPayNote", "payNote"],
      ["approvalPayOfferNote", "payOfferNote"],
      ["approvalPayAlways", "payAlways"],
      ["approvalPayAlwaysHint", "payAlwaysHint"],
      ["approvalAlwaysShell", "always.shell"],
      ["approvalAlwaysRead", "always.read"],
      ["approvalAlwaysWrite", "always.write"],
      ["approvalAlwaysApp", "always.app"],
      ["approvalAlwaysShellHint", "alwaysHint.shell"],
      ["approvalAlwaysReadHint", "alwaysHint.read"],
      ["approvalAlwaysWriteHint", "alwaysHint.write"],
      ["approvalAlwaysAppHint", "alwaysHint.app"],
    ];
    for (const lang of ["tr", "en"] as const) {
      const source = original(`${lang}/chat.ts`);
      const block = source.slice(source.indexOf("\n  approvals: {"), source.indexOf("\n  },", source.indexOf("\n  approvals: {")));
      const said = (path: string) => {
        const [group, key] = path.includes(".") ? path.split(".") : [null, path];
        const scope = group ? /\n {4}(\w+): \{([\s\S]*?)\n {4}\},/g : null;
        const inner = scope ? [...block.matchAll(scope)].find((m) => m[1] === group)![2] : block.replace(/\n {4}\w+: \{[\s\S]*?\n {4}\},/g, "");
        const m = new RegExp(`\\n +${key}: (?:\\([^)]*\\) => )?(["\`])([\\s\\S]*?)\\1,?\\n`).exec(`${inner}\n`)!;
        return m[2].replace(/\$\{detail\}\. /, "").replace(/\$\{(\w+)\}/g, "{$1}").replace(/\\"/g, '"');
      };
      const world = (key: Key) => STRINGS[key][lang].replace("BlackShard's Tools settings", "the Tools settings").replace("BlackShard'da Araçlar", "Araçlar");
      for (const [key, path] of keys) expect(world(key), `${lang} ${key}`).toBe(said(path));
    }
  });
});
