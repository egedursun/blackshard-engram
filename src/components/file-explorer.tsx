import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  Loader2,
  type LucideIcon,
} from "lucide-react";

import { t } from "@/i18n";
import { api, fileUrl, toBackendError, type ArchiveEntry } from "@/lib/api";
import { formatBytes, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isRemote } from "@/lib/preview-flag";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/code";
import { AudioPlayer } from "@/components/media-player";
import { useAction } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";

const STEP = 400;
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

const IMAGE = [
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "svg",
  "avif",
  "ico",
];
const AUDIO = [
  "mp3",
  "m4a",
  "aac",
  "wav",
  "flac",
  "ogg",
  "oga",
  "opus",
  "weba",
];
const VIDEO = ["mp4", "mov", "m4v", "webm"];
const ARCHIVE = ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "zst"];
const CODE: Record<string, string> = {
  js: "javascript",
  mjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  tsx: "tsx",
  py: "python",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  rb: "ruby",
  php: "php",
  sh: "bash",
  zsh: "bash",
  sql: "sql",
  html: "html",
  htm: "html",
  css: "css",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  xml: "xml",
  md: "markdown",
  lua: "lua",
  dart: "dart",
  r: "r",
  scala: "scala",
};
const DOCUMENT = [
  "txt",
  "log",
  "csv",
  "tsv",
  "pdf",
  "docx",
  "doc",
  "xlsx",
  "xls",
  "pptx",
  "odt",
  "ods",
  "odp",
  "rtf",
  "epub",
];

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function fileIcon(name: string): LucideIcon {
  const ext = extension(name);
  if (IMAGE.includes(ext)) return FileImage;
  if (AUDIO.includes(ext)) return FileAudio;
  if (VIDEO.includes(ext)) return FileVideo;
  if (ARCHIVE.includes(ext)) return FileArchive;
  if (ext in CODE) return FileCode2;
  if (DOCUMENT.includes(ext)) return FileText;
  return File;
}

interface Node {
  name: string;
  path: string;
  dir: boolean;
  bytes: number | null;
  files: number;
  children: Node[];
}

function build(entries: ArchiveEntry[]): Node {
  const root: Node = {
    name: "",
    path: "",
    dir: true,
    bytes: 0,
    files: 0,
    children: [],
  };
  const dirs = new Map<string, Node>([["", root]]);
  for (const entry of entries) {
    const parts = entry.path.split("/").filter(Boolean);
    let parent = root;
    const chain: Node[] = [root];
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join("/");
      const last = i === parts.length - 1;
      if (last && !entry.path.endsWith("/")) {
        parent.children.push({
          name: parts[i],
          path,
          dir: false,
          bytes: entry.bytes,
          files: 1,
          children: [],
        });
        break;
      }
      let dir = dirs.get(path);
      if (!dir) {
        dir = {
          name: parts[i],
          path,
          dir: true,
          bytes: 0,
          files: 0,
          children: [],
        };
        dirs.set(path, dir);
        parent.children.push(dir);
      }
      parent = dir;
      chain.push(dir);
    }
    if (entry.path.endsWith("/")) continue;
    for (const dir of chain) {
      dir.files += 1;
      if (dir.bytes !== null)
        dir.bytes = entry.bytes === null ? null : dir.bytes + entry.bytes;
    }
  }
  const order = (node: Node) => {
    node.children.sort((a, b) =>
      a.dir === b.dir ? collator.compare(a.name, b.name) : a.dir ? -1 : 1,
    );
    node.children.forEach(order);
  };
  order(root);
  return root;
}

function joinPath(root: string, rel: string): string {
  const sep = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return `${root.replace(/[\\/]+$/, "")}${sep}${rel.split("/").join(sep)}`;
}

function Rows({
  node,
  depth,
  open,
  toggle,
  selected,
  onSelect,
}: {
  node: Node;
  depth: number;
  open: Set<string>;
  toggle: (path: string) => void;
  selected: string | null;
  onSelect: ((path: string) => void) | null;
}) {
  const D = t.archive.detail;
  const [shown, setShown] = useState(STEP);
  const left = node.children.length - shown;
  return (
    <>
      {node.children.slice(0, shown).map((child) => {
        const expanded = child.dir && open.has(child.path);
        const Icon = child.dir
          ? expanded
            ? FolderOpen
            : Folder
          : fileIcon(child.name);
        const active = selected === child.path;
        const clickable = child.dir || onSelect !== null;
        return (
          <li
            key={child.path}
            role="treeitem"
            aria-expanded={child.dir ? expanded : undefined}
            aria-selected={active}
          >
            <button
              type="button"
              disabled={!clickable}
              onClick={() =>
                child.dir ? toggle(child.path) : onSelect?.(child.path)
              }
              style={{ paddingLeft: 8 + depth * 16 }}
              className={cn(
                "flex w-full min-w-0 items-center gap-1.5 rounded-md py-1.5 pr-2.5 text-left text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                clickable && "cursor-pointer hover:bg-accent/50",
                active && "bg-accent text-foreground",
              )}
            >
              <ChevronRight
                className={cn(
                  "size-3.5 shrink-0 text-muted-foreground transition-transform",
                  expanded && "rotate-90",
                  !child.dir && "invisible",
                )}
              />
              <Icon
                className={cn(
                  "size-4 shrink-0",
                  child.dir ? "text-brand-lavender" : "text-muted-foreground",
                )}
              />
              <span
                className="min-w-0 flex-1 truncate text-foreground/90"
                title={child.path}
              >
                {child.name}
              </span>
              <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
                {child.dir
                  ? t.archive.card.files(child.files)
                  : child.bytes !== null
                    ? formatBytes(child.bytes)
                    : null}
              </span>
            </button>
            {expanded && (
              <ul role="group">
                <Rows
                  node={child}
                  depth={depth + 1}
                  open={open}
                  toggle={toggle}
                  selected={selected}
                  onSelect={onSelect}
                />
              </ul>
            )}
          </li>
        );
      })}
      {left > 0 && (
        <li>
          <Button
            variant="ghost"
            size="sm"
            className="my-1 w-full"
            style={{ paddingLeft: 8 + depth * 16 }}
            onClick={() => setShown((n) => n + STEP)}
          >
            {D.showMore(
              formatInteger(Math.min(left, STEP)),
              formatInteger(left),
            )}
          </Button>
        </li>
      )}
    </>
  );
}

function Preview({
  id,
  root,
  path,
  bytes,
}: {
  id: string;
  root: string;
  path: string;
  bytes: number | null;
}) {
  const D = t.archive.detail;
  const name = path.split("/").pop() ?? path;
  const ext = extension(name);
  const full = joinPath(root, path);
  const src = fileUrl(full);
  const media =
    IMAGE.includes(ext) || AUDIO.includes(ext) || VIDEO.includes(ext);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const reveal = useAction();

  useEffect(() => {
    if (media) return;
    let live = true;
    setText(null);
    setFailed(null);
    api.archiveEntryText(id, path).then(
      (value) => live && setText(value),
      (err) => live && setFailed(toBackendError(err).message),
    );
    return () => {
      live = false;
    };
  }, [id, path, media]);

  let body;
  if (IMAGE.includes(ext))
    body = src ? (
      <img
        src={src}
        alt={name}
        className="mx-auto max-h-[46vh] max-w-full rounded-lg object-contain"
      />
    ) : (
      <p className="text-[12.5px] text-muted-foreground">{D.cannotPreview}</p>
    );
  else if (AUDIO.includes(ext)) body = <AudioPlayer item={{ path: full }} />;
  else if (VIDEO.includes(ext))
    body = src ? (
      <video
        src={src}
        controls
        playsInline
        className="max-h-[46vh] w-full rounded-lg bg-black"
      />
    ) : null;
  else if (failed)
    body = <p className="text-[12.5px] text-muted-foreground">{failed}</p>;
  else if (text === null)
    body = (
      <div
        className="flex items-center gap-2 text-[12.5px] text-muted-foreground"
        role="status"
      >
        <Loader2 className="size-4 animate-spin" /> {D.loading}
      </div>
    );
  else
    body = (
      <CodeBlock
        code={text}
        lang={CODE[ext] ?? null}
        wrap={!(ext in CODE)}
        className="[&_pre]:max-h-[46vh]"
      />
    );

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <p
          className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground"
          title={path}
        >
          {name}
        </p>
        {bytes !== null && (
          <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
            {formatBytes(bytes)}
          </span>
        )}
        {!isRemote && (
          <Button size="sm" variant="ghost" onClick={() => void reveal.run(() => api.archiveEntryReveal(id, path))}>
            <FolderOpen /> {D.reveal}
          </Button>
        )}
      </div>
      <InlineError message={reveal.error} className="-mt-2" />
      {body}
    </div>
  );
}

function find(node: Node, path: string): Node | null {
  for (const child of node.children) {
    if (child.path === path) return child;
    if (child.dir && path.startsWith(`${child.path}/`))
      return find(child, path);
  }
  return null;
}

export function FileExplorer({
  id,
  root,
}: {
  id: string;
  root: string | null;
}) {
  const D = t.archive.detail;
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setEntries(null);
    setError(null);
    api.archiveEntries(id).then(
      (list) => live && setEntries(list),
      (err) => live && setError(toBackendError(err).message),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const tree = useMemo(() => (entries ? build(entries) : null), [entries]);
  const toggle = (path: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  if (error)
    return (
      <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/60">
        {error}
      </p>
    );
  if (!tree)
    return (
      <div
        className="flex items-center gap-2 rounded-xl bg-background/40 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/60"
        role="status"
      >
        <Loader2 className="size-4 animate-spin" /> {D.loading}
      </div>
    );
  if (tree.files === 0)
    return (
      <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/60">
        {root ? D.emptyFolder : D.cannotList}
      </p>
    );

  const folders = (function count(node: Node): number {
    return node.children.reduce((n, c) => n + (c.dir ? 1 + count(c) : 0), 0);
  })(tree);
  const chosen = selected ? find(tree, selected) : null;

  return (
    <section className="@container space-y-3">
      <h3 className="text-[13px] font-semibold text-foreground">
        {D.contents}{" "}
        <span className="font-normal text-muted-foreground tabular-nums">
          ·{" "}
          {[
            t.archive.card.files(tree.files),
            folders > 0 ? D.folders(folders) : null,
            tree.bytes ? formatBytes(tree.bytes) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </h3>
      <div
        className={cn(
          "grid gap-3",
          root && "@2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]",
        )}
      >
        <div className="max-h-[52vh] overflow-auto rounded-xl bg-background/50 p-1.5 ring-1 ring-inset ring-border/70 scrollbar-thin">
          <ul role="tree" aria-label={D.contents}>
            <Rows
              node={tree}
              depth={0}
              open={open}
              toggle={toggle}
              selected={selected}
              onSelect={root ? setSelected : null}
            />
          </ul>
        </div>
        {root && (
          <div className="min-w-0 rounded-xl bg-background/50 p-4 ring-1 ring-inset ring-border/70">
            {chosen && !chosen.dir ? (
              <Preview
                key={chosen.path}
                id={id}
                root={root}
                path={chosen.path}
                bytes={chosen.bytes}
              />
            ) : (
              <p className="grid h-full min-h-24 place-items-center text-center text-[12.5px] text-muted-foreground">
                {D.pickFile}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
