use serde_json::{json, Value};

use crate::i18n::{t_in, Lang};

pub const SCHEMA_VERSION: u32 = 4;

pub const KESIT: &str = "kesit";
pub const BEFORE: &str = "önce";
pub const AFTER: &str = "sonra";

pub fn kesit_fields() -> serde_json::Map<String, Value> {
    json!({
        "kesit": { "type": "keyword" },
        "speaker": { "type": "keyword" },
        "speaker_name": { "type": "keyword", "index": false },
        "session_id": { "type": "keyword" },
        "source": { "type": "keyword" }
    })
    .as_object()
    .cloned()
    .unwrap_or_default()
}

pub fn text_extra_fields() -> Value {
    let mut fields = kesit_fields();
    fields.insert("summary".into(), language_text());
    Value::Object(fields)
}

pub fn after_snapshot() -> Value {
    json!({ "term": { KESIT: AFTER } })
}

pub fn before_only() -> Value {
    json!({ "bool": { "must_not": [after_snapshot()] } })
}

pub const TAGS_GUIDE: &str = "Ids of the life-story fields (from the person's interview schema) this chunk is about, chosen by a local model; empty when the content has none of the person's own words. Used to decide what each Specter may see.";

pub fn text_alias(profile_id: &str) -> String {
    format!("bs-text-{profile_id}")
}

pub fn text_index(profile_id: &str, lang: Lang) -> String {
    format!("bs-text-{profile_id}-v{SCHEMA_VERSION}-{}", lang.code())
}

pub fn text_index_prefix(profile_id: &str) -> String {
    format!("bs-text-{profile_id}-v")
}

pub fn profile_of_index(index: &str) -> Option<&str> {
    let rest = ["bs-text-", "bs-photos-", "bs-agentmem-", "bs-agentimg-", "bs-people-", "bs-drawings-", "bs-songs-", "bs-agentmedia-", "bs-media-"].iter().find_map(|p| index.strip_prefix(p))?;
    let (profile, version) = rest.split_once("-v")?;
    let number = version.split_once('-').map(|(n, _)| n).unwrap_or(version);
    number.parse::<u32>().ok().map(|_| profile)
}

pub fn analysis(lang: Lang) -> Value {
    let setting = |name: &str| t_in(lang, &format!("ai.search.analysis.{name}"));
    let lowercase = match setting("lowercase").as_str() {
        "" => json!({ "type": "lowercase" }),
        language => json!({ "type": "lowercase", "language": language }),
    };
    let elision = match setting("possessive").as_str() {
        "" => json!({ "type": "apostrophe" }),
        language => json!({ "type": "stemmer", "language": language }),
    };
    json!({
        "char_filter": {
            "bs_normalize": {
                "type": "mapping",
                "mappings": ["â=>a", "Â=>A", "î=>i", "Î=>I", "û=>u", "Û=>U", "’=>'", "‘=>'", "ʼ=>'"]
            }
        },
        "filter": {
            "bs_elision": elision,
            "bs_lowercase": lowercase,
            "bs_stop": { "type": "stop", "stopwords": setting("stopwords") },
            "bs_stemmer": { "type": "stemmer", "language": setting("stemmer") },
            "bs_fold": { "type": "asciifolding" },
            "bs_edge": { "type": "edge_ngram", "min_gram": 4, "max_gram": 20 }
        },
        "analyzer": {
            "bs_stem": {
                "char_filter": ["bs_normalize"],
                "tokenizer": "standard",
                "filter": ["bs_elision", "bs_lowercase", "bs_stop", "bs_stemmer", "bs_fold"]
            },
            "bs_plain": {
                "char_filter": ["bs_normalize"],
                "tokenizer": "standard",
                "filter": ["bs_elision", "bs_lowercase", "bs_fold"]
            },
            "bs_prefix": {
                "char_filter": ["bs_normalize"],
                "tokenizer": "standard",
                "filter": ["bs_elision", "bs_lowercase", "bs_fold", "bs_edge"]
            }
        }
    })
}

pub fn language_text() -> Value {
    json!({
        "type": "text",
        "analyzer": "bs_stem",
        "fields": {
            "exact": { "type": "text", "analyzer": "bs_plain" },
            "prefix": { "type": "text", "analyzer": "bs_prefix", "search_analyzer": "bs_plain" }
        }
    })
}

fn guide(lang: Lang) -> Value {
    let language = t_in(lang, "ai.search.language");
    json!({
        "purpose": format!("Every written record of one person: answers to a biographical interview, memories of a day or a period of their life, their own writings (letters, messages, posts, notes, essays) and experiences (transcripts of real conversations from their daily life). The text is {language}; answers, memories and writings are in the first person of the person you embody. One document is one chunk of about 500 tokens."),
        "fields": {
            "kind": "Record type. answer = answer to an interview question; memory = a memory written or spoken about a day or a period of their life; writing = something the person wrote (see writing_category); experience = transcript of a real conversation recorded in the person's daily life.",
            "record_id": "answer: question code such as C01-004; memory, writing and experience: 32-character id.",
            "record_key": "kind:record_id. Filter on it with a chunk_index range to read the chunks before or after a hit. A whole record is read in order 20 chunks at a time (read_whole_record): chunk_index 0 to 19, then 20 to 39 and so on, until chunk_count.",
            "chunk_index / chunk_count": "Position of this chunk inside its record (0-based) and how many chunks the record has.",
            "title": "answer: the interview question; writing: its title; memory: empty.",
            "content": format!("answer, memory, writing: the person's own words. experience: the conversation as lines '[HH:MM] Speaker: words'; lines spoken by '{}' are the person's own words, every other speaker is someone the person was talking with. Search it with content, content.exact and content.prefix together.", t_in(lang, "core.experience.self_label")),
            "section_code / section_title / question_group": "Only for answers: interview part (C01 to C11), its title and the question group.",
            "writing_category": "Only for writings. One of: eser (creative work), mesaj (message), mektup (letter or e-mail), sosyal (social media post), belge (document or report), gorus (opinion piece), not (note), diger (other).",
            "writing_platform / writing_source": "Where the writing was published or which file it came from, if known.",
            "event_date": "First day the content may belong to (YYYY-MM-DD): the memory's day or the start of its period, the writing date or the day of the experience. Empty for answers.",
            "event_end": "Last day the content may belong to. Equal to event_date when the exact day is known. To find records of a period, match the overlap: event_date <= period end and event_end >= period start.",
            "event_precision": "How exactly the person remembers when it happened: day, month, season, year, age (a span of their age, such as 7 to 8 years old) or range (a span of years). Anything but day means the person does not remember the exact date: speak of it as approximately then, never invent a day.",
            "event_time": "Only for experiences: the clock time the conversation started (HH:MM), if known.",
            "participants": "Only for experiences: names of the people the person talked with (keyword values in participants.keyword).",
            "event_year": "Every year from event_date to event_end, for quick year filters and aggregations.",
            "origin": "typed = typed by the person; transcript = transcribed from their voice recording; edited_transcript = transcript corrected by the person; written = imported or written text; recording = experience transcribed from an imported audio recording; imported_transcript = experience imported as text.",
            "updated_at": "Last time the person changed the record (epoch milliseconds).",
            "tags": TAGS_GUIDE,
            "kesit": format!("Which side of the identity snapshot the record is on. önce = the person's life before the snapshot (everything above describes it). sonra = what the clone lived after it: memories it kept (kind memory, in its own words), notes and pieces it wrote (kind writing; notes have writing_category not) and its conversations (kind experience; content is the conversation, '{self_label}' lines are the clone's own words, and summary holds what it was about). Both sides come back from the same search; filter on kesit to keep one.", self_label = t_in(lang, "core.experience.self_label")),
            "speaker / speaker_name": "Only for kesit sonra: who the record belongs to (the person the clone was talking with). Search results already contain only what belongs to the person you are talking with, or to nobody in particular.",
            "session_id / source": "Only for kesit sonra: the conversation the record came from and how it arrived (chat, api, mcp, collective, owner).",
            "summary": "Only for kind experience with kesit sonra: what the conversation was about, on its first chunk."
        },
        "language_search": t_in(lang, "ai.search.language_search"),
        "recipes": {
            "search": {
                "query": {
                    "bool": {
                        "must": [{ "multi_match": { "query": "<words>", "fields": ["title^2", "title.exact^1.5", "content^3", "content.exact^2", "content.prefix"], "type": "most_fields" } }],
                        "filter": [{ "terms": { "kind": ["answer", "memory", "writing", "experience"] } }]
                    }
                },
                "highlight": { "fields": { "content": {} }, "require_field_match": false, "fragment_size": 220, "number_of_fragments": 2 },
                "_source": { "excludes": ["content"] },
                "size": 10
            },
            "read_whole_record": { "query": { "bool": { "filter": [{ "term": { "record_key": "<kind:record_id>" } }, { "range": { "chunk_index": { "gte": 0, "lte": 19 } } }] } }, "sort": [{ "chunk_index": "asc" }], "size": 20 },
            "neighbor_chunks": { "query": { "bool": { "filter": [{ "term": { "record_key": "<kind:record_id>" } }, { "range": { "chunk_index": { "gte": "<i-1>", "lte": "<i+1>" } } }] } }, "sort": [{ "chunk_index": "asc" }] },
            "memories_of_a_period": { "query": { "bool": { "filter": [{ "term": { "kind": "memory" } }, { "range": { "event_date": { "lte": "2015-12-31" } } }, { "range": { "event_end": { "gte": "2015-01-01" } } }] } }, "sort": [{ "event_date": "asc" }] },
            "conversations_with": { "query": { "bool": { "filter": [{ "term": { "kind": "experience" } }, { "match": { "participants": "<name>" } }] } }, "_source": { "excludes": ["content"] }, "sort": [{ "event_date": "desc" }], "size": 20 },
            "experiences_of_a_period": { "query": { "bool": { "filter": [{ "term": { "kind": "experience" } }, { "range": { "event_date": { "gte": "2026-03-01", "lte": "2026-03-31" } } }] } }, "sort": [{ "event_date": "asc" }, { "event_time": "asc" }] },
            "phrase": { "query": { "match_phrase": { "content.exact": { "query": "<exact words>", "slop": 2 } } } },
            "after_snapshot_newest": { "query": { "bool": { "filter": [{ "term": { "kesit": "sonra" } }] } }, "_source": { "excludes": ["content"] }, "sort": [{ "updated_at": "desc" }], "size": 20 },
            "conversations_after_snapshot": { "query": { "bool": { "filter": [{ "term": { "kesit": "sonra" } }, { "term": { "kind": "experience" } }, { "range": { "chunk_index": { "lte": 0 } } }] } }, "_source": ["record_key", "title", "summary", "event_date", "participants"], "sort": [{ "event_date": "desc" }], "size": 20 },
            "what_exists": { "size": 0, "aggs": { "kesit": { "terms": { "field": "kesit" } }, "kinds": { "terms": { "field": "kind" } }, "years": { "terms": { "field": "event_year", "size": 100 } }, "categories": { "terms": { "field": "writing_category" } }, "people": { "terms": { "field": "participants.keyword", "size": 50 } } } }
        }
    })
}

pub fn text_meta(lang: Lang) -> Value {
    json!({ "schema_version": SCHEMA_VERSION, "language": lang.code(), "guide": guide(lang) })
}

pub fn text_index_body(lang: Lang) -> Value {
    let mut body = super::tags::with_mappings(json!({
        "settings": {
            "index": {
                "number_of_shards": 1,
                "number_of_replicas": 0,
                "refresh_interval": "1s",
                "max_ngram_diff": 16,
                "highlight": { "max_analyzed_offset": 2000000 }
            },
            "analysis": analysis(lang)
        },
        "mappings": {
            "dynamic": "strict",
            "_meta": text_meta(lang),
            "properties": {
                "kind": { "type": "keyword" },
                "record_id": { "type": "keyword" },
                "record_key": { "type": "keyword" },
                "chunk_index": { "type": "integer" },
                "chunk_count": { "type": "integer" },
                "token_count": { "type": "integer" },
                "title": language_text(),
                "content": language_text(),
                "section_code": { "type": "keyword" },
                "section_title": { "type": "text", "analyzer": "bs_stem", "fields": { "keyword": { "type": "keyword" } } },
                "question_group": { "type": "keyword" },
                "writing_category": { "type": "keyword" },
                "writing_platform": { "type": "keyword" },
                "writing_source": { "type": "keyword" },
                "event_date": { "type": "date", "format": "strict_date" },
                "event_end": { "type": "date", "format": "strict_date" },
                "event_precision": { "type": "keyword" },
                "event_year": { "type": "integer" },
                "event_time": { "type": "keyword" },
                "participants": { "type": "text", "analyzer": "bs_plain", "fields": { "keyword": { "type": "keyword" } } },
                "origin": { "type": "keyword" },
                "word_count": { "type": "integer" },
                "updated_at": { "type": "date", "format": "epoch_millis" }
            }
        },
        "aliases": {}
    }));
    if let (Some(props), Value::Object(extra)) = (body.pointer_mut("/mappings/properties").and_then(Value::as_object_mut), text_extra_fields()) {
        props.extend(extra);
    }
    body
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_indices_share_profile_identity() {
        let profile = "0123456789abcdef0123456789abcdef";
        assert_eq!(profile_of_index(&format!("bs-text-{profile}-v2")), Some(profile));
        for lang in Lang::ALL {
            let index = text_index(profile, lang);
            assert!(index.starts_with(&text_index_prefix(profile)));
            assert_eq!(profile_of_index(&index), Some(profile));
            assert_eq!(profile_of_index(&crate::search::photos::index(profile, lang)), Some(profile));
            assert_eq!(profile_of_index(&crate::agent::drawings::index(profile, lang)), Some(profile));
            assert_eq!(profile_of_index(&crate::agent::songs::index(profile, lang)), Some(profile));
            for scope in [crate::perception::store::Scope::Engram, crate::perception::store::Scope::Agent] {
                assert_eq!(profile_of_index(&crate::perception::index::index(scope, profile)), Some(profile));
            }
            assert!(!t_in(lang, "ai.search.analysis.stemmer").is_empty());
        }
        assert_ne!(text_index(profile, Lang::Tr), text_index(profile, Lang::En));
    }
}
