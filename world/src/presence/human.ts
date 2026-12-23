import { activityName, toolName } from "../names";
import type { Lang } from "./phrases";

const SOME_TOOL = { tr: "Bir araç", en: "A tool" };
const OUTSIDE = { tr: "Dış bir hizmet", en: "An outside service" };

export function humanTool(id: string, lang: Lang): string {
  const name = toolName(id) ?? activityName(id);
  if (name) return name[lang];
  return (id.includes("__") ? OUTSIDE : SOME_TOOL)[lang];
}
