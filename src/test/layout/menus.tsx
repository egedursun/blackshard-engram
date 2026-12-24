import { createRoot } from "react-dom/client";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Plus, Star } from "lucide-react";

import "@/index.css";
import { setLanguage } from "@/i18n";
import type { InspectedSpecter } from "@/lib/api";
import { SpecterPicker } from "@/pages/chat/talk/talk-parts";
import { RowMenu } from "@/components/ui/row-menu";
import { MenuButton } from "@/components/ui/menu-button";
import { AddMenu } from "@/components/ui/add-menu";
import { MenuContent } from "@/components/ui/menu-content";

const query = new URLSearchParams(window.location.search);
setLanguage(query.get("lang"));
const count = Number(query.get("n")) || 12;
const many = Array.from({ length: count }, (_, i) => i);

const specters: InspectedSpecter[] = many.map((i) => ({
  id: `s${i}`,
  kind: "custom",
  name: `Specter ${i + 1}`,
  description: "Long description that wraps onto a second line so every row in the picker is as tall as it is in a real Collective chat.",
  card: "",
  price_micro: (i % 4) * 500_000,
  model: null,
  workspace: i % 3 === 0,
  prestige: i % 2 ? { score: 4.6, raters: 30 + i } : null,
  online: i % 2 === 0,
}));

function Harness() {
  if (query.get("case") === "wrappers") {
    return (
      <div className="flex flex-wrap items-start gap-6 p-6 pt-24">
        <div data-case="row-menu">
          <RowMenu label="row-menu" items={many.map((i) => ({ icon: Star, label: `Row ${i + 1}`, onSelect: () => undefined }))} />
        </div>
        <div data-case="menu-button">
          <MenuButton label="menu-button" items={many.map((i) => ({ key: `m${i}`, label: `Item ${i + 1}`, onSelect: () => undefined }))}>
            <Plus className="size-4" />
          </MenuButton>
        </div>
        <div data-case="add-menu">
          <AddMenu label="add-menu" items={many.map((i) => ({ key: `a${i}`, icon: <Plus />, label: `Add ${i + 1}`, note: "A second line under the label.", onSelect: () => undefined }))} />
        </div>
        <div data-case="menu-content">
          <Menu.Root modal={false}>
            <Menu.Trigger asChild>
              <button type="button" aria-label="menu-content" className="h-8 rounded-md px-2 ring-1 ring-border">
                <Plus className="size-4" />
              </button>
            </Menu.Trigger>
            <Menu.Portal>
              <MenuContent align="start" sideOffset={6} className="w-56 p-1">
                {many.map((i) => (
                  <Menu.Item key={i} className="rounded-lg px-2.5 py-2 text-[13px] outline-none data-[highlighted]:bg-accent">{`Entry ${i + 1}`}</Menu.Item>
                ))}
              </MenuContent>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-dvh bg-background">
      <div className="h-24 border-b border-border/60" />
      <div data-case="specter-picker" className="border-b border-border/60 px-5 py-2 max-md:px-4">
        <SpecterPicker specters={specters} chosen={[]} onChoose={() => undefined} />
      </div>
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Harness />);
