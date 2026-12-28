import { useContext } from "react";

import { fileOf } from "./files";
import { Files } from "./markdown-files";
import { DrawingCard, FileCard, SongCard } from "./media";

const BARE_TYPE = /^(mp3|wav|png|jpe?g|webp|gif)$/i;

export function FileLink({ href, label, image }: { href: string; label: string; image: boolean }) {
  const files = useContext(Files);
  const file = fileOf(href, files);
  if (!file) return <span>{label}</span>;
  const kind = image && file.kind === "document" ? "image" : file.kind;
  const name = kind === "document" ? file.name : label && !BARE_TYPE.test(label) ? label : file.name;
  if (kind === "image") return <DrawingCard id={file.file_id} url={file.url} name={name} size={file.size || undefined} />;
  if (kind === "audio") return <SongCard url={file.url} name={name} size={file.size || undefined} />;
  return <FileCard className="my-3" url={file.url} probe name={file.name} size={file.size || undefined} mime={file.mime} note={label && label !== file.name && label.toUpperCase() !== (file.name.split(".").pop() ?? "").toUpperCase() ? label : undefined} />;
}
