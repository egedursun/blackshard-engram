import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { formatBytes } from "@/lib/format";
import { inLanguages } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { FileExplorer } from "./file-explorer";

const ID = "f".repeat(32);
const ENTRIES = [
  { path: "src/", bytes: null },
  { path: "src/main.rs", bytes: 1200 },
  { path: "src/lib/util.rs", bytes: 300 },
  { path: "README.md", bytes: 500 },
  { path: "docs/kapak.png", bytes: 20_000 },
  { path: "docs/ses.m4a", bytes: 40_000 },
  { path: "file10.txt", bytes: 1 },
  { path: "file2.txt", bytes: 1 },
];

const user = userEvent.setup({ delay: null });
const D = () => t.archive.detail;

beforeEach(() => setDeviceLanguage("tr"));

describe("file explorer", () => {
  test(
    "lists folders first and files in natural order with counts and sizes",
    inLanguages(async () => {
      onCommand("archive_entries", ENTRIES);
      const view = render(<FileExplorer id={ID} root="/Users/elif/Proje" />);
      const tree = await screen.findByRole("tree", { name: D().contents });
      const top = within(tree).getAllByRole("treeitem").map((li) => li.querySelector("span[title]")?.textContent);
      expect(top).toEqual(["docs", "src", "file2.txt", "file10.txt", "README.md"]);
      expect(screen.getByText(new RegExp(D().folders(3)))).toBeInTheDocument();
      expect(within(tree).getAllByText(t.archive.card.files(2))).toHaveLength(2);
      expect(screen.getByText(D().pickFile)).toBeInTheDocument();
      view.unmount();
    }),
  );

  test("opening a folder shows its files and choosing a code file shows its text", async () => {
    onCommands({ archive_entries: ENTRIES, archive_entry_text: 'fn main() {\n    println!("merhaba");\n}' });
    render(<FileExplorer id={ID} root="/Users/elif/Proje" />);
    const tree = await screen.findByRole("tree");
    await user.click(within(tree).getByRole("button", { name: /src/ }));
    expect(within(tree).getByRole("treeitem", { name: /src/, expanded: true })).toBeInTheDocument();
    await user.click(within(tree).getByRole("button", { name: /main\.rs/ }));
    expect(await screen.findByText(/merhaba/)).toBeInTheDocument();
    expect(commandCalls("archive_entry_text")[0]?.args).toEqual({ id: ID, path: "src/main.rs" });
    expect(screen.getAllByText(formatBytes(1200)).length).toBeGreaterThanOrEqual(2);
    await user.click(within(tree).getByRole("button", { name: /src/ }));
    expect(within(tree).queryByRole("button", { name: /main\.rs/ })).not.toBeInTheDocument();
  });

  test("images and audio are previewed from the folder on disk", async () => {
    onCommand("archive_entries", ENTRIES);
    render(<FileExplorer id={ID} root="/Users/elif/Proje" />);
    const tree = await screen.findByRole("tree");
    await user.click(within(tree).getByRole("button", { name: /docs/ }));
    await user.click(within(tree).getByRole("button", { name: /kapak\.png/ }));
    const image = await screen.findByRole("img", { name: "kapak.png" });
    expect(image.getAttribute("src")).toContain(encodeURIComponent("/Users/elif/Proje/docs/kapak.png"));
    expect(commandCalls("archive_entry_text")).toHaveLength(0);
  });

  test("a Windows folder path is joined with backslashes", async () => {
    onCommand("archive_entries", ENTRIES);
    render(<FileExplorer id={ID} root={"C:\\Users\\elif\\Proje\\"} />);
    const tree = await screen.findByRole("tree");
    await user.click(within(tree).getByRole("button", { name: /docs/ }));
    await user.click(within(tree).getByRole("button", { name: /kapak\.png/ }));
    expect((await screen.findByRole("img", { name: "kapak.png" })).getAttribute("src")).toContain(encodeURIComponent("C:\\Users\\elif\\Proje\\docs\\kapak.png"));
  });

  test("a file that cannot be read says why, and showing it in the folder is offered", async () => {
    onCommands({
      archive_entries: ENTRIES,
      archive_entry_text: () => {
        throw { code: "io", message: "Dosya okunamadı." };
      },
      archive_entry_reveal: () => {
        throw { code: "io", message: "Klasör açılamadı." };
      },
    });
    render(<FileExplorer id={ID} root="/Users/elif/Proje" />);
    const tree = await screen.findByRole("tree");
    await user.click(within(tree).getByRole("button", { name: /README\.md/ }));
    expect(await screen.findByText("Dosya okunamadı.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(D().reveal) }));
    expect(await screen.findByText("Klasör açılamadı.")).toBeInTheDocument();
  });

  test("inside a package the files are listed but cannot be opened", async () => {
    onCommand("archive_entries", ENTRIES);
    render(<FileExplorer id={ID} root={null} />);
    const tree = await screen.findByRole("tree");
    expect(within(tree).getByRole("button", { name: /README\.md/ })).toBeDisabled();
    expect(screen.queryByText(D().pickFile)).not.toBeInTheDocument();
  });

  test("an empty folder, an unreadable package and a failed listing each say so", async () => {
    onCommand("archive_entries", [{ path: "bos/", bytes: null }]);
    const view = render(<FileExplorer id={ID} root="/x" />);
    expect(await screen.findByText(D().emptyFolder)).toBeInTheDocument();
    view.unmount();
    onCommand("archive_entries", []);
    const pkg = render(<FileExplorer id={ID} root={null} />);
    expect(await screen.findByText(D().cannotList)).toBeInTheDocument();
    pkg.unmount();
    onCommand("archive_entries", () => {
      throw { code: "io", message: "Liste alınamadı." };
    });
    render(<FileExplorer id={ID} root="/x" />);
    expect(await screen.findByText("Liste alınamadı.")).toBeInTheDocument();
  });

  test("a very large folder is shown in steps", async () => {
    onCommand("archive_entries", Array.from({ length: 450 }, (_, i) => ({ path: `f${i}.txt`, bytes: 1 })));
    render(<FileExplorer id={ID} root="/x" />);
    const tree = await screen.findByRole("tree");
    expect(within(tree).getAllByRole("treeitem")).toHaveLength(400);
    fireEvent.click(within(tree).getByRole("button", { name: D().showMore("50", "50") }));
    expect(within(tree).getAllByRole("treeitem")).toHaveLength(450);
  }, 30_000);
});
