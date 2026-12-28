const WORK_PREFIXES = ["shell_", "file_", "task_", "trigger_", "agent_"];

const COLLECTIVE_TOOLS = ["engram_search", "engram_inspect", "engram_card", "engram_contact", "engram_save", "engram_list", "engram_delete", "engram_block", "engram_offer_make", "engram_offer_deliver", "engram_offer_accept", "engram_offer_decline"];

export function isAgentTool(name: string): boolean {
  return name.startsWith("memory_") || name.startsWith("received_") || name.startsWith("life_") || name === "person_update" || name === "speaker_set";
}

export function isCollectiveTool(name: string): boolean {
  return COLLECTIVE_TOOLS.includes(name);
}

export function isWorkTool(name: string): boolean {
  return name === "computer" || WORK_PREFIXES.some((p) => name.startsWith(p));
}

export function isArtifactTool(name: string): boolean {
  return name.startsWith("artifact_");
}

export function isDocumentTool(name: string): boolean {
  return name.startsWith("doc_") || name.startsWith("image_");
}
