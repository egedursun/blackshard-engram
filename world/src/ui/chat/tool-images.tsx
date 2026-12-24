import { ImageIcon } from "lucide-react";

import { useLang, useUi } from "../i18n";
import { ChatImage } from "./media";
import { photoHits } from "./tool-results";
import { formatDay, TOOL_WORDS } from "./tool-words";

export type ToolImageRef = { mime: string; width: number | null; height: number | null };

export type PicturedStep = { id: number; name: string; title: string; status: string; input: string; result: string | null; images?: ToolImageRef[] };

export const PHOTO_TOOLS = ["search_photos", "list_photos", "view_photos"];

const bare = (name: string) => name.replace(/^.*__/, "");

export function hasPictures(step: { name: string; status: string; input: string; result: string | null; images?: ToolImageRef[] }): boolean {
  if (step.status === "running") return false;
  const name = bare(step.name);
  return (step.images?.length ?? 0) > 0 || (PHOTO_TOOLS.includes(name) && photoHits(name, step.input, step.result).length > 0);
}

export function toolImageUrl(record: number, n: number): string {
  return `/api/tool-images/${record}/${n}`;
}

function ratio(image: ToolImageRef | undefined): string | undefined {
  return image?.width && image.height ? `${image.width} / ${image.height}` : undefined;
}

export function ToolImages({ step }: { step: PicturedStep }) {
  const t = useUi();
  const lang = useLang();
  const L = TOOL_WORDS[lang].toolCard;
  const name = bare(step.name);
  const images = step.images ?? [];
  if (step.status === "running") return null;
  if (PHOTO_TOOLS.includes(name)) {
    const photos = photoHits(name, step.input, step.result);
    if (!photos.length) return null;
    return (
      <div data-photo-grid className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
        {photos.map((p, i) => {
          const image = images[i];
          const caption = p.caption ?? p.aiCaption ?? L.noCaption;
          return (
            <figure key={p.id} data-photo={image ? "shown" : "unseen"} className="overflow-hidden rounded-lg bg-background/40 ring-1 ring-inset ring-border/50">
              {image ? (
                <ChatImage id={`tool-${step.id}-${i}`} url={toolImageUrl(step.id, i)} name={caption} className="w-full rounded-none ring-0" imageClassName="aspect-square w-full max-h-none object-cover" />
              ) : (
                <div className="grid aspect-square w-full place-items-center text-muted-foreground">
                  <ImageIcon className="size-5" aria-hidden="true" />
                </div>
              )}
              <figcaption className="space-y-0.5 px-2 py-1.5">
                <p className="line-clamp-2 text-[11.5px] leading-4 [overflow-wrap:anywhere] text-foreground/85">{caption}</p>
                {(p.date || p.score !== null) && (
                  <p className="flex justify-between text-[10.5px] text-muted-foreground tabular-nums">
                    <span>{p.date ? formatDay(p.date, lang) : ""}</span>
                    {p.score !== null && <span>{Math.round(p.score * 100)}%</span>}
                  </p>
                )}
              </figcaption>
            </figure>
          );
        })}
      </div>
    );
  }
  if (!images.length) return null;
  const one = images.length === 1;
  return (
    <ul data-tool-images aria-label={t.toolImages.label} className={one ? "flex" : "grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2"}>
      {images.map((image, i) => (
        <li key={i} data-tool-image={i} className={one ? "max-w-[360px]" : "min-w-0"}>
          <span className="block" style={one ? undefined : { aspectRatio: ratio(image) ?? "4 / 3" }}>
            <ChatImage
              id={`tool-${step.id}-${i}`}
              url={toolImageUrl(step.id, i)}
              name={t.toolImages.numbered(step.title, i + 1, images.length)}
              className={one ? "" : "h-full w-full"}
              imageClassName={one ? "max-h-64" : "h-full w-full max-h-none object-cover"}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}
