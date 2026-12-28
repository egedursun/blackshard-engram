
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{AppError, AppResult};

const MIGRATIONS: &[(i64, &str)] = &[
(
    1,
    "
    CREATE TABLE license (
        id            INTEGER PRIMARY KEY CHECK (id = 1),
        license_key   TEXT    NOT NULL,
        licensee_id   TEXT    NOT NULL,
        issued_at     INTEGER NOT NULL,
        activated_at  INTEGER NOT NULL
    );

    CREATE TABLE answers (
        question_id   TEXT    PRIMARY KEY NOT NULL
                              CHECK (length(question_id) BETWEEN 1 AND 32),
        audio_file    TEXT    NOT NULL,
        duration_ms   INTEGER NOT NULL CHECK (duration_ms >= 0),
        raw_text      TEXT,
        edited_text   TEXT,
        transcribed_at INTEGER,
        edited_at     INTEGER,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL,
        CHECK (edited_text IS NULL OR raw_text IS NOT NULL),
        CHECK (transcribed_at IS NULL OR raw_text IS NOT NULL)
    );

    CREATE INDEX idx_answers_updated ON answers(updated_at);
    ",
),
(
    2,
    "
    ALTER TABLE answers ADD COLUMN transcription_ms INTEGER
        CHECK (transcription_ms IS NULL OR transcription_ms >= 0);
    ALTER TABLE answers ADD COLUMN word_count INTEGER
        CHECK (word_count IS NULL OR word_count >= 0);
    ",
),
(
    3,
    "
    DROP TABLE IF EXISTS license;
    ",
),
(
    4,
    "
    CREATE TABLE photos (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        question_id TEXT    NOT NULL REFERENCES answers(question_id) ON DELETE CASCADE,
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 500),
        position    INTEGER NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_photos_question ON photos(question_id, position);
    CREATE INDEX idx_photos_created ON photos(created_at);
    ",
),
(
    5,
    "
    CREATE TABLE photos_v2 (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        question_id TEXT    NOT NULL REFERENCES answers(question_id) ON DELETE CASCADE,
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 500),
        position    INTEGER NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    INSERT INTO photos_v2 SELECT id, question_id, file_name, mime, byte_size, caption, position, created_at, updated_at FROM photos WHERE question_id IS NOT NULL;
    DROP TABLE photos;
    ALTER TABLE photos_v2 RENAME TO photos;
    CREATE INDEX idx_photos_question ON photos(question_id, position);
    CREATE INDEX idx_photos_created ON photos(created_at);
    ",
),
(
    6,
    "
    CREATE TABLE photos_v3 (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        question_id TEXT    NOT NULL REFERENCES answers(question_id) ON DELETE CASCADE,
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 32000),
        position    INTEGER NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    INSERT INTO photos_v3 SELECT id, question_id, file_name, mime, byte_size, caption, position, created_at, updated_at FROM photos;
    DROP TABLE photos;
    ALTER TABLE photos_v3 RENAME TO photos;
    CREATE INDEX idx_photos_question ON photos(question_id, position);
    CREATE INDEX idx_photos_created ON photos(created_at);
    ",
),
(
    7,
    "
    CREATE TABLE photos_v4 (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        owner_kind  TEXT    NOT NULL CHECK (owner_kind IN ('answer', 'memory')),
        owner_key   TEXT    NOT NULL CHECK (length(owner_key) BETWEEN 1 AND 32),
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 32000),
        position    INTEGER NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    INSERT INTO photos_v4 SELECT id, 'answer', question_id, file_name, mime, byte_size, caption, position, created_at, updated_at FROM photos;
    DROP TABLE photos;
    ALTER TABLE photos_v4 RENAME TO photos;
    CREATE INDEX idx_photos_owner ON photos(owner_kind, owner_key, position);
    CREATE INDEX idx_photos_created ON photos(created_at);

    CREATE TABLE memories (
        memory_date     TEXT    PRIMARY KEY NOT NULL
                                CHECK (length(memory_date) = 10),
        audio_file      TEXT    NOT NULL,
        duration_ms     INTEGER NOT NULL CHECK (duration_ms >= 0),
        raw_text        TEXT,
        edited_text     TEXT,
        transcribed_at  INTEGER,
        edited_at       INTEGER,
        transcription_ms INTEGER,
        word_count      INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK (edited_text IS NULL OR raw_text IS NOT NULL),
        CHECK (transcribed_at IS NULL OR raw_text IS NOT NULL)
    );

    CREATE TABLE settings (
        key   TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
    );
    ",
),
(
    8,
    "
    CREATE TABLE answers_v2 (
        question_id     TEXT    PRIMARY KEY NOT NULL
                                CHECK (length(question_id) BETWEEN 1 AND 32),
        audio_file      TEXT,
        duration_ms     INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
        raw_text        TEXT,
        edited_text     TEXT,
        transcribed_at  INTEGER,
        edited_at       INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        transcription_ms INTEGER CHECK (transcription_ms IS NULL OR transcription_ms >= 0),
        word_count      INTEGER CHECK (word_count IS NULL OR word_count >= 0),
        CHECK (edited_text IS NULL OR raw_text IS NOT NULL),
        CHECK (transcribed_at IS NULL OR raw_text IS NOT NULL),
        CHECK (audio_file IS NOT NULL OR raw_text IS NOT NULL)
    );
    INSERT INTO answers_v2 SELECT question_id, audio_file, duration_ms, raw_text, edited_text,
        transcribed_at, edited_at, created_at, updated_at, transcription_ms, word_count FROM answers;
    DROP TABLE answers;
    ALTER TABLE answers_v2 RENAME TO answers;
    CREATE INDEX idx_answers_updated ON answers(updated_at);

    CREATE TABLE memories_v2 (
        memory_date     TEXT    PRIMARY KEY NOT NULL CHECK (length(memory_date) = 10),
        audio_file      TEXT,
        duration_ms     INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
        raw_text        TEXT,
        edited_text     TEXT,
        transcribed_at  INTEGER,
        edited_at       INTEGER,
        transcription_ms INTEGER,
        word_count      INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK (edited_text IS NULL OR raw_text IS NOT NULL),
        CHECK (transcribed_at IS NULL OR raw_text IS NOT NULL),
        CHECK (audio_file IS NOT NULL OR raw_text IS NOT NULL)
    );
    INSERT INTO memories_v2 SELECT memory_date, audio_file, duration_ms, raw_text, edited_text,
        transcribed_at, edited_at, transcription_ms, word_count, created_at, updated_at FROM memories;
    DROP TABLE memories;
    ALTER TABLE memories_v2 RENAME TO memories;
    ",
),
(
    9,
    "
    CREATE TABLE writings (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        category    TEXT    NOT NULL
                            CHECK (category IN ('eser', 'mesaj', 'mektup', 'sosyal', 'belge', 'gorus', 'not', 'diger')),
        title       TEXT    CHECK (title IS NULL OR length(title) BETWEEN 1 AND 300),
        platform    TEXT    CHECK (platform IS NULL OR length(platform) BETWEEN 1 AND 100),
        written_on  TEXT    CHECK (written_on IS NULL OR length(written_on) IN (4, 10)),
        body        TEXT    NOT NULL CHECK (length(body) BETWEEN 1 AND 1000000),
        word_count  INTEGER NOT NULL CHECK (word_count >= 0),
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_writings_category ON writings(category, created_at);
    ",
),
(
    10,
    "
    ALTER TABLE writings ADD COLUMN source_name TEXT
        CHECK (source_name IS NULL OR length(source_name) BETWEEN 1 AND 255);
    ALTER TABLE writings ADD COLUMN source_kind TEXT
        CHECK (source_kind IS NULL OR source_kind IN ('text', 'code', 'document'));
    ALTER TABLE writings ADD COLUMN source_format TEXT
        CHECK (source_format IS NULL OR length(source_format) BETWEEN 1 AND 60);

    CREATE TABLE writing_links (
        writing_id  TEXT    NOT NULL REFERENCES writings(id) ON DELETE CASCADE,
        position    INTEGER NOT NULL CHECK (position >= 0),
        url         TEXT    NOT NULL CHECK (length(url) BETWEEN 8 AND 2000),
        PRIMARY KEY (writing_id, position)
    );

    CREATE TABLE photos_v5 (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        owner_kind  TEXT    NOT NULL CHECK (owner_kind IN ('answer', 'memory', 'writing')),
        owner_key   TEXT    NOT NULL CHECK (length(owner_key) BETWEEN 1 AND 32),
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 32000),
        position    INTEGER NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    INSERT INTO photos_v5 SELECT id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, created_at, updated_at FROM photos;
    DROP TABLE photos;
    ALTER TABLE photos_v5 RENAME TO photos;
    CREATE INDEX idx_photos_owner ON photos(owner_kind, owner_key, position);
    CREATE INDEX idx_photos_created ON photos(created_at);
    ",
),
(
    11,
    "
    CREATE TABLE voice_clone (
        id              INTEGER PRIMARY KEY CHECK (id = 1),
        reference_text  TEXT    NOT NULL CHECK (length(reference_text) BETWEEN 1 AND 2000),
        duration_ms     INTEGER NOT NULL CHECK (duration_ms > 0),
        source_kind     TEXT    NOT NULL CHECK (source_kind IN ('recording', 'answer', 'memory')),
        source_key      TEXT,
        created_at      INTEGER NOT NULL
    );
    CREATE TABLE voice_samples (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        text        TEXT    NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
        file_name   TEXT    NOT NULL UNIQUE,
        duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
        created_at  INTEGER NOT NULL
    );
    ",
),
(
    12,
    "
    ALTER TABLE voice_clone ADD COLUMN clip_start_ms INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE voice_clone ADD COLUMN source_duration_ms INTEGER NOT NULL DEFAULT 0;
    UPDATE voice_clone SET source_duration_ms = duration_ms WHERE source_duration_ms = 0;
    ",
),
(
    13,
    "
    CREATE TABLE face_clone (
        id            INTEGER PRIMARY KEY CHECK (id = 1),
        source_kind   TEXT    NOT NULL CHECK (source_kind IN ('camera', 'upload')),
        generation_ms INTEGER NOT NULL CHECK (generation_ms >= 0),
        created_at    INTEGER NOT NULL
    );
    ",
),
(
    14,
    "
    CREATE TABLE photos_v6 (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        owner_kind  TEXT    NOT NULL CHECK (owner_kind IN ('answer', 'memory', 'writing', 'standalone')),
        owner_key   TEXT    NOT NULL CHECK (length(owner_key) BETWEEN 1 AND 32),
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 32000),
        position    INTEGER NOT NULL,
        taken_on    TEXT    CHECK (taken_on IS NULL OR (length(taken_on) = 10 AND taken_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    INSERT INTO photos_v6 (id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, taken_on, created_at, updated_at)
        SELECT id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, NULL, created_at, updated_at FROM photos;
    DROP TABLE photos;
    ALTER TABLE photos_v6 RENAME TO photos;
    CREATE INDEX idx_photos_owner ON photos(owner_kind, owner_key, position);
    CREATE INDEX idx_photos_taken_on ON photos(taken_on);
    ",
),
(
    15,
    "
    CREATE TABLE search_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    ",
),
(
    16,
    "
    CREATE TABLE photo_ai (
        photo_id      TEXT    PRIMARY KEY NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        embed_model   TEXT,
        embedding     BLOB    CHECK (embedding IS NULL OR length(embedding) = 3072),
        embedded_at   INTEGER,
        caption_model TEXT,
        ai_caption    TEXT    CHECK (ai_caption IS NULL OR length(ai_caption) BETWEEN 1 AND 4000),
        captioned_at  INTEGER,
        failures      INTEGER NOT NULL DEFAULT 0,
        last_error    TEXT
    );
    ",
),
(
    17,
    "
    ALTER TABLE photo_ai ADD COLUMN embed_failures INTEGER NOT NULL DEFAULT 0;
    ",
),
(
    18,
    "
    CREATE TABLE chat_sessions (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        title       TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_chat_sessions_updated ON chat_sessions(updated_at);
    CREATE TABLE chat_messages (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        session_id      TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        seq             INTEGER NOT NULL,
        role            TEXT    NOT NULL CHECK (role IN ('user', 'assistant')),
        content         TEXT    NOT NULL,
        status          TEXT    NOT NULL CHECK (status IN ('done', 'streaming', 'stopped', 'error')),
        error           TEXT,
        parent_session  TEXT,
        engine_session  TEXT,
        model           TEXT,
        usage           TEXT,
        audio_file      TEXT,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        UNIQUE (session_id, seq)
    );
    CREATE INDEX idx_chat_messages_session ON chat_messages(session_id, seq);
    ",
),
(
    19,
    "
    CREATE TABLE secrets (
        name        TEXT    PRIMARY KEY NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
        nonce       BLOB    NOT NULL,
        ciphertext  BLOB    NOT NULL
    );
    ALTER TABLE chat_messages ADD COLUMN provider TEXT;
    UPDATE chat_messages SET provider = 'claude' WHERE engine_session IS NOT NULL;
    ",
),
(
    20,
    "
    CREATE TABLE photos_v7 (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        owner_kind  TEXT    NOT NULL CHECK (owner_kind IN ('answer', 'memory', 'writing', 'standalone', 'experience')),
        owner_key   TEXT    NOT NULL CHECK (length(owner_key) BETWEEN 1 AND 32),
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 32000),
        position    INTEGER NOT NULL,
        taken_on    TEXT    CHECK (taken_on IS NULL OR (length(taken_on) = 10 AND taken_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    INSERT INTO photos_v7 (id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, taken_on, created_at, updated_at)
        SELECT id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, taken_on, created_at, updated_at FROM photos;
    DROP TABLE photos;
    ALTER TABLE photos_v7 RENAME TO photos;
    CREATE INDEX idx_photos_owner ON photos(owner_kind, owner_key, position);
    CREATE INDEX idx_photos_taken_on ON photos(taken_on);
    CREATE TABLE people (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        name        TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(name) BETWEEN 1 AND 80),
        voiceprint  BLOB,
        voice_model TEXT,
        samples     INTEGER NOT NULL DEFAULT 0,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE TABLE self_voice (
        id          INTEGER PRIMARY KEY CHECK (id = 1),
        voice_model TEXT    NOT NULL,
        voiceprint  BLOB    NOT NULL,
        sources     INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE TABLE experiences (
        id            TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        occurred_on   TEXT    NOT NULL CHECK (length(occurred_on) = 10 AND occurred_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        start_time    TEXT    CHECK (start_time IS NULL OR (length(start_time) = 5 AND start_time GLOB '[0-2][0-9]:[0-5][0-9]')),
        source        TEXT    NOT NULL CHECK (source IN ('audio', 'text')),
        source_name   TEXT,
        audio_file    TEXT,
        duration_ms   INTEGER NOT NULL DEFAULT 0,
        status        TEXT    NOT NULL CHECK (status IN ('queued', 'processing', 'ready', 'failed')),
        stage         TEXT,
        processed_ms  INTEGER NOT NULL DEFAULT 0,
        error         TEXT,
        word_count    INTEGER NOT NULL DEFAULT 0,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
    );
    CREATE INDEX idx_experiences_when ON experiences(occurred_on, start_time);
    CREATE TABLE experience_segments (
        experience_id TEXT    NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
        seq           INTEGER NOT NULL,
        start_ms      INTEGER,
        end_ms        INTEGER,
        speaker       TEXT,
        text          TEXT    NOT NULL,
        embedding     BLOB,
        PRIMARY KEY (experience_id, seq)
    );
    CREATE TABLE experience_speakers (
        experience_id TEXT    NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
        speaker       TEXT    NOT NULL CHECK (length(speaker) BETWEEN 1 AND 40),
        label         TEXT    CHECK (label IS NULL OR length(label) BETWEEN 1 AND 80),
        person_id     TEXT    REFERENCES people(id) ON DELETE SET NULL,
        is_self       INTEGER NOT NULL DEFAULT 0 CHECK (is_self IN (0, 1)),
        automatic     INTEGER NOT NULL DEFAULT 1 CHECK (automatic IN (0, 1)),
        centroid      BLOB,
        PRIMARY KEY (experience_id, speaker)
    );
    ",
),
(
    21,
    "
    CREATE TABLE memories_v3 (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        date_spec       TEXT    NOT NULL CHECK (length(date_spec) BETWEEN 4 AND 24),
        date_from       TEXT    NOT NULL CHECK (length(date_from) = 10 AND date_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        date_to         TEXT    NOT NULL CHECK (length(date_to) = 10 AND date_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date_to >= date_from),
        audio_file      TEXT,
        duration_ms     INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
        raw_text        TEXT,
        edited_text     TEXT,
        transcribed_at  INTEGER,
        edited_at       INTEGER,
        transcription_ms INTEGER,
        word_count      INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK (edited_text IS NULL OR raw_text IS NOT NULL),
        CHECK (transcribed_at IS NULL OR raw_text IS NOT NULL),
        CHECK (audio_file IS NOT NULL OR raw_text IS NOT NULL)
    );
    INSERT INTO memories_v3 (id, date_spec, date_from, date_to, audio_file, duration_ms, raw_text, edited_text,
            transcribed_at, edited_at, transcription_ms, word_count, created_at, updated_at)
        SELECT lower(hex(randomblob(16))), memory_date, memory_date, memory_date, audio_file, duration_ms, raw_text, edited_text,
            transcribed_at, edited_at, transcription_ms, word_count, created_at, updated_at FROM memories;
    DELETE FROM photos WHERE owner_kind = 'memory' AND owner_key NOT IN (SELECT date_spec FROM memories_v3);
    UPDATE photos SET owner_key = (SELECT id FROM memories_v3 WHERE date_spec = photos.owner_key) WHERE owner_kind = 'memory';
    UPDATE voice_clone SET source_key = (SELECT id FROM memories_v3 WHERE date_spec = voice_clone.source_key) WHERE source_kind = 'memory';
    DROP TABLE memories;
    ALTER TABLE memories_v3 RENAME TO memories;
    CREATE INDEX idx_memories_when ON memories(date_from, date_to);
    ",
),
(
    22,
    "
    ALTER TABLE chat_sessions ADD COLUMN speaker TEXT CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80);
    ALTER TABLE chat_sessions ADD COLUMN speaker_source TEXT CHECK (speaker_source IS NULL OR speaker_source IN ('user', 'agent'));
    CREATE TABLE agent_memory (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        kind            TEXT    NOT NULL CHECK (kind IN ('summary', 'note', 'document', 'image')),
        session_id      TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('auto', 'chat', 'api', 'mcp')),
        title           TEXT    CHECK (title IS NULL OR length(title) <= 200),
        content         TEXT    NOT NULL,
        file_name       TEXT    UNIQUE,
        mime            TEXT,
        byte_size       INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
        chars           INTEGER NOT NULL DEFAULT 0 CHECK (chars >= 0),
        message_count   INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
        covered_seq     INTEGER NOT NULL DEFAULT 0,
        started_at      INTEGER,
        last_message_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL)),
        CHECK (kind IN ('document', 'image') OR length(content) BETWEEN 1 AND 20000),
        CHECK (kind NOT IN ('document', 'image') OR file_name IS NOT NULL)
    );
    CREATE UNIQUE INDEX idx_agent_memory_summary ON agent_memory(session_id) WHERE kind = 'summary';
    CREATE INDEX idx_agent_memory_kind ON agent_memory(kind, updated_at);
    CREATE INDEX idx_agent_memory_session ON agent_memory(session_id);
    CREATE TABLE agent_image_ai (
        photo_id       TEXT    PRIMARY KEY NOT NULL REFERENCES agent_memory(id) ON DELETE CASCADE,
        embed_model    TEXT,
        embedding      BLOB    CHECK (embedding IS NULL OR length(embedding) = 3072),
        embedded_at    INTEGER,
        caption_model  TEXT,
        ai_caption     TEXT    CHECK (ai_caption IS NULL OR length(ai_caption) BETWEEN 1 AND 4000),
        captioned_at   INTEGER,
        failures       INTEGER NOT NULL DEFAULT 0,
        last_error     TEXT,
        embed_failures INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE agent_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    ",
),
(
    23,
    "
    CREATE TABLE artifacts (
        id           TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        session_id   TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker      TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key  TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source       TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp')),
        kind         TEXT    NOT NULL CHECK (kind IN ('document', 'code', 'html', 'svg')),
        language     TEXT    CHECK (language IS NULL OR length(language) BETWEEN 1 AND 40),
        title        TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        version      INTEGER NOT NULL CHECK (version >= 1),
        chars        INTEGER NOT NULL DEFAULT 0 CHECK (chars >= 0),
        lines        INTEGER NOT NULL DEFAULT 0 CHECK (lines >= 0),
        created_at   INTEGER NOT NULL,
        updated_at   INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    CREATE INDEX idx_artifacts_updated ON artifacts(updated_at);
    CREATE INDEX idx_artifacts_session ON artifacts(session_id);
    CREATE TABLE artifact_versions (
        artifact_id  TEXT    NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version      INTEGER NOT NULL CHECK (version >= 1),
        content      BLOB    NOT NULL,
        op           TEXT    NOT NULL CHECK (op IN ('create', 'rewrite', 'replace', 'insert', 'edit', 'restore')),
        message_id   TEXT,
        created_at   INTEGER NOT NULL,
        PRIMARY KEY (artifact_id, version)
    );
    CREATE INDEX idx_artifact_versions_message ON artifact_versions(message_id);
    ",
),
(
    24,
    "
    CREATE TABLE agent_tasks (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        title       TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        details     TEXT    NOT NULL DEFAULT '',
        status      TEXT    NOT NULL CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
        due         TEXT    CHECK (due IS NULL OR length(due) IN (10, 16)),
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker     TEXT,
        speaker_key TEXT,
        source      TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp')),
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    CREATE INDEX idx_agent_tasks_status ON agent_tasks(status, updated_at);
    CREATE TABLE agent_task_notes (
        task_id     TEXT    NOT NULL REFERENCES agent_tasks(id) ON DELETE CASCADE,
        seq         INTEGER NOT NULL,
        text        TEXT    NOT NULL CHECK (length(text) >= 1),
        created_at  INTEGER NOT NULL,
        PRIMARY KEY (task_id, seq)
    );
    CREATE TABLE agent_triggers (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
        kind        TEXT    NOT NULL CHECK (kind IN ('at', 'cron', 'webhook', 'folder')),
        spec        TEXT    NOT NULL,
        prompt      TEXT    NOT NULL CHECK (length(prompt) >= 1),
        enabled     INTEGER NOT NULL DEFAULT 1,
        token       TEXT    NOT NULL,
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker     TEXT,
        speaker_key TEXT,
        next_run_at INTEGER,
        last_run_at INTEGER,
        last_status TEXT    CHECK (last_status IS NULL OR last_status IN ('running', 'done', 'error', 'skipped')),
        last_error  TEXT,
        runs        INTEGER NOT NULL DEFAULT 0,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    CREATE INDEX idx_agent_triggers_next ON agent_triggers(enabled, next_run_at);
    ",
),
(
    25,
    "
    CREATE TABLE agent_trigger_runs (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        trigger_id  TEXT    NOT NULL REFERENCES agent_triggers(id) ON DELETE CASCADE,
        reason      TEXT    NOT NULL CHECK (reason IN ('schedule', 'missed', 'manual', 'webhook', 'folder')),
        status      TEXT    NOT NULL CHECK (status IN ('running', 'done', 'error', 'skipped')),
        error       TEXT,
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        due_at      INTEGER,
        started_at  INTEGER NOT NULL,
        finished_at INTEGER
    );
    CREATE INDEX idx_agent_trigger_runs ON agent_trigger_runs(trigger_id, started_at);
    CREATE TABLE agent_helper_runs (
        run_id      TEXT    NOT NULL,
        idx         INTEGER NOT NULL CHECK (idx >= 0),
        session_id  TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        title       TEXT    NOT NULL,
        prompt      TEXT    NOT NULL,
        status      TEXT    NOT NULL CHECK (status IN ('running', 'done', 'error', 'stopped')),
        steps       INTEGER NOT NULL DEFAULT 0,
        tool        TEXT,
        blocks      TEXT    NOT NULL DEFAULT '[]',
        report      TEXT,
        engine      TEXT,
        delivered   INTEGER NOT NULL DEFAULT 0,
        started_at  INTEGER NOT NULL,
        finished_at INTEGER,
        PRIMARY KEY (run_id, idx)
    );
    CREATE INDEX idx_agent_helper_runs_session ON agent_helper_runs(session_id, started_at);
    CREATE TABLE agent_file_checkpoints (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id  TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        path        TEXT    NOT NULL,
        existed     INTEGER NOT NULL CHECK (existed IN (0, 1)),
        content     BLOB,
        created_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_agent_file_checkpoints ON agent_file_checkpoints(session_id, created_at);
    ",
),
(
    26,
    "
    CREATE TABLE face_clone_v2 (
        id            INTEGER PRIMARY KEY CHECK (id = 1),
        source_kind   TEXT    NOT NULL CHECK (source_kind IN ('camera', 'upload', 'profile')),
        generation_ms INTEGER NOT NULL CHECK (generation_ms >= 0),
        created_at    INTEGER NOT NULL
    );
    INSERT INTO face_clone_v2 (id, source_kind, generation_ms, created_at) SELECT id, source_kind, generation_ms, created_at FROM face_clone;
    DROP TABLE face_clone;
    ALTER TABLE face_clone_v2 RENAME TO face_clone;
    ",
),
(
    27,
    "
    CREATE TABLE body_clone (
        id            INTEGER PRIMARY KEY CHECK (id = 1),
        height_cm     REAL    NOT NULL CHECK (height_cm BETWEEN 50 AND 260),
        weight_kg     REAL             CHECK (weight_kg IS NULL OR weight_kg BETWEEN 2 AND 400),
        coverage      REAL    NOT NULL CHECK (coverage BETWEEN 0 AND 1),
        generation_ms INTEGER NOT NULL CHECK (generation_ms >= 0),
        created_at    INTEGER NOT NULL
    );
    ",
),
(
    28,
    "
    CREATE TABLE people_v2 (
        id           TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
        nickname     TEXT    CHECK (nickname IS NULL OR length(nickname) BETWEEN 1 AND 80),
        relation     TEXT    CHECK (relation IS NULL OR length(relation) BETWEEN 1 AND 80),
        title        TEXT    CHECK (title IS NULL OR length(title) BETWEEN 1 AND 120),
        organization TEXT    CHECK (organization IS NULL OR length(organization) BETWEEN 1 AND 120),
        description  TEXT    CHECK (description IS NULL OR length(description) BETWEEN 1 AND 8000),
        source       TEXT    NOT NULL CHECK (source IN ('manual', 'vcard', 'speaker')),
        voiceprint   BLOB,
        voice_model  TEXT,
        samples      INTEGER NOT NULL DEFAULT 0,
        created_at   INTEGER NOT NULL,
        updated_at   INTEGER NOT NULL
    );
    INSERT INTO people_v2 (id, name, source, voiceprint, voice_model, samples, created_at, updated_at)
        SELECT id, name, 'speaker', voiceprint, voice_model, samples, created_at, updated_at FROM people;
    DROP TABLE people;
    ALTER TABLE people_v2 RENAME TO people;
    CREATE INDEX idx_people_name ON people(name COLLATE NOCASE);
    CREATE TABLE person_dates (
        person_id    TEXT    NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        seq          INTEGER NOT NULL CHECK (seq >= 0),
        label        TEXT    NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
        year         INTEGER CHECK (year IS NULL OR year BETWEEN 1800 AND 9999),
        month        INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
        day          INTEGER NOT NULL CHECK (day BETWEEN 1 AND 31),
        PRIMARY KEY (person_id, seq)
    );
    CREATE TABLE person_contacts (
        person_id    TEXT    NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        seq          INTEGER NOT NULL CHECK (seq >= 0),
        kind         TEXT    NOT NULL CHECK (kind IN ('phone', 'email', 'address')),
        label        TEXT    CHECK (label IS NULL OR length(label) BETWEEN 1 AND 40),
        value        TEXT    NOT NULL CHECK (length(value) BETWEEN 1 AND 500),
        PRIMARY KEY (person_id, seq)
    );
    CREATE INDEX idx_person_contacts_value ON person_contacts(kind, value COLLATE NOCASE);
    CREATE TABLE anecdotes (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        date_spec       TEXT    NOT NULL CHECK (length(date_spec) BETWEEN 4 AND 24),
        date_from       TEXT    NOT NULL CHECK (length(date_from) = 10 AND date_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        date_to         TEXT    NOT NULL CHECK (length(date_to) = 10 AND date_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date_to >= date_from),
        audio_file      TEXT,
        duration_ms     INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
        raw_text        TEXT,
        edited_text     TEXT,
        transcribed_at  INTEGER,
        edited_at       INTEGER,
        transcription_ms INTEGER,
        word_count      INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK (edited_text IS NULL OR raw_text IS NOT NULL),
        CHECK (transcribed_at IS NULL OR raw_text IS NOT NULL),
        CHECK (audio_file IS NOT NULL OR raw_text IS NOT NULL)
    );
    CREATE INDEX idx_anecdotes_when ON anecdotes(date_from, date_to);
    CREATE TABLE anecdote_tellers (
        anecdote_id  TEXT    PRIMARY KEY NOT NULL REFERENCES anecdotes(id) ON DELETE CASCADE,
        person_id    TEXT    REFERENCES people(id) ON DELETE SET NULL,
        name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 120)
    );
    CREATE INDEX idx_anecdote_tellers_person ON anecdote_tellers(person_id);
    CREATE TABLE people_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    CREATE TABLE photos_v8 (
        id          TEXT    PRIMARY KEY NOT NULL
                            CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        owner_kind  TEXT    NOT NULL CHECK (owner_kind IN ('answer', 'memory', 'writing', 'standalone', 'experience', 'person', 'anecdote')),
        owner_key   TEXT    NOT NULL CHECK (length(owner_key) BETWEEN 1 AND 32),
        file_name   TEXT    NOT NULL UNIQUE,
        mime        TEXT    NOT NULL,
        byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
        caption     TEXT    CHECK (caption IS NULL OR length(caption) <= 32000),
        position    INTEGER NOT NULL,
        taken_on    TEXT    CHECK (taken_on IS NULL OR (length(taken_on) = 10 AND taken_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    INSERT INTO photos_v8 (id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, taken_on, created_at, updated_at)
        SELECT id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, taken_on, created_at, updated_at FROM photos;
    DROP TABLE photos;
    ALTER TABLE photos_v8 RENAME TO photos;
    CREATE INDEX idx_photos_owner ON photos(owner_kind, owner_key, position);
    CREATE INDEX idx_photos_taken_on ON photos(taken_on);
    ",
),
(
    29,
    "
    CREATE TABLE media (
        id            TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        kind          TEXT    NOT NULL CHECK (kind IN ('video', 'audio')),
        owner_kind    TEXT    NOT NULL CHECK (owner_kind IN ('answer', 'memory', 'anecdote', 'writing', 'experience', 'standalone')),
        owner_key     TEXT    NOT NULL CHECK (length(owner_key) BETWEEN 1 AND 32),
        file_name     TEXT    NOT NULL UNIQUE,
        original_name TEXT    NOT NULL CHECK (length(original_name) BETWEEN 1 AND 255),
        mime          TEXT    NOT NULL,
        byte_size     INTEGER NOT NULL CHECK (byte_size > 0),
        caption       TEXT    CHECK (caption IS NULL OR length(caption) <= 32000),
        position      INTEGER NOT NULL,
        taken_on      TEXT    CHECK (taken_on IS NULL OR (length(taken_on) = 10 AND taken_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
    );
    CREATE INDEX idx_media_owner ON media(owner_kind, owner_key, position);
    ",
),
(
    30,
    "
    CREATE TABLE agent_memory_v30 (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        kind            TEXT    NOT NULL CHECK (kind IN ('summary', 'note', 'document', 'image')),
        session_id      TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('auto', 'chat', 'api', 'mcp')),
        title           TEXT    CHECK (title IS NULL OR length(title) <= 200),
        content         TEXT    NOT NULL,
        file_name       TEXT    UNIQUE,
        mime            TEXT,
        byte_size       INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
        chars           INTEGER NOT NULL DEFAULT 0 CHECK (chars >= 0),
        message_count   INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
        covered_seq     INTEGER NOT NULL DEFAULT 0,
        started_at      INTEGER,
        last_message_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL)),
        CHECK (kind IN ('document', 'image', 'summary') OR length(content) BETWEEN 1 AND 20000),
        CHECK (kind <> 'summary' OR length(content) >= 1),
        CHECK (kind NOT IN ('document', 'image') OR file_name IS NOT NULL)
    );
    INSERT INTO agent_memory_v30 SELECT id, kind, session_id, speaker, speaker_key, source, title, content, file_name, mime, byte_size, chars, message_count, covered_seq, started_at, last_message_at, created_at, updated_at FROM agent_memory;
    DROP TABLE agent_memory;
    ALTER TABLE agent_memory_v30 RENAME TO agent_memory;
    CREATE UNIQUE INDEX idx_agent_memory_summary ON agent_memory(session_id) WHERE kind = 'summary';
    CREATE INDEX idx_agent_memory_kind ON agent_memory(kind, updated_at);
    CREATE INDEX idx_agent_memory_session ON agent_memory(session_id);
    CREATE TABLE chat_summary_parts (
        id         INTEGER PRIMARY KEY,
        session_id TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        kind       TEXT    NOT NULL CHECK (kind IN ('compact', 'part')),
        from_seq   INTEGER NOT NULL CHECK (from_seq >= 0),
        to_seq     INTEGER NOT NULL,
        content    TEXT    NOT NULL CHECK (length(content) >= 1),
        created_at INTEGER NOT NULL,
        CHECK (to_seq > from_seq)
    );
    CREATE UNIQUE INDEX idx_summary_parts_compact ON chat_summary_parts(session_id) WHERE kind = 'compact';
    CREATE INDEX idx_summary_parts_session ON chat_summary_parts(session_id, to_seq);
    INSERT INTO chat_summary_parts (session_id, kind, from_seq, to_seq, content, created_at)
        SELECT a.session_id, 'part', 0, a.covered_seq, a.content, a.updated_at FROM agent_memory a
        JOIN chat_sessions s ON s.id = a.session_id
        WHERE a.kind = 'summary' AND a.covered_seq > 0;
    ",
),
(
    31,
    "
    CREATE TABLE agent_memory_v31 (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        kind            TEXT    NOT NULL CHECK (kind IN ('summary', 'note', 'document', 'image', 'audio', 'video', 'package', 'file')),
        session_id      TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('auto', 'chat', 'api', 'mcp')),
        title           TEXT    CHECK (title IS NULL OR length(title) <= 200),
        content         TEXT    NOT NULL,
        file_name       TEXT    UNIQUE,
        mime            TEXT,
        byte_size       INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
        chars           INTEGER NOT NULL DEFAULT 0 CHECK (chars >= 0),
        message_count   INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
        covered_seq     INTEGER NOT NULL DEFAULT 0,
        started_at      INTEGER,
        last_message_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        heard           TEXT    CHECK (heard IS NULL OR heard IN ('pending', 'ready', 'failed')),
        duration_ms     INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
        CHECK ((speaker IS NULL) = (speaker_key IS NULL)),
        CHECK (kind <> 'note' OR length(content) BETWEEN 1 AND 20000),
        CHECK (kind <> 'summary' OR length(content) >= 1),
        CHECK (kind IN ('summary', 'note') OR file_name IS NOT NULL),
        CHECK ((heard IS NOT NULL) = (kind IN ('audio', 'video')))
    );
    INSERT INTO agent_memory_v31 (id, kind, session_id, speaker, speaker_key, source, title, content, file_name, mime, byte_size, chars, message_count, covered_seq, started_at, last_message_at, created_at, updated_at)
        SELECT id, kind, session_id, speaker, speaker_key, source, title, content, file_name, mime, byte_size, chars, message_count, covered_seq, started_at, last_message_at, created_at, updated_at FROM agent_memory;
    DROP TABLE agent_memory;
    ALTER TABLE agent_memory_v31 RENAME TO agent_memory;
    CREATE UNIQUE INDEX idx_agent_memory_summary ON agent_memory(session_id) WHERE kind = 'summary';
    CREATE INDEX idx_agent_memory_kind ON agent_memory(kind, updated_at);
    CREATE INDEX idx_agent_memory_session ON agent_memory(session_id);
    CREATE INDEX idx_agent_memory_heard ON agent_memory(heard) WHERE heard = 'pending';
    ",
),
(
    32,
    "
    ALTER TABLE agent_memory ADD COLUMN original_name TEXT;
    CREATE UNIQUE INDEX idx_agent_memory_original ON agent_memory(original_name) WHERE original_name IS NOT NULL;
    ",
),
(
    33,
    "
    CREATE TABLE drawings (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker     TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source      TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp')),
        reason      TEXT    NOT NULL CHECK (reason IN ('request', 'proactive')),
        title       TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        prompt      TEXT    NOT NULL CHECK (length(prompt) BETWEEN 1 AND 8000),
        depicts     TEXT    CHECK (depicts IS NULL OR length(depicts) <= 2000),
        seed        INTEGER NOT NULL CHECK (seed >= 0),
        model       TEXT    NOT NULL,
        revision    TEXT    NOT NULL,
        width       INTEGER NOT NULL CHECK (width > 0),
        height      INTEGER NOT NULL CHECK (height > 0),
        steps       INTEGER NOT NULL CHECK (steps > 0),
        file_name   TEXT    NOT NULL UNIQUE,
        byte_size   INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
        message_id  TEXT,
        created_at  INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    CREATE INDEX idx_drawings_created ON drawings(created_at);
    CREATE INDEX idx_drawings_session ON drawings(session_id);
    CREATE TABLE drawing_ai (
        photo_id       TEXT    PRIMARY KEY NOT NULL REFERENCES drawings(id) ON DELETE CASCADE,
        embed_model    TEXT,
        embedding      BLOB    CHECK (embedding IS NULL OR length(embedding) = 3072),
        embedded_at    INTEGER,
        caption_model  TEXT,
        ai_caption     TEXT    CHECK (ai_caption IS NULL OR length(ai_caption) BETWEEN 1 AND 4000),
        captioned_at   INTEGER,
        failures       INTEGER NOT NULL DEFAULT 0,
        last_error     TEXT,
        embed_failures INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE drawing_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    ",
),
(
    34,
    "
    ALTER TABLE agent_file_checkpoints ADD COLUMN moved_to TEXT;
    ",
),
(
    35,
    "
    CREATE TABLE artifacts_v2 (
        id           TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        session_id   TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker      TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key  TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source       TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp')),
        kind         TEXT    NOT NULL CHECK (kind IN ('document', 'code', 'html', 'svg', 'slides', 'sheet')),
        language     TEXT    CHECK (language IS NULL OR length(language) BETWEEN 1 AND 40),
        title        TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        version      INTEGER NOT NULL CHECK (version >= 1),
        chars        INTEGER NOT NULL DEFAULT 0 CHECK (chars >= 0),
        lines        INTEGER NOT NULL DEFAULT 0 CHECK (lines >= 0),
        created_at   INTEGER NOT NULL,
        updated_at   INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    INSERT INTO artifacts_v2 SELECT id, session_id, speaker, speaker_key, source, kind, language, title, version, chars, lines, created_at, updated_at FROM artifacts;
    DROP TABLE artifacts;
    ALTER TABLE artifacts_v2 RENAME TO artifacts;
    CREATE INDEX idx_artifacts_updated ON artifacts(updated_at);
    CREATE INDEX idx_artifacts_session ON artifacts(session_id);
    ",
),
(
    36,
    "
    CREATE TABLE agent_triggers_v2 (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
        kind        TEXT    NOT NULL CHECK (kind IN ('at', 'cron', 'webhook', 'folder', 'watch')),
        spec        TEXT    NOT NULL,
        prompt      TEXT    NOT NULL CHECK (length(prompt) >= 1),
        enabled     INTEGER NOT NULL DEFAULT 1,
        token       TEXT    NOT NULL,
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker     TEXT,
        speaker_key TEXT,
        next_run_at INTEGER,
        last_run_at INTEGER,
        last_status TEXT    CHECK (last_status IS NULL OR last_status IN ('running', 'done', 'error', 'skipped', 'ended')),
        last_error  TEXT,
        runs        INTEGER NOT NULL DEFAULT 0,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    INSERT INTO agent_triggers_v2 SELECT id, name, kind, spec, prompt, enabled, token, session_id, speaker, speaker_key, next_run_at, last_run_at, last_status, last_error, runs, created_at, updated_at FROM agent_triggers;
    CREATE TABLE agent_trigger_runs_v2 (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        trigger_id  TEXT    NOT NULL REFERENCES agent_triggers(id) ON DELETE CASCADE,
        reason      TEXT    NOT NULL CHECK (reason IN ('schedule', 'missed', 'manual', 'webhook', 'folder', 'watch')),
        status      TEXT    NOT NULL CHECK (status IN ('running', 'done', 'error', 'skipped')),
        error       TEXT,
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        due_at      INTEGER,
        started_at  INTEGER NOT NULL,
        finished_at INTEGER,
        event       TEXT
    );
    INSERT INTO agent_trigger_runs_v2 (id, trigger_id, reason, status, error, session_id, due_at, started_at, finished_at) SELECT id, trigger_id, reason, status, error, session_id, due_at, started_at, finished_at FROM agent_trigger_runs;
    DROP TABLE agent_trigger_runs;
    DROP TABLE agent_triggers;
    ALTER TABLE agent_triggers_v2 RENAME TO agent_triggers;
    ALTER TABLE agent_trigger_runs_v2 RENAME TO agent_trigger_runs;
    CREATE INDEX idx_agent_triggers_next ON agent_triggers(enabled, next_run_at);
    CREATE INDEX idx_agent_trigger_runs ON agent_trigger_runs(trigger_id, started_at);
    ",
),
(
    37,
    "
    CREATE TABLE agent_made_files (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        path        TEXT    NOT NULL UNIQUE,
        how         TEXT    NOT NULL CHECK (how IN ('file', 'shell', 'export')),
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker     TEXT,
        source      TEXT    NOT NULL DEFAULT 'chat',
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_agent_made_files_updated ON agent_made_files(updated_at);
    ",
),
(
    38,
    "
    CREATE TABLE drawings_v2 (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker     TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source      TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp')),
        reason      TEXT    NOT NULL CHECK (reason IN ('request', 'proactive')),
        title       TEXT    NOT NULL CHECK (length(title) >= 1),
        prompt      TEXT    NOT NULL CHECK (length(prompt) >= 1),
        depicts     TEXT,
        seed        INTEGER NOT NULL CHECK (seed >= 0),
        model       TEXT    NOT NULL,
        revision    TEXT    NOT NULL,
        width       INTEGER NOT NULL CHECK (width > 0),
        height      INTEGER NOT NULL CHECK (height > 0),
        steps       INTEGER NOT NULL CHECK (steps > 0),
        file_name   TEXT    NOT NULL UNIQUE,
        byte_size   INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
        message_id  TEXT,
        created_at  INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    INSERT INTO drawings_v2 SELECT id, session_id, speaker, speaker_key, source, reason, title, prompt, depicts, seed, model, revision, width, height, steps, file_name, byte_size, message_id, created_at FROM drawings;
    DROP TABLE drawings;
    ALTER TABLE drawings_v2 RENAME TO drawings;
    CREATE INDEX idx_drawings_created ON drawings(created_at);
    CREATE INDEX idx_drawings_session ON drawings(session_id);
    CREATE TABLE agent_triggers_v3 (
        id          TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        name        TEXT    NOT NULL CHECK (length(name) >= 1),
        kind        TEXT    NOT NULL CHECK (kind IN ('at', 'cron', 'webhook', 'folder', 'watch')),
        spec        TEXT    NOT NULL,
        prompt      TEXT    NOT NULL CHECK (length(prompt) >= 1),
        enabled     INTEGER NOT NULL DEFAULT 1,
        token       TEXT    NOT NULL,
        session_id  TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker     TEXT,
        speaker_key TEXT,
        next_run_at INTEGER,
        last_run_at INTEGER,
        last_status TEXT    CHECK (last_status IS NULL OR last_status IN ('running', 'done', 'error', 'skipped', 'ended')),
        last_error  TEXT,
        runs        INTEGER NOT NULL DEFAULT 0,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    INSERT INTO agent_triggers_v3 SELECT id, name, kind, spec, prompt, enabled, token, session_id, speaker, speaker_key, next_run_at, last_run_at, last_status, last_error, runs, created_at, updated_at FROM agent_triggers;
    DROP TABLE agent_triggers;
    ALTER TABLE agent_triggers_v3 RENAME TO agent_triggers;
    CREATE INDEX idx_agent_triggers_next ON agent_triggers(enabled, next_run_at);
    ",
),
(
    39,
    "
    CREATE TABLE songs (
        id            TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        session_id    TEXT    REFERENCES chat_sessions(id) ON DELETE SET NULL,
        speaker       TEXT,
        speaker_key   TEXT,
        source        TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp')),
        reason        TEXT    NOT NULL CHECK (reason IN ('request', 'proactive')),
        title         TEXT    NOT NULL CHECK (length(title) >= 1),
        style         TEXT    NOT NULL CHECK (length(style) >= 1),
        lyrics        TEXT,
        language      TEXT,
        voice         TEXT    NOT NULL CHECK (voice IN ('own', 'other', 'none')),
        about         TEXT,
        bpm           INTEGER CHECK (bpm IS NULL OR bpm > 0),
        keyscale      TEXT,
        timesignature TEXT,
        duration_ms   INTEGER NOT NULL CHECK (duration_ms > 0),
        seed          INTEGER NOT NULL CHECK (seed >= 0),
        model         TEXT    NOT NULL,
        revision      TEXT    NOT NULL,
        file_name     TEXT    NOT NULL UNIQUE,
        byte_size     INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
        message_id    TEXT,
        created_at    INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL)),
        CHECK ((voice = 'none') = (lyrics IS NULL))
    );
    CREATE INDEX idx_songs_created ON songs(created_at);
    CREATE INDEX idx_songs_session ON songs(session_id);
    CREATE TABLE song_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    ",
),
(
    40,
    "
    CREATE TABLE media_ai_segments (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        media_id        TEXT    NOT NULL REFERENCES media(id) ON DELETE CASCADE,
        modality        TEXT    NOT NULL CHECK (modality IN ('visual', 'audio')),
        window_start_ms INTEGER NOT NULL CHECK (window_start_ms >= 0),
        window_end_ms   INTEGER NOT NULL CHECK (window_end_ms > window_start_ms),
        caption         TEXT    NOT NULL CHECK (length(caption) >= 1),
        language        TEXT    NOT NULL,
        model           TEXT    NOT NULL,
        model_revision  TEXT    NOT NULL,
        source          TEXT    NOT NULL CHECK (source IN ('index', 'request')),
        created_at      INTEGER NOT NULL,
        UNIQUE (media_id, modality, window_start_ms, window_end_ms)
    );
    CREATE INDEX idx_media_ai_segments_window ON media_ai_segments(media_id, modality, window_end_ms);
    CREATE TABLE media_ai_runs (
        media_id     TEXT    NOT NULL REFERENCES media(id) ON DELETE CASCADE,
        stage        TEXT    NOT NULL CHECK (stage IN ('visual', 'audio', 'video_features', 'audio_features')),
        status       TEXT    NOT NULL CHECK (status IN ('done', 'absent', 'failed')),
        duration_ms  INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
        source_hash  TEXT    CHECK (source_hash IS NULL OR length(source_hash) = 64),
        file_name    TEXT,
        encoder      TEXT,
        fingerprint  TEXT,
        format       TEXT,
        clip_ms      INTEGER CHECK (clip_ms IS NULL OR clip_ms > 0),
        clips        INTEGER CHECK (clips IS NULL OR clips >= 0),
        failures     INTEGER NOT NULL DEFAULT 0,
        last_error   TEXT,
        updated_at   INTEGER NOT NULL,
        PRIMARY KEY (media_id, stage)
    );
    CREATE TABLE media_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    CREATE TABLE agent_media_ai_segments (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        memory_id        TEXT    NOT NULL REFERENCES agent_memory(id) ON DELETE CASCADE,
        modality        TEXT    NOT NULL CHECK (modality IN ('visual', 'audio')),
        window_start_ms INTEGER NOT NULL CHECK (window_start_ms >= 0),
        window_end_ms   INTEGER NOT NULL CHECK (window_end_ms > window_start_ms),
        caption         TEXT    NOT NULL CHECK (length(caption) >= 1),
        language        TEXT    NOT NULL,
        model           TEXT    NOT NULL,
        model_revision  TEXT    NOT NULL,
        source          TEXT    NOT NULL CHECK (source IN ('index', 'request')),
        created_at      INTEGER NOT NULL,
        UNIQUE (memory_id, modality, window_start_ms, window_end_ms)
    );
    CREATE INDEX idx_agent_media_ai_segments_window ON agent_media_ai_segments(memory_id, modality, window_end_ms);
    CREATE TABLE agent_media_ai_runs (
        memory_id     TEXT    NOT NULL REFERENCES agent_memory(id) ON DELETE CASCADE,
        stage        TEXT    NOT NULL CHECK (stage IN ('visual', 'audio', 'video_features', 'audio_features')),
        status       TEXT    NOT NULL CHECK (status IN ('done', 'absent', 'failed')),
        duration_ms  INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
        source_hash  TEXT    CHECK (source_hash IS NULL OR length(source_hash) = 64),
        file_name    TEXT,
        encoder      TEXT,
        fingerprint  TEXT,
        format       TEXT,
        clip_ms      INTEGER CHECK (clip_ms IS NULL OR clip_ms > 0),
        clips        INTEGER CHECK (clips IS NULL OR clips >= 0),
        failures     INTEGER NOT NULL DEFAULT 0,
        last_error   TEXT,
        updated_at   INTEGER NOT NULL,
        PRIMARY KEY (memory_id, stage)
    );
    CREATE TABLE agent_media_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    ",
),
(
    41,
    "
    CREATE TABLE dna_files (
        id           TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32),
        name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
        bytes        INTEGER NOT NULL CHECK (bytes > 0),
        sha256       TEXT    NOT NULL CHECK (length(sha256) = 64),
        status       TEXT    NOT NULL CHECK (status IN ('pending', 'running', 'done', 'failed')),
        kind         TEXT    CHECK (kind IS NULL OR kind IN ('chip', 'wgs')),
        vendor       TEXT,
        build        INTEGER CHECK (build IS NULL OR build IN (36, 37, 38)),
        sex          TEXT    CHECK (sex IS NULL OR sex IN ('male', 'female')),
        genotypes    INTEGER CHECK (genotypes IS NULL OR genotypes >= 0),
        error        TEXT,
        pack         TEXT,
        seconds      REAL    CHECK (seconds IS NULL OR seconds >= 0),
        created_at   INTEGER NOT NULL,
        analyzed_at  INTEGER
    );
    CREATE UNIQUE INDEX dna_files_sha ON dna_files(sha256);
    CREATE TABLE dna_results (
        file_id  TEXT NOT NULL REFERENCES dna_files(id) ON DELETE CASCADE,
        section  TEXT NOT NULL CHECK (length(section) BETWEEN 1 AND 64),
        body     TEXT NOT NULL,
        PRIMARY KEY (file_id, section)
    );
    ",
),
(
    42,
    "
    ALTER TABLE chat_sessions ADD COLUMN read_at INTEGER;
    UPDATE chat_sessions SET read_at = updated_at;
    ",
),(
    43,
    "
    ALTER TABLE chat_messages ADD COLUMN specter TEXT;
    ",
),(
    44,
    "
    ALTER TABLE agent_triggers ADD COLUMN specters TEXT;
    ",
),(
    45,
    "
    CREATE TABLE collective_threads (
        direction    TEXT    NOT NULL CHECK (direction IN ('in', 'out')),
        peer         TEXT    NOT NULL CHECK (length(peer) = 32),
        conversation TEXT    NOT NULL CHECK (length(conversation) = 32),
        kind         TEXT    NOT NULL CHECK (kind IN ('h2a', 'a2a', 'in')),
        session_id   TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        specters     TEXT,
        created_at   INTEGER NOT NULL,
        PRIMARY KEY (direction, peer, conversation)
    );
    CREATE UNIQUE INDEX collective_threads_session ON collective_threads(session_id) WHERE kind IN ('h2a', 'in');
    CREATE TABLE collective_people (
        peer       TEXT    PRIMARY KEY CHECK (length(peer) = 32),
        name       TEXT    NOT NULL,
        photo      TEXT,
        saved      INTEGER NOT NULL DEFAULT 0,
        blocked_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE collective_messages (
        id            TEXT    PRIMARY KEY CHECK (length(id) = 32),
        direction     TEXT    NOT NULL CHECK (direction IN ('in', 'out')),
        peer          TEXT    NOT NULL,
        conversation  TEXT    NOT NULL,
        session_id    TEXT    NOT NULL,
        chat_message  TEXT,
        specters      TEXT    NOT NULL,
        price_micro   INTEGER NOT NULL,
        held_micro    INTEGER NOT NULL DEFAULT 0,
        charged_micro INTEGER,
        state         TEXT    NOT NULL,
        reason        TEXT,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
    );
    CREATE INDEX collective_messages_session ON collective_messages(session_id, created_at);
    CREATE INDEX collective_messages_conversation ON collective_messages(peer, conversation);
    CREATE TABLE collective_tokens (
        peer   TEXT    NOT NULL,
        hour   INTEGER NOT NULL,
        tokens INTEGER NOT NULL,
        PRIMARY KEY (peer, hour)
    );
    ",
),
(
    46,
    "
    ALTER TABLE agent_triggers ADD COLUMN price_micro INTEGER;
    ALTER TABLE collective_messages ADD COLUMN origin TEXT;
    ALTER TABLE collective_messages ADD COLUMN payload TEXT;
    ",
),
(
    47,
    "
    ALTER TABLE collective_messages ADD COLUMN chain TEXT;
    ALTER TABLE collective_messages ADD COLUMN tokens INTEGER NOT NULL DEFAULT 0;
    ",
),
(
    48,
    "
    ALTER TABLE collective_messages ADD COLUMN asked TEXT;
    ALTER TABLE collective_messages ADD COLUMN answered TEXT;
    ALTER TABLE collective_messages ADD COLUMN rating INTEGER CHECK (rating BETWEEN 1 AND 5);
    ALTER TABLE collective_messages ADD COLUMN rating_state TEXT CHECK (rating_state IN ('pending', 'sent', 'refused', 'closed'));
    ALTER TABLE collective_messages ADD COLUMN rating_by TEXT CHECK (rating_by IN ('owner', 'agent', 'clone'));
    ALTER TABLE collective_messages ADD COLUMN rating_until INTEGER;
    CREATE INDEX collective_messages_rating ON collective_messages(rating_state) WHERE rating_state = 'pending';
    ",
),
(
    49,
    "
    CREATE TEMP TABLE talked AS
        SELECT t.peer AS peer, lower(hex(randomblob(16))) AS session, lower(hex(randomblob(16))) AS conversation, MIN(t.created_at) AS at, COALESCE(NULLIF(p.name, ''), t.peer) AS title
        FROM collective_threads t LEFT JOIN collective_people p ON p.peer = t.peer
        WHERE t.direction = 'out' AND t.kind = 'a2a' AND NOT EXISTS (SELECT 1 FROM collective_threads h WHERE h.peer = t.peer AND h.kind = 'h2a')
        GROUP BY t.peer;
    INSERT INTO chat_sessions (id, title, created_at, updated_at) SELECT session, substr(title, 1, 200), at, at FROM talked;
    INSERT INTO collective_threads (direction, peer, conversation, kind, session_id, specters, created_at) SELECT 'out', peer, conversation, 'h2a', session, '[]', at FROM talked;
    DROP TABLE talked;
    ",
),
(
    50,
    "
    CREATE TABLE collective_letters (
        id          TEXT    PRIMARY KEY CHECK (length(id) = 32),
        message     TEXT    NOT NULL,
        sender      TEXT    NOT NULL,
        text        TEXT    NOT NULL,
        files       TEXT    NOT NULL,
        signature   TEXT,
        received_at INTEGER NOT NULL
    );
    CREATE INDEX collective_letters_message ON collective_letters(message);
    ",
),
(
    51,
    "
    ALTER TABLE people ADD COLUMN rol TEXT CHECK (rol IS NULL OR rol IN ('partner', 'ust', 'esit', 'alt'));
    ALTER TABLE people ADD COLUMN yakinlik TEXT CHECK (yakinlik IS NULL OR yakinlik IN ('yakin', 'uzak', 'hasim'));
    CREATE TABLE post_memories (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        date_spec       TEXT    NOT NULL CHECK (length(date_spec) BETWEEN 4 AND 24),
        date_from       TEXT    NOT NULL CHECK (length(date_from) = 10 AND date_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        date_to         TEXT    NOT NULL CHECK (length(date_to) = 10 AND date_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date_to >= date_from),
        body            TEXT    NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
        word_count      INTEGER NOT NULL DEFAULT 0 CHECK (word_count >= 0),
        session_id      TEXT    CHECK (session_id IS NULL OR (length(session_id) = 32 AND session_id NOT GLOB '*[^0-9a-f]*')),
        message_seq     INTEGER,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp', 'collective', 'auto', 'migration', 'owner')),
        actor           TEXT    NOT NULL CHECK (length(actor) BETWEEN 1 AND 40),
        owner_edited_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    CREATE INDEX idx_post_memories_when ON post_memories(date_from, date_to);
    CREATE INDEX idx_post_memories_speaker ON post_memories(speaker_key);
    CREATE TABLE post_writings (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        category        TEXT    CHECK (category IS NULL OR category IN ('eser', 'mesaj', 'mektup', 'sosyal', 'belge', 'gorus', 'not', 'diger')),
        title           TEXT    CHECK (title IS NULL OR length(title) BETWEEN 1 AND 300),
        body            TEXT    CHECK (body IS NULL OR length(body) BETWEEN 1 AND 1000000),
        artifact_id     TEXT    UNIQUE REFERENCES artifacts(id) ON DELETE CASCADE,
        word_count      INTEGER NOT NULL DEFAULT 0 CHECK (word_count >= 0),
        session_id      TEXT    CHECK (session_id IS NULL OR (length(session_id) = 32 AND session_id NOT GLOB '*[^0-9a-f]*')),
        message_seq     INTEGER,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp', 'collective', 'auto', 'migration', 'owner')),
        actor           TEXT    NOT NULL CHECK (length(actor) BETWEEN 1 AND 40),
        owner_edited_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL)),
        CHECK ((body IS NULL) <> (artifact_id IS NULL)),
        CHECK (artifact_id IS NOT NULL OR category IS NOT NULL),
        CHECK (artifact_id IS NULL OR category IS NULL OR category <> 'not')
    );
    CREATE INDEX idx_post_writings_updated ON post_writings(updated_at);
    CREATE TABLE post_people (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        person_id       TEXT    REFERENCES people(id) ON DELETE SET NULL,
        name            TEXT    CHECK (name IS NULL OR length(name) BETWEEN 1 AND 120),
        relation        TEXT    CHECK (relation IS NULL OR length(relation) BETWEEN 1 AND 80),
        rol             TEXT    CHECK (rol IS NULL OR rol IN ('partner', 'ust', 'esit', 'alt')),
        yakinlik        TEXT    CHECK (yakinlik IS NULL OR yakinlik IN ('yakin', 'uzak', 'hasim')),
        title           TEXT    CHECK (title IS NULL OR length(title) BETWEEN 1 AND 120),
        organization    TEXT    CHECK (organization IS NULL OR length(organization) BETWEEN 1 AND 120),
        note            TEXT    CHECK (note IS NULL OR length(note) BETWEEN 1 AND 8000),
        session_id      TEXT    CHECK (session_id IS NULL OR (length(session_id) = 32 AND session_id NOT GLOB '*[^0-9a-f]*')),
        message_seq     INTEGER,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp', 'collective', 'auto', 'migration', 'owner')),
        actor           TEXT    NOT NULL CHECK (length(actor) BETWEEN 1 AND 40),
        owner_edited_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL)),
        CHECK (person_id IS NOT NULL OR name IS NOT NULL)
    );
    CREATE UNIQUE INDEX idx_post_people_override ON post_people(person_id, COALESCE(speaker_key, '')) WHERE person_id IS NOT NULL;
    CREATE TABLE post_anecdotes (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        date_spec       TEXT    NOT NULL CHECK (length(date_spec) BETWEEN 4 AND 24),
        date_from       TEXT    NOT NULL CHECK (length(date_from) = 10 AND date_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        date_to         TEXT    NOT NULL CHECK (length(date_to) = 10 AND date_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date_to >= date_from),
        body            TEXT    NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
        word_count      INTEGER NOT NULL DEFAULT 0 CHECK (word_count >= 0),
        teller_person_id TEXT   REFERENCES people(id) ON DELETE SET NULL,
        teller_post_id  TEXT    REFERENCES post_people(id) ON DELETE SET NULL,
        teller_name     TEXT    NOT NULL CHECK (length(teller_name) BETWEEN 1 AND 120),
        session_id      TEXT    CHECK (session_id IS NULL OR (length(session_id) = 32 AND session_id NOT GLOB '*[^0-9a-f]*')),
        message_seq     INTEGER,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp', 'collective', 'auto', 'migration', 'owner')),
        actor           TEXT    NOT NULL CHECK (length(actor) BETWEEN 1 AND 40),
        owner_edited_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    CREATE INDEX idx_post_anecdotes_teller ON post_anecdotes(teller_person_id);
    CREATE TABLE post_experiences (
        id              TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        occurred_on     TEXT    NOT NULL CHECK (length(occurred_on) = 10 AND occurred_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        start_time      TEXT    CHECK (start_time IS NULL OR (length(start_time) = 5 AND start_time GLOB '[0-2][0-9]:[0-5][0-9]')),
        title           TEXT    CHECK (title IS NULL OR length(title) BETWEEN 1 AND 200),
        summary         TEXT,
        summary_covered_seq INTEGER NOT NULL DEFAULT 0,
        captured_seq    INTEGER NOT NULL DEFAULT 0,
        message_count   INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
        word_count      INTEGER NOT NULL DEFAULT 0 CHECK (word_count >= 0),
        last_message_at INTEGER,
        session_id      TEXT    CHECK (session_id IS NULL OR (length(session_id) = 32 AND session_id NOT GLOB '*[^0-9a-f]*')),
        message_seq     INTEGER,
        speaker         TEXT    CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
        speaker_key     TEXT    CHECK (speaker_key IS NULL OR length(speaker_key) BETWEEN 1 AND 80),
        source          TEXT    NOT NULL CHECK (source IN ('chat', 'api', 'mcp', 'collective', 'auto', 'migration', 'owner')),
        actor           TEXT    NOT NULL CHECK (length(actor) BETWEEN 1 AND 40),
        owner_edited_at INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        CHECK ((speaker IS NULL) = (speaker_key IS NULL))
    );
    CREATE UNIQUE INDEX idx_post_experiences_session ON post_experiences(session_id) WHERE session_id IS NOT NULL;
    CREATE INDEX idx_post_experiences_when ON post_experiences(occurred_on);
    CREATE TABLE post_experience_segments (
        experience_id   TEXT    NOT NULL REFERENCES post_experiences(id) ON DELETE CASCADE,
        seq             INTEGER NOT NULL,
        at_ms           INTEGER NOT NULL,
        is_self         INTEGER NOT NULL CHECK (is_self IN (0, 1)),
        label           TEXT    NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
        text            TEXT    NOT NULL,
        PRIMARY KEY (experience_id, seq)
    );
    CREATE TABLE post_forgotten (
        record_key      TEXT    NOT NULL,
        summary         TEXT    NOT NULL,
        session_id      TEXT,
        speaker         TEXT,
        actor           TEXT    NOT NULL,
        forgotten_at    INTEGER NOT NULL
    );
    CREATE INDEX idx_post_forgotten_at ON post_forgotten(forgotten_at);
    CREATE TABLE post_text_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    CREATE TABLE post_people_index_state (
        record_key    TEXT    PRIMARY KEY NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        content_hash  TEXT    NOT NULL CHECK (length(content_hash) = 64),
        chunk_count   INTEGER NOT NULL CHECK (chunk_count >= 1),
        indexed_at    INTEGER NOT NULL
    );
    UPDATE settings SET value = replace(replace(replace(replace(replace(replace(value, '\"memory_search\"', '\"received_search\"'), '\"memory_list\"', '\"received_list\"'), '\"memory_read\"', '\"received_read\"'), '\"memory_store\"', '\"life_save\"'), '\"memory_update\"', '\"life_update\"'), '\"memory_delete\"', '\"life_forget\"') WHERE key = 'chat.tools';
    ",
),
(
    52,
    "
    CREATE TEMP TABLE caller_names (peer TEXT PRIMARY KEY, name TEXT NOT NULL);
    INSERT OR REPLACE INTO caller_names SELECT peer, trim(name) FROM collective_people WHERE trim(name) <> '';
    INSERT OR REPLACE INTO caller_names SELECT f, n FROM (SELECT CASE WHEN json_valid(content) THEN json_extract(content, '$.origin.from') END AS f, CASE WHEN json_valid(content) AND json_extract(content, '$.origin.kind') = 'collective' THEN trim(json_extract(content, '$.origin.name')) END AS n, created_at FROM chat_messages) WHERE f IS NOT NULL AND n IS NOT NULL AND n <> '' ORDER BY created_at;
    UPDATE post_memories SET speaker = (SELECT name FROM caller_names c WHERE c.peer = post_memories.speaker) WHERE length(speaker) = 32 AND speaker NOT GLOB '*[^0-9a-f]*' AND speaker IN (SELECT peer FROM caller_names);
    UPDATE post_writings SET speaker = (SELECT name FROM caller_names c WHERE c.peer = post_writings.speaker) WHERE length(speaker) = 32 AND speaker NOT GLOB '*[^0-9a-f]*' AND speaker IN (SELECT peer FROM caller_names);
    UPDATE post_anecdotes SET speaker = (SELECT name FROM caller_names c WHERE c.peer = post_anecdotes.speaker) WHERE length(speaker) = 32 AND speaker NOT GLOB '*[^0-9a-f]*' AND speaker IN (SELECT peer FROM caller_names);
    UPDATE post_people SET speaker = (SELECT name FROM caller_names c WHERE c.peer = post_people.speaker) WHERE length(speaker) = 32 AND speaker NOT GLOB '*[^0-9a-f]*' AND speaker IN (SELECT peer FROM caller_names);
    UPDATE post_experiences SET speaker = (SELECT name FROM caller_names c WHERE c.peer = post_experiences.speaker) WHERE length(speaker) = 32 AND speaker NOT GLOB '*[^0-9a-f]*' AND speaker IN (SELECT peer FROM caller_names);
    UPDATE post_forgotten SET speaker = (SELECT name FROM caller_names c WHERE c.peer = post_forgotten.speaker) WHERE length(speaker) = 32 AND speaker NOT GLOB '*[^0-9a-f]*' AND speaker IN (SELECT peer FROM caller_names);
    UPDATE post_anecdotes SET teller_name = (SELECT name FROM caller_names c WHERE c.peer = post_anecdotes.teller_name) WHERE length(teller_name) = 32 AND teller_name NOT GLOB '*[^0-9a-f]*' AND teller_name IN (SELECT peer FROM caller_names);
    UPDATE post_experience_segments SET label = (SELECT name FROM caller_names c WHERE c.peer = post_experience_segments.label) WHERE is_self = 0 AND length(label) = 32 AND label NOT GLOB '*[^0-9a-f]*' AND label IN (SELECT peer FROM caller_names);
    UPDATE post_experiences SET summary = replace(summary, speaker_key, (SELECT name FROM caller_names c WHERE c.peer = post_experiences.speaker_key)) WHERE summary IS NOT NULL AND owner_edited_at IS NULL AND length(speaker_key) = 32 AND speaker_key NOT GLOB '*[^0-9a-f]*' AND speaker_key IN (SELECT peer FROM caller_names);
    DROP TABLE caller_names;
    DELETE FROM post_text_index_state;
    DELETE FROM post_people_index_state;
    ",
),
(
    53,
    "
    ALTER TABLE chat_sessions ADD COLUMN speaker_person TEXT CHECK (speaker_person IS NULL OR (length(speaker_person) = 32 AND speaker_person NOT GLOB '*[^0-9a-f]*') OR (length(speaker_person) = 39 AND substr(speaker_person, 1, 7) = 'person:' AND substr(speaker_person, 8) NOT GLOB '*[^0-9a-f]*'));
    ",
),
(
    54,
    "
    ALTER TABLE writings ADD COLUMN style_channel TEXT CHECK (style_channel IS NULL OR style_channel IN ('chat', 'long'));
    ALTER TABLE writings ADD COLUMN style_target TEXT CHECK (style_target IS NULL OR style_target IN ('self', 'public', 'recipient'));
    ALTER TABLE writings ADD COLUMN style_by TEXT CHECK (style_by IS NULL OR style_by IN ('engrave', 'owner'));
    CREATE TABLE writing_recipients (
        writing_id  TEXT    NOT NULL REFERENCES writings(id) ON DELETE CASCADE,
        person_id   TEXT    NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        position    INTEGER NOT NULL CHECK (position >= 0),
        PRIMARY KEY (writing_id, person_id)
    );
    CREATE INDEX idx_writing_recipients_person ON writing_recipients(person_id);
    CREATE TABLE style_labels (
        record_key      TEXT    NOT NULL CHECK (length(record_key) BETWEEN 3 AND 64),
        ord             INTEGER NOT NULL CHECK (ord >= 0),
        hash            TEXT    NOT NULL CHECK (length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),
        form            TEXT,
        options         TEXT    CHECK (options IS NULL OR json_valid(options)),
        schema_version  INTEGER NOT NULL,
        model           TEXT    NOT NULL,
        created_at      INTEGER NOT NULL,
        PRIMARY KEY (record_key, ord)
    );
    CREATE INDEX idx_style_labels_hash ON style_labels(hash, schema_version);
    CREATE INDEX idx_style_labels_form ON style_labels(form);
    CREATE TABLE style_profiles (
        form    TEXT    NOT NULL,
        option  TEXT    NOT NULL,
        k       INTEGER NOT NULL CHECK (k >= 1),
        n       INTEGER NOT NULL CHECK (n >= k),
        rate    REAL    NOT NULL CHECK (rate > 0 AND rate <= 1),
        PRIMARY KEY (form, option)
    );
    ",
),
(
    55,
    "
    CREATE TABLE collective_offers (
        id                TEXT    PRIMARY KEY CHECK (length(id) = 32),
        conversation      TEXT    NOT NULL,
        owner             TEXT    NOT NULL,
        caller            TEXT    NOT NULL,
        specters          TEXT    NOT NULL,
        price_micro       INTEGER NOT NULL CHECK (price_micro >= 0),
        delivery_hours    INTEGER NOT NULL CHECK (delivery_hours >= 0),
        state             TEXT    NOT NULL,
        created_at        INTEGER NOT NULL,
        expires_at        INTEGER NOT NULL,
        accepted_at       INTEGER,
        deadline_at       INTEGER,
        closed_at         INTEGER,
        accept_message    TEXT,
        delivered_message TEXT,
        delivered_reply   TEXT,
        accepted_by       TEXT    CHECK (accepted_by IS NULL OR accepted_by IN ('human', 'agent')),
        declined_by       TEXT    CHECK (declined_by IS NULL OR declined_by IN ('human', 'agent')),
        spec              TEXT,
        reply             TEXT,
        session_id        TEXT,
        told              TEXT,
        updated_at        INTEGER NOT NULL
    );
    CREATE INDEX collective_offers_conversation ON collective_offers(conversation, created_at);
    CREATE INDEX collective_offers_live ON collective_offers(state) WHERE state IN ('open', 'accepted');
    ALTER TABLE collective_messages ADD COLUMN offer TEXT;
    DELETE FROM settings WHERE key = 'collective.paid_contact';
    ",
),
(
    56,
    "
    ALTER TABLE collective_offers ADD COLUMN cause TEXT;
    ALTER TABLE collective_offers ADD COLUMN chain TEXT;
    ALTER TABLE collective_offers ADD COLUMN delivery_message TEXT;
    ALTER TABLE collective_offers ADD COLUMN delivery_reply TEXT;
    ALTER TABLE collective_offers ADD COLUMN delivery_sent INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE agent_helper_runs ADD COLUMN chain TEXT;
    UPDATE collective_offers SET updated_at = 0;
    DELETE FROM settings WHERE key = 'collective.offers.since';
    ",
),
(
    57,
    "
    ALTER TABLE agent_helper_runs ADD COLUMN parent TEXT;
    ALTER TABLE agent_triggers ADD COLUMN key_id TEXT;
    CREATE TABLE agent_helper_messages (
        id          TEXT    PRIMARY KEY,
        run_id      TEXT    NOT NULL,
        idx         INTEGER NOT NULL,
        session_id  TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        text        TEXT    NOT NULL,
        created_at  INTEGER NOT NULL,
        delivered   INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX idx_agent_helper_messages_run ON agent_helper_messages(run_id, delivered);
    CREATE INDEX idx_agent_helper_messages_session ON agent_helper_messages(session_id, created_at);
    CREATE TABLE agent_proactive_runs (
        id           TEXT    PRIMARY KEY,
        started_at   INTEGER NOT NULL,
        finished_at  INTEGER,
        status       TEXT    NOT NULL CHECK (status IN ('running', 'spoke', 'silent', 'error')),
        error        TEXT,
        checks       TEXT    NOT NULL DEFAULT '[]'
    );
    CREATE INDEX idx_agent_proactive_runs_started ON agent_proactive_runs(started_at);
    ",
),
(
    58,
    "
    ALTER TABLE agent_helper_runs ADD COLUMN key_id TEXT;
    ALTER TABLE agent_helper_runs ADD COLUMN origin_source TEXT;
    ALTER TABLE agent_helper_runs ADD COLUMN parent_job TEXT;
    ALTER TABLE agent_helper_runs ADD COLUMN origin_metadata TEXT;
    ALTER TABLE agent_tasks ADD COLUMN key_id TEXT;
    ALTER TABLE agent_tasks ADD COLUMN origin_source TEXT;
    ALTER TABLE agent_tasks ADD COLUMN parent_job TEXT;
    ALTER TABLE agent_tasks ADD COLUMN origin_metadata TEXT;
    ALTER TABLE agent_triggers ADD COLUMN origin_source TEXT;
    ALTER TABLE agent_triggers ADD COLUMN parent_job TEXT;
    ALTER TABLE agent_triggers ADD COLUMN origin_metadata TEXT;
    ",
),
(
    59,
    "
    CREATE TABLE collective_deliveries (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT    NOT NULL,
        text       TEXT    NOT NULL,
        files      TEXT    NOT NULL DEFAULT '[]',
        origin     TEXT,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX idx_collective_deliveries_session ON collective_deliveries(session_id, id);
    ",
),
(
    60,
    "
    CREATE TABLE collective_rooms (
        id          TEXT    PRIMARY KEY CHECK (length(id) = 32),
        session_id  TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        kind        TEXT    NOT NULL CHECK (kind IN ('h2a', 'a2a')),
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX collective_rooms_session ON collective_rooms(session_id);
    CREATE TABLE collective_room_people (
        room         TEXT    NOT NULL REFERENCES collective_rooms(id) ON DELETE CASCADE,
        peer         TEXT    NOT NULL CHECK (length(peer) = 32),
        conversation TEXT    NOT NULL CHECK (length(conversation) = 32),
        specters     TEXT    NOT NULL,
        names        TEXT    NOT NULL DEFAULT '[]',
        price_micro  INTEGER NOT NULL DEFAULT 0,
        joined_at    INTEGER NOT NULL,
        removed_at   INTEGER,
        seen         INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (room, peer)
    );
    CREATE UNIQUE INDEX collective_room_people_conversation ON collective_room_people(conversation);
    CREATE TABLE collective_room_said (
        seq        INTEGER PRIMARY KEY AUTOINCREMENT,
        room       TEXT    NOT NULL REFERENCES collective_rooms(id) ON DELETE CASCADE,
        speaker    TEXT    NOT NULL,
        to_peers   TEXT    NOT NULL DEFAULT '[]',
        text       TEXT    NOT NULL,
        files      TEXT    NOT NULL DEFAULT '[]',
        kind       TEXT    NOT NULL DEFAULT 'said' CHECK (kind IN ('said', 'delivered')),
        message    TEXT,
        hidden     INTEGER NOT NULL DEFAULT 0,
        at         INTEGER NOT NULL
    );
    CREATE INDEX collective_room_said_room ON collective_room_said(room, seq);
    CREATE UNIQUE INDEX collective_room_said_message ON collective_room_said(message) WHERE message IS NOT NULL;
    CREATE TABLE collective_rooms_in (
        room       TEXT    NOT NULL CHECK (length(room) = 32),
        caller     TEXT    NOT NULL CHECK (length(caller) = 32),
        session_id TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        people     TEXT    NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (room, caller)
    );
    CREATE UNIQUE INDEX collective_rooms_in_session ON collective_rooms_in(session_id);
    ALTER TABLE collective_threads ADD COLUMN room TEXT;
    DROP INDEX collective_threads_session;
    CREATE UNIQUE INDEX collective_threads_session ON collective_threads(session_id) WHERE kind IN ('h2a', 'in') AND room IS NULL;
    CREATE INDEX collective_threads_room ON collective_threads(room) WHERE room IS NOT NULL;
    ",
),
(
    61,
    "
    CREATE TABLE collective_pane_backup (
        message_id TEXT    PRIMARY KEY,
        session_id TEXT    NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        content    TEXT    NOT NULL,
        at         INTEGER NOT NULL
    );
    ",
),
(
    62,
    "
    ALTER TABLE artifacts ADD COLUMN key_id TEXT;
    ",
),
(
    63,
    "
    ALTER TABLE songs ADD COLUMN recorded INTEGER CHECK (recorded IS NULL OR recorded IN (0, 1));
    ALTER TABLE songs ADD COLUMN lines TEXT;
    ",
),
(
    64,
    "
    ALTER TABLE collective_threads ADD COLUMN sent_by TEXT CHECK (sent_by IS NULL OR sent_by IN ('human', 'agent'));
    ",
),
];
#[cfg(test)]
pub fn migrations() -> &'static [(i64, &'static str)] {
    MIGRATIONS
}

pub fn latest_version() -> i64 {
    MIGRATIONS.last().map(|m| m.0).unwrap_or(0)
}

pub fn open(path: &Path) -> AppResult<Connection> {
    let conn = connect(path)?;
    refuse_newer(&conn, MIGRATIONS)?;
    guarded(path, conn, MIGRATIONS, upgrade)
}

pub fn before_update(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".before-update");
    PathBuf::from(name)
}

pub fn guarded(path: &Path, conn: Connection, migrations: &[(i64, &str)], upgrade: impl FnOnce(&Connection) -> AppResult<()>) -> AppResult<Connection> {
    check_steps(migrations)?;
    let fresh = user_version(&conn)? == 0 && !has_steps_table(&conn)?;
    if fresh || pending_steps(&conn, migrations)?.is_empty() {
        upgrade(&conn)?;
        return Ok(conn);
    }
    let snapshot = before_update(path);
    let _ = std::fs::remove_file(&snapshot);
    conn.execute("VACUUM INTO ?1", params![snapshot.to_string_lossy()])?;
    match upgrade(&conn) {
        Ok(()) => Ok(conn),
        Err(err) => {
            drop(conn);
            restore_before_update(path, &snapshot)?;
            Err(err)
        }
    }
}

fn restore_before_update(path: &Path, snapshot: &Path) -> AppResult<()> {
    let mut staged = path.as_os_str().to_os_string();
    staged.push(".restoring");
    let staged = PathBuf::from(staged);
    std::fs::copy(snapshot, &staged)?;
    for suffix in ["-wal", "-shm"] {
        let mut side = path.as_os_str().to_os_string();
        side.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(side));
    }
    std::fs::rename(&staged, path)?;
    Ok(())
}

pub fn upgrade(conn: &Connection) -> AppResult<()> {
    let before = user_version(conn)?;
    migrate(conn, MIGRATIONS)?;
    if before < crate::agent::person::BACKFILL_VERSION {
        crate::agent::person::backfill(conn)?;
    }
    if before < crate::collective::pane::BACKFILL_VERSION {
        crate::collective::pane::backfill(conn, crate::commands::now_ms())?;
    }
    Ok(())
}

pub fn connect(path: &Path) -> AppResult<Connection> {
    let conn = Connection::open(path)?;
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "trusted_schema", "OFF")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "FULL")?;
    Ok(conn)
}

fn user_version(conn: &Connection) -> AppResult<i64> {
    Ok(conn.pragma_query_value(None, "user_version", |row| row.get(0))?)
}

fn has_steps_table(conn: &Connection) -> AppResult<bool> {
    Ok(conn.query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_steps')", [], |row| row.get(0))?)
}

pub fn applied_steps(conn: &Connection) -> AppResult<BTreeSet<i64>> {
    let mut applied = BTreeSet::new();
    if has_steps_table(conn)? {
        let mut stmt = conn.prepare("SELECT version FROM schema_steps")?;
        for version in stmt.query_map([], |row| row.get::<_, i64>(0))? {
            applied.insert(version?);
        }
    }
    let recorded = applied.last().copied().unwrap_or(0);
    applied.extend(recorded + 1..=user_version(conn)?);
    Ok(applied)
}

fn check_steps(migrations: &[(i64, &str)]) -> AppResult<()> {
    if migrations.first().is_some_and(|m| m.0 < 1) || migrations.windows(2).any(|w| w[1].0 <= w[0].0) {
        return Err(AppError::Internal(crate::t!("core.db.migration_steps")));
    }
    Ok(())
}

fn pending_steps(conn: &Connection, migrations: &[(i64, &str)]) -> AppResult<Vec<i64>> {
    let applied = applied_steps(conn)?;
    Ok(migrations.iter().map(|m| m.0).filter(|v| !applied.contains(v)).collect())
}

pub fn is_newer(conn: &Connection, migrations: &[(i64, &str)]) -> AppResult<bool> {
    let known: BTreeSet<i64> = migrations.iter().map(|m| m.0).collect();
    Ok(applied_steps(conn)?.iter().any(|v| !known.contains(v)))
}

pub fn is_newer_data(conn: &Connection) -> AppResult<bool> {
    is_newer(conn, MIGRATIONS)
}

pub fn refuse_newer(conn: &Connection, migrations: &[(i64, &str)]) -> AppResult<()> {
    if is_newer(conn, migrations)? {
        return Err(AppError::Validation(crate::t!("core.db.newer_data")));
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Step {
    pub version: i64,
    pub late: bool,
}

pub fn migrate(conn: &Connection, migrations: &[(i64, &str)]) -> AppResult<Vec<Step>> {
    check_steps(migrations)?;
    if is_newer(conn, migrations)? {
        return Err(AppError::Validation(crate::t!("core.db.newer_data")));
    }
    let applied = applied_steps(conn)?;
    record_steps(conn, &applied)?;
    let mut highest = applied.last().copied().unwrap_or(0);
    let mut done = Vec::new();
    for (version, sql) in migrations {
        if applied.contains(version) {
            continue;
        }
        let rebuilds = sql.contains("DROP TABLE");
        if rebuilds {
            conn.pragma_update(None, "foreign_keys", "OFF")?;
        }
        let top = highest.max(*version);
        let applied = apply_migration(conn, *version, top, sql, rebuilds);
        if rebuilds {
            conn.pragma_update(None, "foreign_keys", "ON")?;
        }
        applied?;
        let step = Step { version: *version, late: *version < highest };
        crate::logs::line("migration_step", &[("version", step.version.into()), ("order", if step.late { "late" } else { "in_order" }.into())]);
        done.push(step);
        highest = top;
    }
    Ok(done)
}

fn record_steps(conn: &Connection, applied: &BTreeSet<i64>) -> AppResult<()> {
    if has_steps_table(conn)? {
        let recorded: i64 = conn.query_row("SELECT COUNT(*) FROM schema_steps", [], |row| row.get(0))?;
        if recorded as usize == applied.len() {
            return Ok(());
        }
    }
    let seed = || -> AppResult<()> {
        conn.execute_batch("CREATE TABLE IF NOT EXISTS schema_steps (version INTEGER PRIMARY KEY NOT NULL)")?;
        let mut stmt = conn.prepare("INSERT OR IGNORE INTO schema_steps (version) VALUES (?1)")?;
        for version in applied {
            stmt.execute(params![version])?;
        }
        Ok(())
    };
    conn.execute_batch("BEGIN;")?;
    match seed() {
        Ok(()) => Ok(conn.execute_batch("COMMIT;")?),
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(err)
        }
    }
}

fn apply_migration(conn: &Connection, version: i64, top: i64, sql: &str, check_keys: bool) -> AppResult<()> {
    let rollback = |err: AppError| {
        let _ = conn.execute_batch("ROLLBACK;");
        Err(err)
    };
    if let Err(err) = conn.execute_batch(&format!("BEGIN;\n{sql}\nINSERT INTO schema_steps (version) VALUES ({version});\nPRAGMA user_version = {top};")) {
        return rollback(err.into());
    }
    if check_keys {
        match conn.query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| r.get::<_, i64>(0)) {
            Ok(0) => {}
            Ok(_) => return rollback(AppError::Internal(crate::t!("core.db.migration_inconsistent"))),
            Err(err) => return rollback(err.into()),
        }
    }
    if let Err(err) = conn.execute_batch("COMMIT;") {
        return rollback(err.into());
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AnswerStatus {
    Recorded,
    Transcribed,
    Edited,
}

#[derive(Debug, Clone)]
pub struct AnswerRow {
    pub question_id: String,
    pub audio_file: Option<String>,
    pub duration_ms: i64,
    pub raw_text: Option<String>,
    pub edited_text: Option<String>,
    pub transcribed_at: Option<i64>,
    pub edited_at: Option<i64>,
    pub updated_at: i64,
    pub transcription_ms: Option<i64>,
    pub word_count: Option<i64>,
}

impl AnswerRow {
    pub fn status(&self) -> AnswerStatus {
        if self.edited_text.is_some() {
            AnswerStatus::Edited
        } else if self.raw_text.is_some() {
            AnswerStatus::Transcribed
        } else {
            AnswerStatus::Recorded
        }
    }
}

const ANSWER_COLUMNS: &str = "question_id, audio_file, duration_ms, raw_text, edited_text,
    transcribed_at, edited_at, created_at, updated_at, transcription_ms, word_count";

fn map_answer(row: &rusqlite::Row<'_>) -> rusqlite::Result<AnswerRow> {
    Ok(AnswerRow {
        question_id: row.get(0)?,
        audio_file: row.get(1)?,
        duration_ms: row.get(2)?,
        raw_text: row.get(3)?,
        edited_text: row.get(4)?,
        transcribed_at: row.get(5)?,
        edited_at: row.get(6)?,
        updated_at: row.get(8)?,
        transcription_ms: row.get(9)?,
        word_count: row.get(10)?,
    })
}

pub fn get_answer(conn: &Connection, question_id: &str) -> AppResult<Option<AnswerRow>> {
    let sql = format!("SELECT {ANSWER_COLUMNS} FROM answers WHERE question_id = ?1");
    Ok(conn.query_row(&sql, params![question_id], map_answer).optional()?)
}

pub fn list_answers(conn: &Connection) -> AppResult<Vec<AnswerRow>> {
    let sql = format!("SELECT {ANSWER_COLUMNS} FROM answers ORDER BY question_id");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], map_answer)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn upsert_recording(
    conn: &Connection,
    question_id: &str,
    audio_file: &str,
    duration_ms: i64,
    now_ms: i64,
) -> AppResult<Option<String>> {
    let previous = get_answer(conn, question_id)?.and_then(|row| row.audio_file);
    conn.execute(
        "INSERT INTO answers
           (question_id, audio_file, duration_ms, raw_text, edited_text,
            transcribed_at, edited_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, NULL, NULL, NULL, NULL, ?4, ?4)
         ON CONFLICT(question_id) DO UPDATE SET
           audio_file = excluded.audio_file,
           duration_ms = excluded.duration_ms,
           raw_text = CASE WHEN answers.audio_file IS NULL THEN answers.raw_text END,
           edited_text = CASE WHEN answers.audio_file IS NULL THEN answers.edited_text END,
           transcribed_at = CASE WHEN answers.audio_file IS NULL THEN answers.transcribed_at END,
           edited_at = CASE WHEN answers.audio_file IS NULL THEN answers.edited_at END,
           transcription_ms = CASE WHEN answers.audio_file IS NULL THEN answers.transcription_ms END,
           word_count = CASE WHEN answers.audio_file IS NULL THEN answers.word_count END,
           updated_at = excluded.updated_at",
        params![question_id, audio_file, duration_ms, now_ms],
    )?;
    Ok(previous)
}

pub fn set_manual_text(conn: &Connection, question_id: &str, text: &str, word_count: i64, now_ms: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO answers
           (question_id, audio_file, duration_ms, raw_text, word_count, created_at, updated_at)
         VALUES (?1, NULL, 0, ?2, ?3, ?4, ?4)
         ON CONFLICT(question_id) DO UPDATE SET
           raw_text = excluded.raw_text,
           edited_text = NULL,
           edited_at = NULL,
           transcribed_at = NULL,
           transcription_ms = NULL,
           word_count = excluded.word_count,
           updated_at = excluded.updated_at",
        params![question_id, text, word_count, now_ms],
    )?;
    Ok(())
}

pub struct Expected<'a> {
    pub audio_file: &'a str,
    pub raw_text: Option<&'a str>,
    pub edited_text: Option<&'a str>,
}

pub fn changed_during_transcription() -> String {
    crate::t!("core.db.changed_during_transcription")
}

pub fn set_transcript(
    conn: &Connection,
    question_id: &str,
    expected: &Expected<'_>,
    raw_text: &str,
    transcription_ms: i64,
    word_count: i64,
    now_ms: i64,
) -> AppResult<()> {
    let changed = conn.execute(
        "UPDATE answers SET raw_text = ?2, transcribed_at = ?3, edited_text = NULL,
           edited_at = NULL, transcription_ms = ?4, word_count = ?5, updated_at = ?3
         WHERE question_id = ?1 AND audio_file = ?6 AND raw_text IS ?7 AND edited_text IS ?8",
        params![
            question_id,
            raw_text,
            now_ms,
            transcription_ms,
            word_count,
            expected.audio_file,
            expected.raw_text,
            expected.edited_text
        ],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(changed_during_transcription()));
    }
    Ok(())
}

pub fn clear_audio(conn: &Connection, question_id: &str, now_ms: i64) -> AppResult<Option<String>> {
    let previous = get_answer(conn, question_id)?.and_then(|row| row.audio_file);
    conn.execute(
        "UPDATE answers SET audio_file = NULL, duration_ms = 0, transcription_ms = NULL, updated_at = ?2
         WHERE question_id = ?1 AND raw_text IS NOT NULL",
        params![question_id, now_ms],
    )?;
    Ok(previous)
}

pub fn list_audio_file_names(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT audio_file FROM answers WHERE audio_file IS NOT NULL
         UNION SELECT audio_file FROM memories WHERE audio_file IS NOT NULL
         UNION SELECT audio_file FROM anecdotes WHERE audio_file IS NOT NULL",
    )?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn set_edit(
    conn: &Connection,
    question_id: &str,
    edited_text: &str,
    now_ms: i64,
) -> AppResult<()> {
    let changed = conn.execute(
        "UPDATE answers SET edited_text = ?2, edited_at = ?3, updated_at = ?3
         WHERE question_id = ?1 AND raw_text IS NOT NULL",
        params![question_id, edited_text, now_ms],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(crate::t!("core.db.answer_needs_transcript")));
    }
    Ok(())
}


#[derive(Debug, Clone)]
pub struct MediaRow {
    pub id: String,
    pub kind: String,
    pub owner_kind: String,
    pub owner_key: String,
    pub file_name: String,
    pub original_name: String,
    pub mime: String,
    pub byte_size: i64,
    pub caption: Option<String>,
    pub position: i64,
    pub taken_on: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

pub struct MediaFile<'a> {
    pub id: &'a str,
    pub kind: &'a str,
    pub file_name: &'a str,
    pub original_name: &'a str,
    pub mime: &'a str,
    pub byte_size: i64,
    pub caption: Option<&'a str>,
    pub taken_on: Option<&'a str>,
}

const MEDIA_COLUMNS: &str = "id, kind, owner_kind, owner_key, file_name, original_name, mime, byte_size, caption, position, taken_on, created_at, updated_at";

fn map_media(row: &rusqlite::Row<'_>) -> rusqlite::Result<MediaRow> {
    Ok(MediaRow {
        id: row.get(0)?,
        kind: row.get(1)?,
        owner_kind: row.get(2)?,
        owner_key: row.get(3)?,
        file_name: row.get(4)?,
        original_name: row.get(5)?,
        mime: row.get(6)?,
        byte_size: row.get(7)?,
        caption: row.get(8)?,
        position: row.get(9)?,
        taken_on: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

pub fn list_media(conn: &Connection) -> AppResult<Vec<MediaRow>> {
    let mut stmt = conn.prepare(&format!("SELECT {MEDIA_COLUMNS} FROM media ORDER BY owner_kind, owner_key, position, created_at"))?;
    let rows = stmt.query_map([], map_media)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get_media(conn: &Connection, id: &str) -> AppResult<Option<MediaRow>> {
    Ok(conn.query_row(&format!("SELECT {MEDIA_COLUMNS} FROM media WHERE id = ?1"), params![id], map_media).optional()?)
}

pub fn media_count(conn: &Connection, owner_kind: &str, owner_key: &str, kind: &str) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM media WHERE owner_kind = ?1 AND owner_key = ?2 AND kind = ?3", params![owner_kind, owner_key, kind], |r| r.get(0))?)
}

pub fn atomically<T>(conn: &Connection, work: impl FnOnce() -> AppResult<T>) -> AppResult<T> {
    conn.execute_batch("SAVEPOINT atomic_change")?;
    let done = work();
    match done {
        Ok(_) => conn.execute_batch("RELEASE atomic_change")?,
        Err(_) => conn.execute_batch("ROLLBACK TO atomic_change; RELEASE atomic_change")?,
    }
    done
}

const MEDIA_OWNER_EXISTS: &str = "?3 = 'standalone'
             OR EXISTS (SELECT 1 FROM answers WHERE ?3 = 'answer' AND question_id = ?4)
             OR EXISTS (SELECT 1 FROM memories WHERE ?3 = 'memory' AND id = ?4)
             OR EXISTS (SELECT 1 FROM anecdotes WHERE ?3 = 'anecdote' AND id = ?4)
             OR EXISTS (SELECT 1 FROM writings WHERE ?3 = 'writing' AND id = ?4)
             OR EXISTS (SELECT 1 FROM experiences WHERE ?3 = 'experience' AND id = ?4)";

pub fn insert_media(conn: &Connection, file: &MediaFile<'_>, owner_kind: &str, owner_key: &str, max_per_owner: i64, now_ms: i64) -> AppResult<MediaRow> {
    let owner_key = if owner_kind == "standalone" { file.id } else { owner_key };
    let inserted = conn.execute(
        &format!(
            "INSERT INTO media (id, kind, owner_kind, owner_key, file_name, original_name, mime, byte_size, caption, position, taken_on, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
                COALESCE((SELECT MAX(position) FROM media WHERE owner_kind = ?3 AND owner_key = ?4), -1) + 1,
                ?10, ?11, ?11
         WHERE (?3 = 'standalone' OR (SELECT COUNT(*) FROM media WHERE owner_kind = ?3 AND owner_key = ?4 AND kind = ?2) < ?12)
           AND ({MEDIA_OWNER_EXISTS})"
        ),
        params![file.id, file.kind, owner_kind, owner_key, file.file_name, file.original_name, file.mime, file.byte_size, file.caption, file.taken_on, now_ms, max_per_owner],
    )?;
    if inserted == 0 {
        let exists: bool = conn.query_row(&format!("SELECT {MEDIA_OWNER_EXISTS}").replace("?3", "?1").replace("?4", "?2"), params![owner_kind, owner_key], |r| r.get(0))?;
        return Err(AppError::Validation(if exists { too_many_media(file.kind, max_per_owner) } else { crate::t!("core.media.owner_missing") }));
    }
    get_media(conn, file.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.media.unreadable")))
}

pub fn too_many_media(kind: &str, max: i64) -> String {
    if kind == "video" {
        crate::t!("core.media.too_many_video", max = max)
    } else {
        crate::t!("core.media.too_many_audio", max = max)
    }
}

pub fn update_media_caption(conn: &Connection, id: &str, caption: Option<&str>, now_ms: i64) -> AppResult<Option<MediaRow>> {
    conn.execute("UPDATE media SET caption = ?2, updated_at = ?3 WHERE id = ?1", params![id, caption, now_ms])?;
    get_media(conn, id)
}

pub fn update_media_date(conn: &Connection, id: &str, taken_on: Option<&str>, now_ms: i64) -> AppResult<Option<MediaRow>> {
    let Some(row) = get_media(conn, id)? else {
        return Ok(None);
    };
    if row.owner_kind != "standalone" {
        return Err(AppError::Validation(crate::t!("core.media.date_attached")));
    }
    conn.execute("UPDATE media SET taken_on = ?2, updated_at = ?3 WHERE id = ?1", params![id, taken_on, now_ms])?;
    get_media(conn, id)
}

pub fn delete_media(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    let file: Option<String> = conn.query_row("SELECT file_name FROM media WHERE id = ?1", params![id], |r| r.get(0)).optional()?;
    conn.execute("DELETE FROM media WHERE id = ?1", params![id])?;
    Ok(file)
}

pub fn delete_media_for_owner(conn: &Connection, owner_kind: &str, owner_key: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT file_name FROM media WHERE owner_kind = ?1 AND owner_key = ?2")?;
    let files: Vec<String> = stmt.query_map(params![owner_kind, owner_key], |r| r.get(0))?.collect::<Result<_, _>>()?;
    conn.execute("DELETE FROM media WHERE owner_kind = ?1 AND owner_key = ?2", params![owner_kind, owner_key])?;
    Ok(files)
}

pub fn list_media_file_names(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT file_name FROM media")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[derive(Debug, Clone)]
pub struct PhotoRow {
    pub id: String,
    pub owner_kind: String,
    pub owner_key: String,
    pub file_name: String,
    pub mime: String,
    pub byte_size: i64,
    pub caption: Option<String>,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub taken_on: Option<String>,
}

const PHOTO_COLUMNS: &str = "id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, created_at, updated_at, taken_on";

fn map_photo(row: &rusqlite::Row<'_>) -> rusqlite::Result<PhotoRow> {
    Ok(PhotoRow {
        id: row.get(0)?,
        owner_kind: row.get(1)?,
        owner_key: row.get(2)?,
        file_name: row.get(3)?,
        mime: row.get(4)?,
        byte_size: row.get(5)?,
        caption: row.get(6)?,
        position: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        taken_on: row.get(10)?,
    })
}

pub fn get_photo(conn: &Connection, id: &str) -> AppResult<Option<PhotoRow>> {
    let sql = format!("SELECT {PHOTO_COLUMNS} FROM photos WHERE id = ?1");
    Ok(conn.query_row(&sql, params![id], map_photo).optional()?)
}

pub fn list_photos(conn: &Connection) -> AppResult<Vec<PhotoRow>> {
    let sql = format!("SELECT {PHOTO_COLUMNS} FROM photos ORDER BY created_at DESC, position ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], map_photo)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn list_photo_file_names(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT file_name FROM photos")?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub struct PhotoFile<'a> {
    pub id: &'a str,
    pub file_name: &'a str,
    pub mime: &'a str,
    pub byte_size: i64,
}

pub fn insert_photo(conn: &Connection, file: &PhotoFile<'_>, owner_kind: &str, owner_key: &str, max_per_owner: i64, now_ms: i64) -> AppResult<PhotoRow> {
    let inserted = conn.execute(
        "INSERT INTO photos (id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, NULL,
                COALESCE((SELECT MAX(position) FROM photos WHERE owner_kind = ?2 AND owner_key = ?3), -1) + 1,
                ?7, ?7
         WHERE (SELECT COUNT(*) FROM photos WHERE owner_kind = ?2 AND owner_key = ?3) < ?8
           AND EXISTS (
             SELECT 1 FROM answers WHERE ?2 = 'answer' AND question_id = ?3
             UNION ALL
             SELECT 1 FROM memories WHERE ?2 = 'memory' AND id = ?3
             UNION ALL
             SELECT 1 FROM writings WHERE ?2 = 'writing' AND id = ?3
             UNION ALL
             SELECT 1 FROM experiences WHERE ?2 = 'experience' AND id = ?3
             UNION ALL
             SELECT 1 FROM anecdotes WHERE ?2 = 'anecdote' AND id = ?3
             UNION ALL
             SELECT 1 FROM people WHERE ?2 = 'person' AND id = ?3
           )",
        params![file.id, owner_kind, owner_key, file.file_name, file.mime, file.byte_size, now_ms, max_per_owner],
    )?;
    if inserted == 0 {
        return Err(AppError::Validation(crate::t!("core.db.too_many_photos", max = max_per_owner)));
    }
    get_photo(conn, file.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.db.photo_saved_unreadable")))
}

pub fn insert_standalone_photo(conn: &Connection, file: &PhotoFile<'_>, caption: Option<&str>, taken_on: Option<&str>, now_ms: i64) -> AppResult<PhotoRow> {
    conn.execute(
        "INSERT INTO photos (id, owner_kind, owner_key, file_name, mime, byte_size, caption, position, taken_on, created_at, updated_at)
         VALUES (?1, 'standalone', ?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, ?7)",
        params![file.id, file.file_name, file.mime, file.byte_size, caption, taken_on, now_ms],
    )?;
    get_photo(conn, file.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.db.photo_saved_unreadable")))
}

pub fn set_photo_taken_on(conn: &Connection, id: &str, taken_on: Option<&str>, now_ms: i64) -> AppResult<PhotoRow> {
    let changed = conn.execute(
        "UPDATE photos SET taken_on = ?2, updated_at = ?3 WHERE id = ?1 AND owner_kind = 'standalone'",
        params![id, taken_on, now_ms],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(crate::t!("core.db.only_photo_memory_dates")));
    }
    get_photo(conn, id)?.ok_or_else(|| AppError::Internal(crate::t!("core.db.date_saved_unreadable")))
}

pub fn set_photo_caption(conn: &Connection, id: &str, caption: Option<&str>, now_ms: i64) -> AppResult<PhotoRow> {
    let changed = conn.execute(
        "UPDATE photos SET caption = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, caption, now_ms],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(crate::t!("core.db.photo_not_found")));
    }
    get_photo(conn, id)?.ok_or_else(|| AppError::Internal(crate::t!("core.db.caption_saved_unreadable")))
}

pub fn delete_photo(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    let previous = get_photo(conn, id)?.map(|p| p.file_name);
    conn.execute("DELETE FROM photos WHERE id = ?1", params![id])?;
    Ok(previous)
}

pub fn delete_photos_for_owner(conn: &Connection, owner_kind: &str, owner_key: &str) -> AppResult<Vec<String>> {
    let files = {
        let mut stmt = conn.prepare("SELECT file_name FROM photos WHERE owner_kind = ?1 AND owner_key = ?2")?;
        let rows = stmt.query_map(params![owner_kind, owner_key], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    conn.execute(
        "DELETE FROM photos WHERE owner_kind = ?1 AND owner_key = ?2",
        params![owner_kind, owner_key],
    )?;
    Ok(files)
}

pub fn delete_answer(conn: &Connection, question_id: &str) -> AppResult<Option<String>> {
    let previous = get_answer(conn, question_id)?.and_then(|row| row.audio_file);
    conn.execute(
        "DELETE FROM answers WHERE question_id = ?1",
        params![question_id],
    )?;
    Ok(previous)
}

pub struct IndexedRecord {
    pub content_hash: String,
    pub chunk_count: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexState {
    Engram,
    Agent,
    People,
    Drawings,
    Songs,
    Media,
    AgentMedia,
    PostText,
    PostPeople,
}

impl IndexState {
    fn table(self) -> &'static str {
        match self {
            IndexState::Engram => "search_index_state",
            IndexState::Agent => "agent_index_state",
            IndexState::People => "people_index_state",
            IndexState::Drawings => "drawing_index_state",
            IndexState::Songs => "song_index_state",
            IndexState::Media => "media_index_state",
            IndexState::AgentMedia => "agent_media_index_state",
            IndexState::PostText => "post_text_index_state",
            IndexState::PostPeople => "post_people_index_state",
        }
    }

    fn image_prefix(self) -> &'static str {
        match self {
            IndexState::Engram => "photo:%",
            IndexState::Agent | IndexState::People => "image:%",
            IndexState::Drawings => "drawing:%",
            IndexState::Songs => "song:%",
            IndexState::Media | IndexState::AgentMedia => "segment:%",
            IndexState::PostText | IndexState::PostPeople => "\u{0}%",
        }
    }
}

pub fn load_index_state(conn: &Connection, state: IndexState) -> AppResult<std::collections::HashMap<String, IndexedRecord>> {
    let mut stmt = conn.prepare(&format!("SELECT record_key, content_hash, chunk_count FROM {}", state.table()))?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, IndexedRecord { content_hash: r.get(1)?, chunk_count: r.get(2)? })))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn record_indexed(conn: &Connection, state: IndexState, key: &str, hash: &str, chunks: i64, now_ms: i64) -> AppResult<()> {
    conn.execute(
        &format!(
            "INSERT INTO {} (record_key, content_hash, chunk_count, indexed_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(record_key) DO UPDATE SET content_hash = excluded.content_hash, chunk_count = excluded.chunk_count, indexed_at = excluded.indexed_at",
            state.table()
        ),
        params![key, hash, chunks, now_ms],
    )?;
    Ok(())
}

pub fn forget_indexed(conn: &Connection, state: IndexState, key: &str) -> AppResult<()> {
    conn.execute(&format!("DELETE FROM {} WHERE record_key = ?1", state.table()), params![key])?;
    Ok(())
}

pub fn clear_index_state(conn: &Connection, state: IndexState, images: bool) -> AppResult<()> {
    let op = if images { "LIKE" } else { "NOT LIKE" };
    conn.execute(&format!("DELETE FROM {} WHERE record_key {op} ?1", state.table()), params![state.image_prefix()])?;
    Ok(())
}

#[derive(Debug, Clone, Default)]
pub struct PhotoAi {
    pub embed_model: Option<String>,
    pub embedding: Option<Vec<u8>>,
    pub caption_model: Option<String>,
    pub ai_caption: Option<String>,
    pub caption_failures: i64,
    pub embed_failures: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AiTable {
    Photos,
    Agent,
    Drawings,
}

impl AiTable {
    fn name(self) -> &'static str {
        match self {
            AiTable::Photos => "photo_ai",
            AiTable::Agent => "agent_image_ai",
            AiTable::Drawings => "drawing_ai",
        }
    }
}

pub fn load_photo_ai(conn: &Connection, table: AiTable) -> AppResult<std::collections::HashMap<String, PhotoAi>> {
    let mut stmt = conn.prepare(&format!("SELECT photo_id, embed_model, embedding, caption_model, ai_caption, failures, embed_failures FROM {}", table.name()))?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            PhotoAi {
                embed_model: r.get(1)?,
                embedding: r.get(2)?,
                caption_model: r.get(3)?,
                ai_caption: r.get(4)?,
                caption_failures: r.get(5)?,
                embed_failures: r.get(6)?,
            },
        ))
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get_photo_caption(conn: &Connection, table: AiTable, photo_id: &str, model: &str) -> AppResult<Option<String>> {
    Ok(conn
        .query_row(&format!("SELECT ai_caption FROM {} WHERE photo_id = ?1 AND caption_model = ?2", table.name()), params![photo_id, model], |r| r.get(0))
        .optional()?
        .flatten())
}

pub fn save_photo_embedding(conn: &Connection, table: AiTable, photo_id: &str, model: &str, blob: &[u8], now_ms: i64) -> AppResult<()> {
    conn.execute(
        &format!(
            "INSERT INTO {} (photo_id, embed_model, embedding, embedded_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(photo_id) DO UPDATE SET embed_model = excluded.embed_model, embedding = excluded.embedding,
               embedded_at = excluded.embedded_at, embed_failures = 0",
            table.name()
        ),
        params![photo_id, model, blob, now_ms],
    )?;
    Ok(())
}

pub fn save_photo_caption(conn: &Connection, table: AiTable, photo_id: &str, model: &str, caption: &str, now_ms: i64) -> AppResult<()> {
    conn.execute(
        &format!(
            "INSERT INTO {} (photo_id, caption_model, ai_caption, captioned_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(photo_id) DO UPDATE SET caption_model = excluded.caption_model, ai_caption = excluded.ai_caption,
               captioned_at = excluded.captioned_at, failures = 0, last_error = NULL",
            table.name()
        ),
        params![photo_id, model, caption, now_ms],
    )?;
    Ok(())
}

pub fn record_caption_failure(conn: &Connection, table: AiTable, photo_id: &str, error: &str) -> AppResult<()> {
    conn.execute(
        &format!(
            "INSERT INTO {} (photo_id, failures, last_error) VALUES (?1, 1, ?2)
             ON CONFLICT(photo_id) DO UPDATE SET failures = failures + 1, last_error = excluded.last_error",
            table.name()
        ),
        params![photo_id, error],
    )?;
    Ok(())
}

pub fn record_embed_failure(conn: &Connection, table: AiTable, photo_id: &str, error: &str) -> AppResult<()> {
    conn.execute(
        &format!(
            "INSERT INTO {} (photo_id, embed_failures, last_error) VALUES (?1, 1, ?2)
             ON CONFLICT(photo_id) DO UPDATE SET embed_failures = embed_failures + 1, last_error = excluded.last_error",
            table.name()
        ),
        params![photo_id, error],
    )?;
    Ok(())
}

pub fn get_setting(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| r.get(0)).optional()?)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn delete_setting(conn: &Connection, key: &str) -> AppResult<()> {
    conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
    Ok(())
}


#[cfg(test)]
pub(crate) fn fingerprints(migrations: &[(i64, &str)]) -> Vec<(i64, u64)> {
    migrations
        .iter()
        .map(|(version, sql)| {
            let hash = sql.split_whitespace().collect::<Vec<_>>().join(" ").bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
            (*version, hash)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::memory;

    #[test]
    fn a_migration_that_already_ran_is_never_edited() {
        const APPLIED: &[(i64, u64)] = &[
            (1, 0x283dd7e7cf427479), (2, 0xdc1dfe282c40b4e8), (3, 0xa5ce3219ebc7fcd7), (4, 0x96ea1b67f3bd58fc), (5, 0xa3493dd8664caa7a), (6, 0x1924c68d94f97a2c), (7, 0xd8436aa3116132c7), (8, 0x10fdbed1ec23655e),
            (9, 0xf2e4e8a812f46c2f), (10, 0x8833c1ec37280c10), (11, 0xf215be10e0570144), (12, 0xfc2c143d2f34f19a), (13, 0xe2bba1bd0bc5d8a6), (14, 0xc14074ad546226a7), (15, 0xd8a2dc2048678c8a), (16, 0x54b3e5347c0be212),
            (17, 0x106b7b66447d402c), (18, 0x3eada20610933230), (19, 0x02c31f09905ec78a), (20, 0x64d5efb832056233), (21, 0x01c100653addf58f), (22, 0x9a7545101818446d), (23, 0x9b2c58ac995f12b0), (24, 0xa0eba94d6bb96a71),
            (25, 0xbf6916b1a94f083f), (26, 0xeacc7a0cabf1764a), (27, 0x8831ac0708f2499e), (28, 0xa0e85f0bf0da6637), (29, 0xac604fa044be29a0), (30, 0x5a04fd846a001934), (31, 0x4cc4e5b743f4a65b), (32, 0xb49b299370438319),
            (33, 0xfe90a23567ab1b39), (34, 0x48321dc0447656f5), (35, 0x7e5a63deb499965e), (36, 0x698589634a3c3bd4), (37, 0xb9a3653a26e6b030), (38, 0x6089ba7303e327a2), (39, 0x53a1e2e8a7fbc206), (40, 0x2e91bf772209a43c),
            (41, 0xdaaf7f90dcea9550), (42, 0xfbdedd67a64210eb), (43, 0x61e3feb674525f9d), (44, 0x596bc9b93c452b58),
            (45, 0xa1d69b273ffbbbb2), (46, 0x052dc5056f23d106), (47, 0xc3181c3f91cdaa50), (48, 0xaae153d359d3532c), (49, 0x337447d7eda77757), (50, 0xf327254803bcf0c5), (51, 0x4376064a05291e6c),
        ];
        let now = fingerprints(MIGRATIONS);
        assert!(now.len() >= APPLIED.len() && now.windows(2).all(|w| w[1].0 == w[0].0 + 1), "versions only grow, one at a time");
        assert_eq!(&now[..APPLIED.len()], APPLIED, "a profile that already ran this version never sees the edit; add a new migration and record it here");
    }

    fn snapshot_case(name: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("bs-before-update-{name}-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("blackshard.db");
        let conn = connect(&path).unwrap();
        migrate(&conn, &MIGRATIONS[..MIGRATIONS.len() - 1]).unwrap();
        conn.execute("INSERT INTO settings (key, value) VALUES ('kept', 'yes')", []).unwrap();
        (dir, path)
    }

    fn version_and_kept(path: &Path) -> (i64, Option<String>) {
        let conn = Connection::open(path).unwrap();
        let version = conn.pragma_query_value(None, "user_version", |row| row.get(0)).unwrap();
        let kept = conn.query_row("SELECT value FROM settings WHERE key = 'kept'", [], |row| row.get(0)).optional().unwrap();
        (version, kept)
    }

    #[test]
    fn an_update_keeps_the_profile_as_it_was_before_migrating() {
        let (dir, path) = snapshot_case("ok");
        let before = latest_version() - 1;
        let conn = guarded(&path, connect(&path).unwrap(), MIGRATIONS, upgrade).unwrap();
        drop(conn);
        assert_eq!(version_and_kept(&path), (latest_version(), Some("yes".into())));
        assert_eq!(version_and_kept(&before_update(&path)), (before, Some("yes".into())), "the snapshot is the profile before this update");
        let again = guarded(&path, connect(&path).unwrap(), MIGRATIONS, upgrade).unwrap();
        drop(again);
        assert_eq!(version_and_kept(&before_update(&path)).0, before, "an up-to-date profile keeps the last snapshot untouched");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failed_migration_puts_the_profile_back() {
        let (dir, path) = snapshot_case("fail");
        let before = latest_version() - 1;
        let failing = |conn: &Connection| -> AppResult<()> {
            migrate(conn, MIGRATIONS)?;
            conn.execute("DELETE FROM settings WHERE key = 'kept'", [])?;
            Err(AppError::Internal("broken".into()))
        };
        assert!(guarded(&path, connect(&path).unwrap(), MIGRATIONS, failing).is_err());
        assert_eq!(version_and_kept(&path), (before, Some("yes".into())), "the profile is exactly as it was before the update");
        let reopened = open(&path).unwrap();
        drop(reopened);
        assert_eq!(version_and_kept(&path), (latest_version(), Some("yes".into())));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_profile_has_no_snapshot() {
        let dir = std::env::temp_dir().join(format!("bs-before-update-new-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("blackshard.db");
        drop(open(&path).unwrap());
        assert!(!before_update(&path).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn memory_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn, MIGRATIONS).unwrap();
        conn
    }

    #[test]
    fn a_profile_from_any_older_version_upgrades_to_the_latest_schema() {
        let last = MIGRATIONS.len() - 1;
        for stop in [0, 20, 35, last - 6, last - 2, last] {
            let conn = Connection::open_in_memory().unwrap();
            conn.pragma_update(None, "foreign_keys", "ON").unwrap();
            migrate(&conn, &MIGRATIONS[..stop]).unwrap();
            migrate(&conn, MIGRATIONS).unwrap_or_else(|e| panic!("from version {stop}: {e}"));
            let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
            assert_eq!(version, latest_version());
            let broken: i64 = conn.query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| r.get(0)).unwrap();
            assert_eq!(broken, 0, "from version {stop}");
        }
        let conn = memory_db();
        migrate(&conn, MIGRATIONS).unwrap();
        assert!(refuse_newer(&conn, MIGRATIONS).is_ok() && refuse_newer(&conn, &MIGRATIONS[..MIGRATIONS.len() - 1]).is_err());
    }

    fn tables(conn: &Connection) -> Vec<String> {
        let mut stmt = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").unwrap();
        stmt.query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap()
    }

    fn steps(conn: &Connection) -> Vec<i64> {
        let mut stmt = conn.prepare("SELECT version FROM schema_steps ORDER BY version").unwrap();
        stmt.query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap()
    }

    const EARLY: &[(i64, &str)] = &[(1, "CREATE TABLE one (x INTEGER);"), (3, "CREATE TABLE three (x INTEGER);")];
    const LATER: &[(i64, &str)] = &[(1, "CREATE TABLE one (x INTEGER);"), (2, "CREATE TABLE two (x INTEGER);"), (3, "CREATE TABLE three (x INTEGER);")];

    #[test]
    fn a_lower_step_that_arrives_after_a_higher_one_still_runs() {
        let conn = Connection::open_in_memory().unwrap();
        let first = migrate(&conn, EARLY).unwrap();
        assert_eq!(first, [Step { version: 1, late: false }, Step { version: 3, late: false }]);
        let second = migrate(&conn, LATER).unwrap();
        assert_eq!(second, [Step { version: 2, late: true }], "the step that arrived late runs and is marked late");
        assert!(tables(&conn).contains(&"two".to_string()));
        assert_eq!(steps(&conn), [1, 2, 3]);
        assert_eq!(user_version(&conn).unwrap(), 3, "user_version stays the highest applied step for older builds");
        assert!(migrate(&conn, LATER).unwrap().is_empty(), "nothing runs twice");
    }

    #[test]
    fn twin_or_unordered_step_numbers_are_refused_before_any_write() {
        let conn = Connection::open_in_memory().unwrap();
        for list in [
            &[(1, "CREATE TABLE one (x INTEGER);"), (2, "CREATE TABLE a (x INTEGER);"), (2, "CREATE TABLE b (x INTEGER);")][..],
            &[(2, "CREATE TABLE a (x INTEGER);"), (1, "CREATE TABLE b (x INTEGER);")][..],
            &[(0, "CREATE TABLE a (x INTEGER);")][..],
        ] {
            let refused = migrate(&conn, list).unwrap_err().to_string();
            assert_eq!(refused, AppError::Internal(crate::t!("core.db.migration_steps")).to_string());
            assert!(tables(&conn).is_empty(), "nothing is written: {:?}", tables(&conn));
            assert_eq!(user_version(&conn).unwrap(), 0);
        }
        let dir = std::env::temp_dir().join(format!("bs-twin-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("t.db");
        let conn = connect(&path).unwrap();
        migrate(&conn, EARLY).unwrap();
        let twin = [(1, "CREATE TABLE one (x INTEGER);"), (3, "CREATE TABLE three (x INTEGER);"), (3, "CREATE TABLE again (x INTEGER);")];
        assert!(guarded(&path, conn, &twin, |c| migrate(c, &twin).map(drop)).is_err());
        assert!(!before_update(&path).exists(), "a refused list takes no backup");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_database_from_before_step_tracking_keeps_its_steps() {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let stop = MIGRATIONS.len() - 3;
        migrate(&conn, &MIGRATIONS[..stop]).unwrap();
        conn.execute_batch("DROP TABLE schema_steps").unwrap();
        assert_eq!(user_version(&conn).unwrap(), MIGRATIONS[stop - 1].0);
        let ran: Vec<i64> = migrate(&conn, MIGRATIONS).unwrap().into_iter().map(|s| s.version).collect();
        assert_eq!(ran, MIGRATIONS[stop..].iter().map(|m| m.0).collect::<Vec<_>>(), "only the steps above user_version run");
        assert_eq!(steps(&conn), MIGRATIONS.iter().map(|m| m.0).collect::<Vec<_>>());
        let old = Connection::open_in_memory().unwrap();
        migrate(&old, LATER).unwrap();
        old.execute_batch("DROP TABLE schema_steps; PRAGMA user_version = 3;").unwrap();
        assert!(migrate(&old, LATER).unwrap().is_empty());
        assert_eq!(steps(&old), [1, 2, 3], "the table is seeded once from user_version");
        old.execute_batch("CREATE TABLE four (x INTEGER); PRAGMA user_version = 4;").unwrap();
        let more: Vec<(i64, &str)> = LATER.iter().copied().chain([(4, "CREATE TABLE four (x INTEGER);"), (5, "CREATE TABLE five (x INTEGER);")]).collect();
        assert_eq!(migrate(&old, &more).unwrap(), [Step { version: 5, late: false }], "a step an older build applied by user_version is not run again");
        assert_eq!(steps(&old), [1, 2, 3, 4, 5]);
    }

    #[test]
    fn a_step_this_build_does_not_know_is_refused_as_newer_and_left_untouched() {
        let dir = std::env::temp_dir().join(format!("bs-unknown-step-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("blackshard.db");
        drop(open(&path).unwrap());
        let unknown = latest_version() + 7;
        Connection::open(&path).unwrap().execute("INSERT INTO schema_steps (version) VALUES (?1)", params![unknown]).unwrap();
        assert_eq!(version_and_kept(&path).0, latest_version(), "user_version alone does not show it");
        assert_eq!(open(&path).unwrap_err().to_string(), AppError::Validation(crate::t!("core.db.newer_data")).to_string());
        assert!(!before_update(&path).exists(), "no backup is taken of data this build refuses");
        let conn = Connection::open(&path).unwrap();
        assert!(is_newer_data(&conn).unwrap());
        assert_eq!(steps(&conn).last(), Some(&unknown));
        drop(conn);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_late_step_alone_still_takes_a_backup_and_a_failed_one_restores_it() {
        let dir = std::env::temp_dir().join(format!("bs-late-backup-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("t.db");
        let conn = connect(&path).unwrap();
        migrate(&conn, EARLY).unwrap();
        conn.execute("INSERT INTO one (x) VALUES (7)", []).unwrap();
        let conn = guarded(&path, conn, LATER, |c| migrate(c, LATER).map(drop)).unwrap();
        drop(conn);
        assert!(before_update(&path).exists(), "user_version was already the highest, yet the late step is guarded by a backup");
        let snap = Connection::open(before_update(&path)).unwrap();
        assert!(!tables(&snap).contains(&"two".to_string()));
        drop(snap);
        let broken: Vec<(i64, &str)> = LATER.iter().copied().chain([(4, "CREATE TABLE four (x INTEGER);")]).collect();
        let conn = connect(&path).unwrap();
        let failing = |c: &Connection| -> AppResult<()> {
            migrate(c, &broken)?;
            c.execute("DELETE FROM one", [])?;
            Err(AppError::Internal("broken".into()))
        };
        assert!(guarded(&path, conn, &broken, failing).is_err());
        let back = Connection::open(&path).unwrap();
        assert_eq!(steps(&back), [1, 2, 3]);
        assert_eq!(back.query_row("SELECT x FROM one", [], |r| r.get::<_, i64>(0)).unwrap(), 7);
        drop(back);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failing_migration_leaves_no_half_applied_change_behind() {
        let conn = memory_db();
        let next = latest_version() + 1;
        let broken: Vec<(i64, &str)> = MIGRATIONS.iter().copied().chain([(next, "CREATE TABLE half_done (x INTEGER); INSERT INTO no_such_table VALUES (1);")]).collect();
        assert!(migrate(&conn, &broken).is_err());
        let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(version, latest_version());
        assert!(conn.prepare("SELECT * FROM half_done").is_err(), "the half-made table is rolled back");
        let rebuild: Vec<(i64, &str)> = MIGRATIONS.iter().copied().chain([(next, "CREATE TABLE child (id INTEGER PRIMARY KEY, parent TEXT REFERENCES memories(id)); INSERT INTO child VALUES (1, 'missing'); DROP TABLE IF EXISTS nothing_here;")]).collect();
        assert!(migrate(&conn, &rebuild).is_err(), "a rebuild that breaks a link is refused");
        assert!(conn.prepare("SELECT * FROM child").is_err());
        let keys: i64 = conn.pragma_query_value(None, "foreign_keys", |r| r.get(0)).unwrap();
        assert_eq!(keys, 1, "links are checked again after a refused rebuild");
    }

    #[test]
    fn media_belong_to_existing_entries_respect_limits_and_leave_with_their_owner() {
        let conn = memory_db();
        fn file<'a>(id: &'a str, kind: &'a str) -> MediaFile<'a> {
            MediaFile { id, kind, file_name: id, original_name: "kayit.mp4", mime: "video/mp4", byte_size: 10, caption: Some("doğum günü"), taken_on: None }
        }
        let ids = ["a".repeat(32), "b".repeat(32), "c".repeat(32), "d".repeat(32)];
        assert!(insert_media(&conn, &file(&ids[0], "video"), "answer", "C01-001", 1, 1).is_err(), "the answer must exist");
        set_manual_text(&conn, "C01-001", "cevap", 1, 1).unwrap();
        let first = insert_media(&conn, &file(&ids[0], "video"), "answer", "C01-001", 1, 2).unwrap();
        assert_eq!((first.position, first.owner_key.as_str()), (0, "C01-001"));
        let refused = insert_media(&conn, &file(&ids[1], "video"), "answer", "C01-001", 1, 3).unwrap_err().to_string();
        assert!(refused.contains('1'), "the limit is named: {refused}");
        let audio = insert_media(&conn, &file(&ids[1], "audio"), "answer", "C01-001", 1, 3).unwrap();
        assert_eq!(audio.position, 1, "audio has its own limit and comes next");
        assert_eq!(media_count(&conn, "answer", "C01-001", "video").unwrap(), 1);
        let alone = insert_media(&conn, &file(&ids[2], "video"), "standalone", "ignored", 0, 4).unwrap();
        assert_eq!(alone.owner_key, ids[2], "a standalone item owns itself");
        assert!(update_media_date(&conn, &ids[0], Some("2020-01-01"), 5).is_err(), "an attached item takes its owner's date");
        assert_eq!(update_media_date(&conn, &ids[2], Some("2020-01-01"), 5).unwrap().unwrap().taken_on.as_deref(), Some("2020-01-01"));
        assert!(update_media_date(&conn, &ids[3], None, 5).unwrap().is_none());
        assert_eq!(update_media_caption(&conn, &ids[2], None, 6).unwrap().unwrap().caption, None);
        assert_eq!(list_media(&conn).unwrap().len(), 3);
        assert_eq!(delete_media_for_owner(&conn, "answer", "C01-001").unwrap().len(), 2);
        assert_eq!(delete_media(&conn, &ids[2]).unwrap(), Some(ids[2].clone()));
        assert_eq!(delete_media(&conn, &ids[2]).unwrap(), None);
        assert!(list_media_file_names(&conn).unwrap().is_empty());
    }

    #[test]
    fn photo_analysis_index_state_and_settings_keep_their_own_rows() {
        let conn = memory_db();
        let photo = "a".repeat(32);
        insert_standalone_photo(&conn, &PhotoFile { id: &photo, file_name: "a.jpg", mime: "image/jpeg", byte_size: 1 }, None, None, 1).unwrap();
        record_embed_failure(&conn, AiTable::Photos, &photo, "boom").unwrap();
        record_caption_failure(&conn, AiTable::Photos, &photo, "boom").unwrap();
        record_caption_failure(&conn, AiTable::Photos, &photo, "again").unwrap();
        let ai = load_photo_ai(&conn, AiTable::Photos).unwrap();
        assert_eq!((ai[&photo].embed_failures, ai[&photo].caption_failures), (1, 2));
        save_photo_embedding(&conn, AiTable::Photos, &photo, "clip", &[7u8; 3072], 5).unwrap();
        save_photo_caption(&conn, AiTable::Photos, &photo, "florence", "A beach.", 6).unwrap();
        let ai = load_photo_ai(&conn, AiTable::Photos).unwrap();
        assert_eq!((ai[&photo].embed_failures, ai[&photo].caption_failures, ai[&photo].embedding.clone()), (0, 0, Some(vec![7u8; 3072])), "a success clears the failures");
        assert_eq!(get_photo_caption(&conn, AiTable::Photos, &photo, "florence").unwrap().as_deref(), Some("A beach."));
        assert_eq!(get_photo_caption(&conn, AiTable::Photos, &photo, "other-model").unwrap(), None, "a caption from another model does not count");
        assert!(load_photo_ai(&conn, AiTable::Agent).unwrap().is_empty() && load_photo_ai(&conn, AiTable::Drawings).unwrap().is_empty());
        let hash = |c: char| c.to_string().repeat(64);
        record_indexed(&conn, IndexState::Engram, "answer:C01-001", &hash('1'), 2, 1).unwrap();
        record_indexed(&conn, IndexState::Engram, "photo:x", &hash('2'), 1, 1).unwrap();
        record_indexed(&conn, IndexState::Engram, "answer:C01-001", &hash('3'), 3, 2).unwrap();
        assert_eq!(load_index_state(&conn, IndexState::Engram).unwrap()["answer:C01-001"].content_hash, hash('3'));
        clear_index_state(&conn, IndexState::Engram, false).unwrap();
        assert_eq!(load_index_state(&conn, IndexState::Engram).unwrap().keys().collect::<Vec<_>>(), ["photo:x"], "clearing text keeps the photos");
        clear_index_state(&conn, IndexState::Engram, true).unwrap();
        assert!(load_index_state(&conn, IndexState::Engram).unwrap().is_empty());
        for state in [IndexState::Agent, IndexState::People, IndexState::Drawings, IndexState::Songs, IndexState::Media, IndexState::AgentMedia] {
            record_indexed(&conn, state, "key", &hash('4'), 1, 1).unwrap();
            forget_indexed(&conn, state, "key").unwrap();
            assert!(load_index_state(&conn, state).unwrap().is_empty());
        }
        assert_eq!(get_setting(&conn, "x").unwrap(), None);
        set_setting(&conn, "x", "1").unwrap();
        set_setting(&conn, "x", "2").unwrap();
        assert_eq!(get_setting(&conn, "x").unwrap().as_deref(), Some("2"));
        delete_setting(&conn, "x").unwrap();
        assert_eq!(get_setting(&conn, "x").unwrap(), None);
        let undone: AppResult<()> = atomically(&conn, || {
            set_setting(&conn, "y", "1")?;
            Err(AppError::Validation("no".into()))
        });
        assert!(undone.is_err() && get_setting(&conn, "y").unwrap().is_none(), "a failed change is undone whole");
        atomically(&conn, || set_setting(&conn, "y", "1")).unwrap();
        assert_eq!(get_setting(&conn, "y").unwrap().as_deref(), Some("1"));
    }

    fn temp_db() -> (Connection, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("bs-db-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        (open(&dir.join("t.db")).unwrap(), dir)
    }

    mod integration {
        use super::*;

        #[test]
        fn data_saved_by_a_newer_app_is_never_opened() {
            let dir = std::env::temp_dir().join(format!("bs-newer-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let (user, registry) = (dir.join("blackshard.db"), dir.join("profiles.db"));
            assert!(!crate::profiles::newer_than_app(&registry), "a missing registry is not newer");
            for path in [&user, &registry] {
                Connection::open(path).unwrap().pragma_update(None, "user_version", 9_999).unwrap();
            }
            assert!(open(&user).is_err());
            assert!(crate::profiles::newer_than_app(&registry) && crate::profiles::open(&registry).is_err());
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[test]
        fn a_face_clone_from_the_profile_photo_is_stored_and_an_older_clone_survives_the_upgrade() {
            let dir = std::env::temp_dir().join(format!("bs-db-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let conn = connect(&dir.join("t.db")).unwrap();
            let before = MIGRATIONS.iter().position(|m| m.0 == 26).unwrap();
            migrate(&conn, &MIGRATIONS[..before]).unwrap();
            crate::face::set_clone(&conn, &crate::face::CloneRow { source_kind: "camera".into(), generation_ms: 61_000, created_at: 7 }).unwrap();
            assert!(crate::face::set_clone(&conn, &crate::face::CloneRow { source_kind: "profile".into(), generation_ms: 1, created_at: 8 }).is_err());
            migrate(&conn, MIGRATIONS).unwrap();
            let kept = crate::face::get_clone(&conn).unwrap().unwrap();
            assert_eq!((kept.source_kind.as_str(), kept.generation_ms, kept.created_at), ("camera", 61_000, 7));
            crate::face::set_clone(&conn, &crate::face::CloneRow { source_kind: "profile".into(), generation_ms: 58_000, created_at: 9 }).unwrap();
            assert_eq!(crate::face::get_clone(&conn).unwrap().map(|r| r.source_kind), Some("profile".into()));
            assert!(crate::face::set_clone(&conn, &crate::face::CloneRow { source_kind: "elsewhere".into(), generation_ms: 1, created_at: 10 }).is_err());
            drop(conn);
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[test]
        fn text_and_audio_lifecycle() {
            let (conn, dir) = temp_db();
            set_manual_text(&conn, "C01-001", "elle yazdım", 2, 1).unwrap();
            let row = get_answer(&conn, "C01-001").unwrap().unwrap();
            assert_eq!(row.status(), AnswerStatus::Transcribed);
            assert!(row.audio_file.is_none());

            upsert_recording(&conn, "C01-001", "a.wav", 1000, 2).unwrap();
            let row = get_answer(&conn, "C01-001").unwrap().unwrap();
            assert_eq!(row.raw_text.as_deref(), Some("elle yazdım"), "ses eklenince elle yazılan metin korunmalı");
            assert_eq!(row.audio_file.as_deref(), Some("a.wav"));

            let stale = Expected { audio_file: "b.wav", raw_text: Some("elle yazdım"), edited_text: None };
            assert!(set_transcript(&conn, "C01-001", &stale, "yanlış", 1, 1, 3).is_err());
            let current = Expected { audio_file: "a.wav", raw_text: Some("elle yazdım"), edited_text: None };
            set_transcript(&conn, "C01-001", &current, "sesten", 1, 1, 3).unwrap();
            assert_eq!(get_answer(&conn, "C01-001").unwrap().unwrap().raw_text.as_deref(), Some("sesten"));

            upsert_recording(&conn, "C01-001", "c.wav", 1000, 4).unwrap();
            let row = get_answer(&conn, "C01-001").unwrap().unwrap();
            assert!(row.raw_text.is_none(), "var olan sesin yerine kayıt metni temizlemeli");
            assert_eq!(row.status(), AnswerStatus::Recorded);

            set_manual_text(&conn, "C01-002", "metin", 1, 5).unwrap();
            upsert_recording(&conn, "C01-002", "d.wav", 1000, 6).unwrap();
            assert_eq!(clear_audio(&conn, "C01-002", 7).unwrap().as_deref(), Some("d.wav"));
            let row = get_answer(&conn, "C01-002").unwrap().unwrap();
            assert!(row.audio_file.is_none());
            assert_eq!(row.raw_text.as_deref(), Some("metin"));

            let ids: Vec<String> = ["a", "b", "c", "d"].iter().map(|c| c.repeat(32)).collect();
            let file = |i: usize, name: &'static str| PhotoFile { id: &ids[i], file_name: name, mime: "image/jpeg", byte_size: 10 };
            assert!(insert_photo(&conn, &file(0, "x.jpg"), "answer", "C09-999", 5, 8).is_err());
            assert!(insert_photo(&conn, &file(1, "y.jpg"), "answer", "C01-002", 5, 8).is_ok());

            let memory_id = "e".repeat(32);
            let when = memory::resolve("2020-05", Some("1990-01-01")).unwrap();
            memory::set_manual_text(&conn, crate::memory::Book::Memories, &memory_id, &when, "anı", 1, 9).unwrap();
            assert!(insert_photo(&conn, &file(2, "z.jpg"), "memory", "2020-05", 5, 9).is_err());
            assert!(insert_photo(&conn, &file(2, "z.jpg"), "memory", &memory_id, 5, 9).is_ok());
            let standalone = insert_standalone_photo(&conn, &file(3, "s.jpg"), Some("Deniz"), Some("2019-07-01"), 10).unwrap();
            assert_eq!(standalone.owner_kind, "standalone");
            assert_eq!(standalone.owner_key, "d".repeat(32));
            assert_eq!(standalone.taken_on.as_deref(), Some("2019-07-01"));
            assert_eq!(set_photo_taken_on(&conn, &"d".repeat(32), None, 11).unwrap().taken_on, None);
            assert!(set_photo_taken_on(&conn, &"c".repeat(32), Some("2020-01-01"), 12).is_err());

            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }

        #[test]
        fn day_keyed_memories_move_to_ids_with_their_links() {
            let dir = std::env::temp_dir().join(format!("bs-db-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let conn = connect(&dir.join("t.db")).unwrap();
            let before: Vec<(i64, &str)> = MIGRATIONS.iter().copied().filter(|m| m.0 <= 20).collect();
            migrate(&conn, &before).unwrap();
            conn.execute_batch(
                "INSERT INTO memories (memory_date, audio_file, duration_ms, raw_text, created_at, updated_at) VALUES ('2015-03-12', 'm.wav', 5, 'deniz', 1, 2);
             INSERT INTO memories (memory_date, audio_file, duration_ms, raw_text, created_at, updated_at) VALUES ('2016-01-01', NULL, 0, 'yılbaşı', 3, 4);
             INSERT INTO photos (id, owner_kind, owner_key, file_name, mime, byte_size, position, created_at, updated_at)
               VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'memory', '2015-03-12', 'a.jpg', 'image/jpeg', 1, 0, 1, 1),
                      ('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'memory', '1999-09-09', 'b.jpg', 'image/jpeg', 1, 0, 1, 1);
             INSERT INTO voice_clone (id, reference_text, duration_ms, source_kind, source_key, created_at) VALUES (1, 'ses', 10, 'memory', '2015-03-12', 1);",
            )
            .unwrap();
            migrate(&conn, MIGRATIONS).unwrap();
            let rows = memory::list_entries(&conn, crate::memory::Book::Memories).unwrap();
            assert_eq!(rows.len(), 2);
            let first = rows.iter().find(|m| m.date_spec == "2015-03-12").unwrap();
            assert_eq!((first.date_from.as_str(), first.date_to.as_str(), first.raw_text.as_deref()), ("2015-03-12", "2015-03-12", Some("deniz")));
            assert!(crate::profiles::is_valid_id(&first.id));
            let owners: Vec<String> = list_photos(&conn).unwrap().into_iter().map(|p| p.owner_key).collect();
            assert_eq!(owners, vec![first.id.clone()], "fotoğraf yeni kimliğe bağlanmalı, sahipsiz olan düşmeli");
            let source: Option<String> = conn.query_row("SELECT source_key FROM voice_clone", [], |r| r.get(0)).unwrap();
            assert_eq!(source.as_deref(), Some(first.id.as_str()));
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}
