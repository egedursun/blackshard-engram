import { AudioLines, Brush, Code2, File, FileText, Film, FolderClosed, ImageOff, LayoutTemplate, Music, Package, PenLine, Presentation, Shapes, Sheet, type LucideIcon } from "lucide-react";

import type { ArchiveItem } from "./api";
import { t } from "./i18n";

const SENT_ICONS: Record<string, LucideIcon> = { document: FileText, image: ImageOff, audio: AudioLines, video: Film, package: Package, file: File, folder: FolderClosed };
const MADE_ICONS: Record<string, LucideIcon> = { document: PenLine, code: Code2, html: LayoutTemplate, svg: Shapes, slides: Presentation, sheet: Sheet, drawing: Brush, song: Music };

export function itemIcon(item: ArchiveItem): LucideIcon {
  return (item.written ? SENT_ICONS[item.kind] : MADE_ICONS[item.kind]) ?? File;
}

export function kindName(item: ArchiveItem): string {
  return item.written ? (t.archive.kinds[item.kind] ?? item.kind) : (t.archive.made[item.kind] ?? item.kind);
}
