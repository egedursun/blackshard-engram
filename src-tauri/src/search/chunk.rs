use std::sync::LazyLock;

use text_splitter::{ChunkConfig, TextSplitter};
use tiktoken_rs::CoreBPE;

pub const CHUNK_TOKENS: usize = 500;

static BPE: LazyLock<CoreBPE> = LazyLock::new(|| tiktoken_rs::o200k_base().expect("o200k_base tokenizer"));

static SPLITTER: LazyLock<TextSplitter<&'static CoreBPE>> = LazyLock::new(|| {
    let config = ChunkConfig::new(CHUNK_TOKENS).with_sizer(&*BPE).with_trim(true);
    TextSplitter::new(config)
});

pub struct Chunk {
    pub text: String,
    pub tokens: usize,
}

pub fn token_count(text: &str) -> usize {
    BPE.encode_ordinary(text).len()
}

pub fn token_prefix(text: &str, budget: usize) -> usize {
    let ids = BPE.encode_ordinary(text);
    if ids.len() <= budget {
        return text.len();
    }
    let mut end = BPE.decode_bytes(&ids[..budget]).map(|b| b.len()).unwrap_or(0).min(text.len());
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    end
}

pub fn split_indexed(text: &str) -> Vec<(usize, Chunk)> {
    let mut out = Vec::new();
    let mut byte_at = 0usize;
    let mut char_at = 0usize;
    for (byte, piece) in SPLITTER.chunk_indices(text) {
        if piece.trim().is_empty() || byte < byte_at {
            continue;
        }
        char_at += text[byte_at..byte].chars().count();
        byte_at = byte;
        out.push((char_at, Chunk { text: piece.to_string(), tokens: token_count(piece) }));
    }
    out
}

pub fn split(text: &str) -> Vec<Chunk> {
    let text = text.trim();
    if text.is_empty() {
        return Vec::new();
    }
    SPLITTER
        .chunks(text)
        .filter(|c| !c.trim().is_empty())
        .map(|c| Chunk { text: c.to_string(), tokens: token_count(c) })
        .collect()
}
