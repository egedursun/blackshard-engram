import { describe, expect, it } from "vitest";

import { messagesFor } from "@/i18n";
import * as blackshard from "@/components/chat/trace/tool-describe";
import * as world from "../../src/ui/chat/trace-kinds";

describe("the light step kinds World's folded trace header counts with are BlackShard's", () => {
  it("sort every tool BlackShard names the same way", () => {
    const names = new Set([...Object.keys(messagesFor("en").chat.toolTitles), ...Object.keys(messagesFor("en").chat.trace.live), "engram_room_open", "engram_room_ask", "memory_search", "received_search", "life_save", "person_update", "speaker_set", "doc_search", "image_view", "artifact_create", "shell_run", "computer", "web_search", "notion__search", "stay_silent"]);
    for (const kind of ["isAgentTool", "isCollectiveTool", "isWorkTool", "isArtifactTool", "isDocumentTool"] as const) {
      const differ = [...names].filter((n) => blackshard[kind](n) !== world[kind](n));
      expect(differ, kind).toEqual([]);
    }
  });
});
