import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import type { Language } from "@/i18n";
import type { ToolApproval } from "@/lib/api";
import { inLanguages } from "@/test/backend";
import { ApprovalBar } from "./approval-bar";

const user = userEvent.setup({ delay: null });

type Words = Record<Language, string>;

type Kind = { kind: string; approval: Partial<ToolApproval>; title: Words; grant: Words | null; session: boolean };

const BUTTONS = { deny: { tr: "Reddet", en: "Deny" }, session: { tr: "Bu sohbette hep izin ver", en: "Always allow in this chat" }, allow: { tr: "İzin ver", en: "Allow" } };

const KINDS: Kind[] = [
  { kind: "shell", approval: { scope: "shell", tool: "shell_run", detail: "git log --oneline", cwd: "/Users/elif/Proje", suggestion: "git log *" }, title: { tr: "Elif bir komut çalıştırmak istiyor", en: "Elif wants to run a command" }, grant: { tr: "“git log” komutlarına her zaman izin ver", en: "Always allow “git log” commands" }, session: true },
  { kind: "shell with a raw rule", approval: { scope: "shell", tool: "shell_run", detail: "sleep", suggestion: "3000000 *" }, title: { tr: "Elif bir komut çalıştırmak istiyor", en: "Elif wants to run a command" }, grant: null, session: true },
  { kind: "read", approval: { scope: "read", tool: "file_view", detail: "/Users/elif/Notes/plan.md", suggestion: "/Users/elif/Notes/**" }, title: { tr: "Elif çalışma klasörü dışındaki bir dosyayı okumak istiyor", en: "Elif wants to read a file outside the workspace" }, grant: { tr: "“Notes” klasöründeki dosyaları okumaya her zaman izin ver", en: "Always allow reading files in “Notes”" }, session: true },
  { kind: "write", approval: { scope: "write", tool: "file_create", detail: "/Users/elif/Notes/plan.md", suggestion: "/Users/elif/Notes/**" }, title: { tr: "Elif bir dosyayı değiştirmek istiyor", en: "Elif wants to change a file" }, grant: { tr: "“Notes” klasöründeki dosyaları değiştirmeye her zaman izin ver", en: "Always allow changing files in “Notes”" }, session: true },
  { kind: "write into an id folder", approval: { scope: "write", tool: "file_create", detail: "/tmp/9f86d081884c7d659a2feaa0c55ad015/a.md", suggestion: "/tmp/9f86d081884c7d659a2feaa0c55ad015/**" }, title: { tr: "Elif bir dosyayı değiştirmek istiyor", en: "Elif wants to change a file" }, grant: null, session: true },
  { kind: "delete", approval: { scope: "write", tool: "file_delete", detail: "/Users/elif/Notes/old.md", suggestion: "/Users/elif/Notes/**" }, title: { tr: "Elif bunu silmek istiyor; sohbeti geri sarınca geri gelir", en: "Elif wants to delete this; rewinding the chat brings it back" }, grant: { tr: "“Notes” klasöründeki dosyaları değiştirmeye her zaman izin ver", en: "Always allow changing files in “Notes”" }, session: true },
  { kind: "move", approval: { scope: "write", tool: "file_move", detail: "/Users/elif/Notes/old.md", suggestion: "/Users/elif/Notes/**" }, title: { tr: "Elif bunu taşımak istiyor", en: "Elif wants to move this" }, grant: { tr: "“Notes” klasöründeki dosyaları değiştirmeye her zaman izin ver", en: "Always allow changing files in “Notes”" }, session: true },
  { kind: "screen", approval: { scope: "screen", tool: "computer", detail: "screenshot", suggestion: null }, title: { tr: "Elif ekranını görmek istiyor", en: "Elif wants to see your screen" }, grant: null, session: true },
  { kind: "app", approval: { scope: "app", tool: "computer", detail: "Notes", suggestion: "Notes" }, title: { tr: "Elif, Notes uygulamasını kullanmak istiyor", en: "Elif wants to use Notes" }, grant: { tr: "“Notes” uygulamasını kullanmaya her zaman izin ver", en: "Always allow using “Notes”" }, session: true },
  { kind: "open", approval: { scope: "open", tool: "file_open", detail: "/Users/elif/report.pdf", suggestion: null }, title: { tr: "Elif bunu varsayılan uygulamada açmak istiyor", en: "Elif wants to open this in the default app" }, grant: null, session: true },
  { kind: "contact an engram", approval: { scope: "pay", tool: "engram_contact", detail: "Deniz Kaya", suggestion: "3000000" }, title: { tr: "Elif ücretli bir Specter'a yazmak istiyor", en: "Elif wants to write to a paid Specter" }, grant: { tr: "Bundan sonra 3 krediye kadar sorma", en: "Don't ask again up to 3 credits" }, session: false },
  { kind: "accept an offer", approval: { scope: "pay", tool: "engram_offer_accept", detail: "Deniz Kaya", suggestion: "45000000" }, title: { tr: "Elif bir teklifi kabul etmek istiyor", en: "Elif wants to accept an offer" }, grant: { tr: "Bundan sonra 45 krediye kadar sorma", en: "Don't ask again up to 45 credits" }, session: false },
  { kind: "write to a room", approval: { scope: "pay", tool: "engram_room_ask", detail: "Deniz Kaya", suggestion: "2500000" }, title: { tr: "Elif ücretli bir Specter'a yazmak istiyor", en: "Elif wants to write to a paid Specter" }, grant: { tr: "Bundan sonra 2,5 krediye kadar sorma", en: "Don't ask again up to 2.5 credits" }, session: false },
  { kind: "pay with no amount", approval: { scope: "pay", tool: "engram_contact", detail: "Deniz Kaya", suggestion: "paid" }, title: { tr: "Elif ücretli bir Specter'a yazmak istiyor", en: "Elif wants to write to a paid Specter" }, grant: null, session: false },
];

const RAW = /\d{4,}|[0-9a-f]{12,}|\*|[{}[\]]|undefined|null/i;

const base = (over: Partial<ToolApproval>): ToolApproval => ({ id: "ap".repeat(16), sessionId: "s".repeat(32), scope: "shell", tool: "shell_run", detail: "", cwd: null, agent: null, suggestion: null, createdAt: 1, status: "pending", ...over });

describe("the approval card says what Always allows in plain words, in the app's language", () => {
  test(
    "every kind of approval has the same button order and never shows a raw rule, id or number",
    inLanguages(async (lang) => {
      for (const k of KINDS) {
        const decide = vi.fn(async () => undefined);
        const view = render(<ApprovalBar approval={base(k.approval)} waiting={1} name="Elif" onDecide={decide} />);
        const bar = screen.getByRole("alertdialog", { name: k.title[lang] });
        const labels = within(bar)
          .getAllByRole("button")
          .map((b) => b.textContent!.trim());
        expect(labels, k.kind).toEqual([...(k.grant ? [k.grant[lang]] : []), BUTTONS.deny[lang], ...(k.session ? [BUTTONS.session[lang]] : []), BUTTONS.allow[lang]]);
        const shown = [bar.textContent ?? "", ...[...bar.querySelectorAll("[title]")].map((n) => n.getAttribute("title") ?? "")].join(" ");
        expect(shown.replaceAll(k.approval.detail ?? "", ""), k.kind).not.toMatch(RAW);
        if (lang === "en") expect(labels.join(" "), k.kind).not.toMatch(/[ğışçöüİĞŞÇÖÜ]/);
        if (k.grant) {
          await user.click(within(bar).getByRole("button", { name: k.grant[lang] }));
          expect(decide, k.kind).toHaveBeenCalledWith(base(k.approval).id, "always", k.approval.suggestion);
        }
        view.unmount();
      }
    }),
  );
});
