import { describe, expect, it } from "vitest";

import { keyLabel, knownKey } from "../src/panel/words";
import { humanKey } from "../src/ui/chat/trace";

const BLACKSHARD_TOOLS = [
  "about", "actions", "activities", "activity_score", "actor", "added_lines", "added_on", "addresses", "affects", "after", "after_seq", "ai_caption", "also_dominant",
  "anecdote_id", "anecdotes", "anecdotes_after_snapshot", "anecdotes_told", "annotation", "answer", "answered", "answers", "around", "artifact", "artifacts",
  "assistant_message_id", "at", "attach", "attached", "audioFile", "available_views", "background", "band", "basis", "before", "before_seq", "begins", "birthDate",
  "blocked", "body", "body_clone_created_on", "bpm", "bytes", "caption", "card_quotes", "card_sections", "card_words", "carrier", "carrier_only", "carrier_states",
  "category", "changed_after_snapshot", "changed_lines", "changes", "chars", "checks", "chip_caution", "choices", "chrom", "classification", "clearest_signals",
  "clinvar", "clinvar_id", "command", "compared_with", "complete_list", "composes", "computed", "conditions", "confidence_interval", "content", "contents",
  "continental_ancestry", "continue", "conversation", "conversation_id", "conversations", "coordinate", "coordinates", "copies", "count", "created", "createdAt",
  "created_at", "criteria", "criteria_met", "cron", "cursor", "cwd", "data", "date", "day", "deadline", "deleted", "delivery_hours", "depicts", "depth",
  "description", "details", "diplotype", "dna", "document_id", "doing", "done", "drawing", "drawing_id", "drawing_ids", "drawings", "drawn_for", "drawn_on",
  "draws", "drug", "drug_response", "drugs", "due", "duration", "duration_ms", "earned_credits", "effect_allele", "emails", "enabled", "end", "end_ms",
  "engram_id", "entries", "entry", "error", "evaluated_in", "event", "event_date", "event_end", "event_precision", "event_time", "event_year", "events", "every",
  "evidence", "exercise", "exit_code", "experience_id", "file", "file_text", "files", "files_searched", "findings", "finished", "folder", "for", "format",
  "forgotten", "found", "from", "from_line", "gap", "gender", "gene", "genes", "genes_with_a_non_typical_result", "genotype", "genotypes", "grade_basis",
  "haplogroup", "has_polygenic_score", "header", "heard", "height", "height_cm", "held_credits", "helper", "helpers", "hint", "how_to_read", "id", "ids",
  "image_id", "image_ids", "images", "implications", "important_dates", "include_detail", "index", "inheritance", "input", "insert_line", "instrumental",
  "interpretation", "items", "job_id", "job_title", "kept", "kesit", "key", "kind", "kinds", "label", "language", "languages", "last_at", "last_conversation_on",
  "last_outcome", "last_run", "last_status", "latest_text", "length", "length_mb", "less_reliable", "level", "likely_chip_errors", "limit", "lineage", "lines",
  "links", "listened", "longer_than_5mb", "look_with", "lyrics", "made_for", "made_on", "markers", "matched_fields", "matches", "maternal_haplogroup", "max_chars",
  "max_results", "mediaIndex", "mentioned_in", "message", "message_id", "messages", "met_after_snapshot", "metric", "metric_value", "mime", "minutes",
  "missing_positions", "model", "more", "moved", "multi_select", "name", "neanderthal", "nearest", "new", "new_path", "new_str", "news", "next",
  "next_after_seq", "next_at", "next_before_seq", "next_cursor", "next_offset", "next_run", "nickname", "not_found", "notable_variants", "note", "notes",
  "odds_ratio", "of", "offer", "offer_id", "offers", "offset", "ok", "old_str", "online", "opened", "opening", "options", "organization", "orientation",
  "other", "output", "own_voice", "owner_kind", "owner_kinds", "p_value", "page", "pages", "parent_job_id", "part", "partial", "passages", "path",
  "paternal_haplogroup", "peopleIndex", "people", "people_in_your_life_with_this_name", "perceives", "percent", "person", "person_id", "pgs_id", "phenotype",
  "phenotypes", "phones", "photo", "photoIndex", "photo_id", "photo_ids", "photos", "polygenic_scores", "population", "pos", "positions_read", "prestige",
  "preview", "price", "price_credits", "price_per_reply_credits", "prompt", "pubmed", "quality", "query", "query_dsl", "question", "questions", "quiet_from",
  "quiet_hours", "quiet_to", "rank", "raters", "reachable", "reached", "read", "read_with", "reason", "recommendation", "record_key", "recorded_conversations",
  "records", "region", "regional_ancestry", "relation", "relationship_to_you", "relevance_score", "remembered", "removed", "report", "report_start", "reports",
  "restart", "restarted", "result", "results", "risk_allele", "rol", "rsid", "run_id", "running", "runs", "runs_of_homozygosity", "sandboxed", "saved", "saved_by",
  "score", "score_categories", "scores", "screenshot", "scroll_amount", "scroll_direction", "section", "sections", "seed", "seen_or_heard", "segment_duration_ms",
  "segments", "sent", "sent_by", "sent_on", "sessionId", "settings", "sex", "share_of_usable_variants_read", "shares", "shown", "shown_by", "shown_on",
  "significance", "silent", "similar", "since", "sites", "sites_read", "size", "snippet", "source", "sources", "spec", "specter", "specters", "standard_error",
  "stars", "start_coordinate", "start_ms", "started", "status", "steps", "stopped", "strength", "study", "style", "sung_by", "sung_with", "tab", "taken_from",
  "taken_on", "taken_to", "talking_with", "task", "tasks", "text", "textIndex", "time", "time_signature", "timelimit", "timeout", "title", "to", "tool", "tools",
  "total", "total_chars", "total_mb", "trait", "trigger", "triggers", "type", "unit", "updated", "updatedAt", "url", "use_with", "user_caption", "user_message",
  "valid_until", "value", "variant", "variants_in_score", "variants_read", "vendor", "version", "view", "view_range", "voice_known", "wait", "wakeups", "weight",
  "weight_kg", "when", "width", "window_end_ms", "window_start_ms", "with", "words", "workplace", "workspace", "x", "y", "yakinlik",
];

const MEMORY_RECORDS = [
  "_id", "_index", "_score", "_source", "record_id", "chunk_index", "chunk_count", "token_count", "section_code", "section_title", "question_group",
  "writing_category", "writing_platform", "writing_source", "participants", "word_count", "dates", "experience_count", "last_talked", "anecdote_count",
  "photo_captions", "teller_id", "teller_name", "person_ref", "summary", "session_id", "speaker", "speaker_name", "media_id", "modality", "model_revision",
  "segment_id", "embedding", "guide", "recipes", "search", "read_whole_record", "what_exists", "categories", "years", "conversations_with", "memories_of_a_period",
  "experiences_of_a_period", "neighbor_chunks", "language_search", "conversations_after_snapshot", "after_snapshot_newest", "photos_of_a_period",
  "photos_of_a_record", "how_to_search", "caption_search", "find_person", "search_anecdotes", "anecdotes_by", "person_now", "files_of_a_record", "one_file_in_order",
];

const WORLD_TOOLS = [
  "activities", "type", "minutes", "stop", "stopped", "started", "queued", "expected_end", "starts_after_this_job", "needs", "need", "affects", "id", "kind",
  "source", "actor", "names", "items", "forced", "status", "from", "to", "query", "sort", "limit", "offset", "total", "next_offset", "hidden_idle", "records",
  "started_at", "ended_at", "input", "result", "shortened", "summary", "view", "conversation_id", "role", "self_started", "around", "conversations", "messages",
  "summaries", "seq", "first_seq", "last_seq", "origin", "created_at", "updated_at", "files", "enabled", "every", "unit", "quiet_from", "quiet_to", "next_at",
  "event_id", "job", "owner", "key_id", "person_id", "metadata", "helper", "parent_job_id", "decision", "protocol", "state", "final_text", "tool", "call_id",
  "action", "move", "game", "played", "offer", "over", "aim", "target", "power", "spin", "x", "y", "shot",
];

const KNOWN = [...new Set([...BLACKSHARD_TOOLS, ...MEMORY_RECORDS, ...WORLD_TOOLS])];

describe("every field a tool can carry has a label in both languages", () => {
  for (const lang of ["tr", "en"] as const) {
    it(`labels all ${KNOWN.length} known fields in ${lang}`, () => {
      const known = knownKey(lang);
      const missing = KNOWN.filter((key) => !known(key));
      expect(missing).toEqual([]);
      for (const key of KNOWN) {
        const label = known(key)!;
        expect(label.trim().length, key).toBeGreaterThan(0);
        expect(label, key).not.toMatch(/_/);
      }
    });
  }

  it("says the fields the audit found in English in Turkish now", () => {
    const tr = keyLabel("tr");
    const fields = ["new_str", "old_str", "artifact", "lyrics", "seed", "bpm", "time_signature", "deleted", "saved", "reports", "sent"];
    expect(fields.map(tr)).toEqual(["Yeni metin", "Eski metin", "Yapıt", "Sözler", "Tohum", "Tempo", "Ölçü", "Silinen", "Kaydedildi", "Raporlar", "Gönderildi"]);
    expect(fields.filter((k) => tr(k) === humanKey(k))).toEqual([]);
  });

  it("keeps a readable fallback for a field nobody has seen yet", () => {
    expect(keyLabel("tr")("brand_new_field")).toBe(humanKey("brand_new_field"));
  });
});
