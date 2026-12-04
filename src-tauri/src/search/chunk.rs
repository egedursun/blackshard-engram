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
