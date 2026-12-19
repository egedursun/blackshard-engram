use std::panic::{self, AssertUnwindSafe};

use serde::Serialize;

use crate::error::{AppError, AppResult};

pub const MAX_IMPORT_BYTES: usize = 50 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceKind {
    Text,
    Code,
    Document,
}


#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Extracted {
    pub text: String,
    pub kind: SourceKind,
    pub format: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatGroup {
    pub label: String,
    pub extensions: Vec<&'static str>,
}

const CODE: &[(&str, &str)] = &[
    ("rs", "Rust"), ("py", "Python"), ("pyw", "Python"), ("js", "JavaScript"), ("mjs", "JavaScript"), ("cjs", "JavaScript"),
    ("jsx", "JavaScript (JSX)"), ("ts", "TypeScript"), ("mts", "TypeScript"), ("cts", "TypeScript"), ("tsx", "TypeScript (TSX)"),
    ("java", "Java"), ("kt", "Kotlin"), ("kts", "Kotlin"), ("swift", "Swift"), ("go", "Go"), ("c", "C"), ("h", "C"),
    ("cpp", "C++"), ("cc", "C++"), ("cxx", "C++"), ("hpp", "C++"), ("hh", "C++"), ("hxx", "C++"), ("cs", "C#"), ("fs", "F#"),
    ("fsx", "F#"), ("vb", "Visual Basic"), ("rb", "Ruby"), ("php", "PHP"), ("pl", "Perl"), ("pm", "Perl"), ("lua", "Lua"),
    ("r", "R"), ("jl", "Julia"), ("scala", "Scala"), ("sc", "Scala"), ("dart", "Dart"), ("m", "Objective-C"), ("mm", "Objective-C++"),
    ("sh", "Shell"), ("bash", "Bash"), ("zsh", "Zsh"), ("fish", "Fish"), ("ps1", "PowerShell"), ("psm1", "PowerShell"),
    ("bat", "Batch"), ("cmd", "Batch"), ("sql", "SQL"), ("hs", "Haskell"), ("lhs", "Haskell"), ("elm", "Elm"), ("ex", "Elixir"),
    ("exs", "Elixir"), ("erl", "Erlang"), ("hrl", "Erlang"), ("clj", "Clojure"), ("cljs", "ClojureScript"), ("edn", "Clojure"),
    ("ml", "OCaml"), ("mli", "OCaml"), ("nim", "Nim"), ("zig", "Zig"), ("sol", "Solidity"), ("vue", "Vue"), ("svelte", "Svelte"),
    ("astro", "Astro"), ("css", "CSS"), ("scss", "SCSS"), ("sass", "Sass"), ("less", "Less"), ("graphql", "GraphQL"),
    ("gql", "GraphQL"), ("proto", "Protocol Buffers"), ("asm", "Assembly"), ("s", "Assembly"), ("groovy", "Groovy"),
    ("gradle", "Gradle"), ("cmake", "CMake"), ("mk", "Makefile"), ("tf", "Terraform"), ("hcl", "HCL"), ("nix", "Nix"),
    ("lisp", "Lisp"), ("el", "Emacs Lisp"), ("scm", "Scheme"), ("rkt", "Racket"), ("pas", "Pascal"), ("f90", "Fortran"),
    ("f95", "Fortran"), ("f", "Fortran"), ("cob", "COBOL"), ("adb", "Ada"), ("ads", "Ada"), ("d", "D"), ("cr", "Crystal"),
    ("vhd", "VHDL"), ("vhdl", "VHDL"), ("sv", "SystemVerilog"), ("wat", "WebAssembly"), ("glsl", "GLSL"), ("vert", "GLSL"),
    ("frag", "GLSL"), ("hlsl", "HLSL"), ("metal", "Metal"), ("cu", "CUDA"), ("json", "JSON"), ("jsonc", "JSON"), ("json5", "JSON5"),
    ("yaml", "YAML"), ("yml", "YAML"), ("toml", "TOML"), ("ini", "INI"), ("cfg", "core.extract.format.config"), ("conf", "core.extract.format.config"),
    ("properties", "Properties"), ("dockerfile", "Dockerfile"), ("gd", "GDScript"), ("ahk", "AutoHotkey"), ("applescript", "AppleScript"),
    ("html", "HTML"), ("htm", "HTML"), ("xhtml", "XHTML"), ("xht", "XHTML"), ("xml", "XML"), ("xsl", "XSLT"), ("xslt", "XSLT"),
    ("docbook", "DocBook"), ("dbk", "DocBook"), ("jats", "JATS"), ("nxml", "JATS"), ("opml", "OPML"),
];

const CODE_FILE_NAMES: &[(&str, &str)] = &[
    ("dockerfile", "Dockerfile"),
    ("makefile", "Makefile"),
    ("gnumakefile", "Makefile"),
    ("cmakelists.txt", "CMake"),
    ("gemfile", "Ruby"),
    ("rakefile", "Ruby"),
    ("podfile", "Ruby"),
    ("vagrantfile", "Ruby"),
    ("justfile", "Just"),
    ("procfile", "Procfile"),
];

const TEXT: &[(&str, &str)] = &[
    ("txt", "core.extract.format.plain_text"), ("text", "core.extract.format.plain_text"), ("log", "core.extract.format.plain_text"), ("md", "Markdown"), ("markdown", "Markdown"),
    ("commonmark", "Markdown"), ("mdx", "MDX"), ("rmd", "R Markdown"), ("qmd", "Quarto"), ("rst", "reStructuredText"),
    ("adoc", "AsciiDoc"), ("asciidoc", "AsciiDoc"), ("org", "Org"), ("tex", "LaTeX"), ("latex", "LaTeX"), ("typ", "Typst"),
    ("typst", "Typst"), ("dj", "Djot"), ("djot", "Djot"), ("csv", "core.extract.format.csv"), ("tsv", "core.extract.format.tsv"), ("vtt", "core.extract.format.subtitles"),
    ("srt", "core.extract.format.subtitles"), ("bib", "BibTeX"),
];

const DOCUMENTS: &[(&str, &str)] = &[
    ("doc", "core.extract.format.word"), ("docx", "core.extract.format.word"), ("docm", "core.extract.format.word"), ("dot", "core.extract.format.word_template"), ("dotx", "core.extract.format.word_template"),
    ("dotm", "core.extract.format.word_template"), ("odt", "core.extract.format.odt"), ("rtf", "core.extract.format.rtf"), ("pages", "core.extract.format.pages"),
    ("wpd", "core.extract.format.wordperfect"), ("wp", "core.extract.format.wordperfect"), ("wp5", "core.extract.format.wordperfect"), ("wp6", "core.extract.format.wordperfect"),
    ("hwp", "core.extract.format.hwp"), ("hwpx", "core.extract.format.hwp"), ("epub", "core.extract.format.epub"), ("fb2", "core.extract.format.fb2"),
    ("pdf", "core.extract.format.pdf"), ("xls", "core.extract.format.excel"), ("xlsx", "core.extract.format.excel"), ("xlsm", "core.extract.format.excel"), ("xlsb", "core.extract.format.excel"),
    ("xlt", "core.extract.format.excel_template"), ("xltx", "core.extract.format.excel_template"), ("xltm", "core.extract.format.excel_template"), ("ods", "core.extract.format.ods"),
    ("numbers", "core.extract.format.numbers"), ("ppt", "core.extract.format.powerpoint"), ("pptx", "core.extract.format.powerpoint"), ("pptm", "core.extract.format.powerpoint"),
    ("pps", "core.extract.format.powerpoint"), ("ppsx", "core.extract.format.powerpoint"), ("pot", "core.extract.format.powerpoint_template"), ("potx", "core.extract.format.powerpoint_template"),
    ("potm", "core.extract.format.powerpoint_template"), ("odp", "core.extract.format.odp"), ("key", "core.extract.format.keynote"), ("eml", "core.extract.format.email"),
    ("msg", "core.extract.format.outlook"), ("ipynb", "core.extract.format.jupyter"),
];

const DOCUMENT_GROUPS: &[(&str, &[&str])] = &[
    ("core.extract.group.documents", &["doc", "docx", "docm", "dot", "dotx", "dotm", "odt", "rtf", "pages", "wpd", "wp", "wp5", "wp6", "hwp", "hwpx", "pdf"]),
    ("core.extract.group.ebooks", &["epub", "fb2"]),
    ("core.extract.group.spreadsheets", &["xls", "xlsx", "xlsm", "xlsb", "xlt", "xltx", "xltm", "ods", "numbers", "csv", "tsv"]),
    ("core.extract.group.presentations", &["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "potm", "odp", "key"]),
    ("core.extract.group.email", &["eml", "msg"]),
    ("core.extract.group.notebooks", &["ipynb"]),
    (
        "core.extract.group.text",
        &["txt", "text", "log", "md", "markdown", "commonmark", "mdx", "rmd", "qmd", "rst", "adoc", "asciidoc", "org", "tex", "latex", "typ", "typst", "dj", "djot", "vtt", "srt", "bib"],
    ),
];

fn label(value: &str) -> String {
    if value.starts_with("core.") {
        crate::i18n::t(value)
    } else {
        value.to_string()
    }
}

fn lookup(table: &'static [(&'static str, &'static str)], key: &str) -> Option<String> {
    table.iter().find(|(k, _)| *k == key).map(|(_, v)| label(v))
}

pub fn supported_formats() -> Vec<FormatGroup> {
    let mut groups: Vec<FormatGroup> = DOCUMENT_GROUPS
        .iter()
        .map(|(key, exts)| FormatGroup { label: label(key), extensions: exts.to_vec() })
        .collect();
    let mut code: Vec<&'static str> = CODE.iter().map(|(ext, _)| *ext).collect();
    code.sort_unstable();
    code.dedup();
    groups.push(FormatGroup { label: crate::t!("core.extract.group.code"), extensions: code });
    groups
}

fn extension(file_name: &str) -> String {
    let base = file_name.rsplit(['/', '\\']).next().unwrap_or(file_name);
    match base.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => ext.to_lowercase(),
        _ => String::new(),
    }
}

pub fn kind_of(file_name: &str) -> Option<SourceKind> {
    classify(file_name).map(|(kind, _)| kind)
}

pub fn extension_of(file_name: &str) -> String {
    extension(file_name)
}

fn classify(file_name: &str) -> Option<(SourceKind, String)> {
    let base = file_name.rsplit(['/', '\\']).next().unwrap_or(file_name).to_lowercase();
    if let Some(label) = lookup(CODE_FILE_NAMES, &base) {
        return Some((SourceKind::Code, label));
    }
    let ext = extension(file_name);
    if let Some(label) = lookup(CODE, &ext) {
        return Some((SourceKind::Code, label));
    }
    if let Some(label) = lookup(TEXT, &ext) {
        return Some((SourceKind::Text, label));
    }
    lookup(DOCUMENTS, &ext).map(|label| (SourceKind::Document, label))
}

pub fn decode_text(bytes: &[u8]) -> AppResult<String> {
    let text = if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        String::from_utf8_lossy(rest).into_owned()
    } else if bytes.starts_with(&[0xFF, 0xFE]) {
        encoding_rs::UTF_16LE.decode_with_bom_removal(bytes).0.into_owned()
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        encoding_rs::UTF_16BE.decode_with_bom_removal(bytes).0.into_owned()
    } else if let Ok(utf8) = std::str::from_utf8(bytes) {
        utf8.to_string()
    } else {
        let mut detector = chardetng::EncodingDetector::new();
        detector.feed(bytes, true);
        let encoding = detector.guess(Some(crate::i18n::current().code().as_bytes()), true);
        encoding.decode(bytes).0.into_owned()
    };
    let suspicious = text
        .chars()
        .filter(|c| *c == '\0' || (c.is_control() && !matches!(c, '\n' | '\r' | '\t' | '\u{c}')))
        .count();
    if text.contains('\0') || suspicious * 100 > text.chars().count().max(1) {
        return Err(AppError::Validation(crate::t!("core.extract.binary")));
    }
    Ok(text.replace("\r\n", "\n").replace('\r', "\n"))
}

fn is_markup_comment(line: &str) -> bool {
    let t = line.trim();
    t.starts_with("<!--") && t.ends_with("-->")
}

fn localize_email_headers(text: &str) -> String {
    let labels: [(&str, String); 7] = [
        ("Subject:", crate::t!("core.extract.email.subject")),
        ("From:", crate::t!("core.extract.email.from")),
        ("To:", crate::t!("core.extract.email.to")),
        ("Cc:", crate::t!("core.extract.email.cc")),
        ("Bcc:", crate::t!("core.extract.email.bcc")),
        ("Date:", crate::t!("core.extract.email.date")),
        ("Reply-To:", crate::t!("core.extract.email.reply_to")),
    ];
    let mut in_header = true;
    text.lines()
        .map(|line| {
            if line.trim().is_empty() {
                in_header = false;
            }
            if in_header {
                for (source, local) in &labels {
                    if let Some(rest) = line.strip_prefix(source) {
                        return format!("{local}{rest}");
                    }
                }
            }
            line.to_string()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn trim_text_edges(text: &str) -> String {
    let trimmed = text.trim_end();
    let mut start = 0;
    for line in trimmed.split_inclusive('\n') {
        if line.trim().is_empty() {
            start += line.len();
        } else {
            break;
        }
    }
    trimmed[start..].to_string()
}

fn without_front_matter(text: &str) -> &str {
    let Some(rest) = text.strip_prefix("---\n") else { return text };
    let Some(end) = rest.find("\n---") else { return text };
    let block = &rest[..end];
    let keyed = block.lines().all(|l| l.split_once(':').is_some_and(|(k, _)| !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')));
    if !keyed {
        return text;
    }
    rest[end + 4..].trim_start_matches('-').trim_start()
}

fn tidy_document(text: &str) -> String {
    let text = without_front_matter(text.trim_start());
    let mut out = String::with_capacity(text.len());
    let mut blank_run = 0;
    for line in text.replace("\r\n", "\n").replace('\r', "\n").lines() {
        if is_markup_comment(line) {
            continue;
        }
        let line = line.trim_end();
        if line.is_empty() {
            blank_run += 1;
            if blank_run > 1 {
                continue;
            }
        } else {
            blank_run = 0;
        }
        out.push_str(line);
        out.push('\n');
    }
    out.trim().to_string()
}

const EXTRACTION_STACK_BYTES: usize = 16 * 1024 * 1024;

fn drive<F>(future: F) -> std::thread::Result<F::Output>
where
    F: std::future::Future + Send,
    F::Output: Send,
{
    if tokio::runtime::Handle::try_current().is_err() {
        return panic::catch_unwind(AssertUnwindSafe(|| tauri::async_runtime::block_on(future)));
    }
    std::thread::scope(|scope| match std::thread::Builder::new().name("blackshard-extract".into()).stack_size(EXTRACTION_STACK_BYTES).spawn_scoped(scope, || tauri::async_runtime::block_on(future)) {
        Ok(worker) => worker.join(),
        Err(e) => Err(Box::new(e) as Box<dyn std::any::Any + Send>),
    })
}

fn extract_document(file_name: &str, bytes: &[u8]) -> AppResult<String> {
    let input = xberg::ExtractInput {
        kind: xberg::ExtractInputKind::Bytes,
        bytes: Some(bytes.to_vec()),
        filename: Some(file_name.to_string()),
        ..Default::default()
    };
    let email = matches!(extension(file_name).as_str(), "eml" | "msg");
    let config = xberg::ExtractionConfig {
        use_cache: false,
        disable_ocr: true,
        extraction_timeout_secs: Some(60),
        output_format: if email { xberg::OutputFormat::Plain } else { xberg::OutputFormat::Markdown },
        escape_markdown: false,
        ..Default::default()
    };
    let outcome = drive(xberg::extract(input, &config));
    let primary = match outcome {
        Ok(Ok(result)) => {
            let joined = result
                .results
                .iter()
                .map(|doc| doc.content.as_str())
                .filter(|c| !c.trim().is_empty())
                .collect::<Vec<_>>()
                .join("\n\n");
            let tidy = tidy_document(&joined);
            Some(if email { localize_email_headers(&tidy) } else { tidy })
        }
        _ => None,
    };
    let garbled = primary.as_deref().is_some_and(|t| t.contains('\u{FFFD}'));
    if garbled {
        if let Some(text) = system_fallback(file_name, bytes).filter(|t| !t.contains('\u{FFFD}')) {
            return Ok(text);
        }
    }
    match primary {
        Some(text) if !text.is_empty() => Ok(text),
        other => match system_fallback(file_name, bytes) {
            Some(text) => Ok(text),
            None if other.is_some() => Ok(String::new()),
            None => Err(AppError::Validation(crate::t!("core.extract.unreadable"))),
        },
    }
}

#[cfg(target_os = "macos")]
fn system_fallback(file_name: &str, bytes: &[u8]) -> Option<String> {
    let ext = extension(file_name);
    if !matches!(ext.as_str(), "doc" | "docx" | "rtf" | "odt" | "wordml") {
        return None;
    }
    let path = std::env::temp_dir().join(format!("blackshard-import-{}.{ext}", uuid::Uuid::new_v4().simple()));
    std::fs::write(&path, bytes).ok()?;
    let convert = |format: &str| {
        std::process::Command::new("/usr/bin/textutil")
            .args(["-convert", format, "-stdout", "-encoding", "UTF-8"])
            .arg(&path)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| o.stdout)
    };
    let html = convert("html");
    let plain = convert("txt");
    let _ = std::fs::remove_file(&path);
    let marked = html.and_then(|bytes| {
        let input = xberg::ExtractInput { kind: xberg::ExtractInputKind::Bytes, bytes: Some(bytes), filename: Some("converted.html".to_string()), ..Default::default() };
        let config = xberg::ExtractionConfig { use_cache: false, disable_ocr: true, extraction_timeout_secs: Some(60), output_format: xberg::OutputFormat::Markdown, escape_markdown: false, ..Default::default() };
        let result = drive(xberg::extract(input, &config)).ok()?.ok()?;
        let text = tidy_document(&result.results.iter().map(|d| d.content.as_str()).collect::<Vec<_>>().join("\n\n"));
        (!text.trim().is_empty()).then_some(text)
    });
    marked.or_else(|| plain.map(|bytes| tidy_document(&String::from_utf8_lossy(&bytes))).filter(|t| !t.is_empty()))
}

#[cfg(not(target_os = "macos"))]
fn system_fallback(_file_name: &str, _bytes: &[u8]) -> Option<String> {
    None
}

pub fn web_text(file_name: &str, bytes: &[u8]) -> AppResult<String> {
    extract_document(file_name, bytes)
}

pub fn extract(file_name: &str, bytes: &[u8]) -> AppResult<Extracted> {
    if bytes.is_empty() {
        return Err(AppError::Validation(crate::t!("core.extract.empty")));
    }
    if bytes.len() > MAX_IMPORT_BYTES {
        return Err(AppError::Validation(crate::t!("core.extract.too_large")));
    }
    let Some((kind, format)) = classify(file_name) else {
        let ext = extension(file_name);
        return Err(AppError::Validation(if ext.is_empty() {
            crate::t!("core.extract.no_extension")
        } else {
            crate::t!("core.extract.unsupported", ext = ext)
        }));
    };
    let text = match kind {
        SourceKind::Code | SourceKind::Text => decode_text(bytes)?,
        SourceKind::Document => extract_document(file_name, bytes)?,
    };
    let meaningful = match kind {
        SourceKind::Code | SourceKind::Text => trim_text_edges(&text),
        SourceKind::Document => text.trim().to_string(),
    };
    if meaningful.trim().is_empty() {
        return Err(AppError::Validation(match kind {
            SourceKind::Document => crate::t!("core.extract.no_text"),
            _ => crate::t!("core.extract.empty"),
        }));
    }
    let base = file_name.rsplit(['/', '\\']).next().unwrap_or(file_name);
    Ok(Extracted { text: meaningful, kind, format, file_name: base.chars().take(255).collect() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converter_metadata_never_becomes_document_text() {
        let made = "---\nmeta-Generator: Cocoa HTML Writer\nmeta-CreationTime: \"2002\"\n---\n\n**Giriş**\n\nMetin.";
        assert_eq!(tidy_document(made), "**Giriş**\n\nMetin.");
        let real = "---\nBu bir ayraç değil, cümle: devamı\n---\nMetin.";
        assert!(tidy_document(real).starts_with("---"), "ordinary text that starts with a rule stays");
    }

    mod integration {
        #[tokio::test(flavor = "multi_thread")]
        async fn a_document_attached_from_inside_the_runtime_is_still_read_as_text() {
            let root = std::env::temp_dir().join(format!("bs-extract-runtime-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let session = crate::chat::store::create_session(&data.conn().unwrap(), "Deniz", 1).unwrap().id;
            let mail = b"From: Deniz <deniz@example.com>\r\nTo: Ali <ali@example.com>\r\nSubject: Rapor\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nMerhaba, rapor ektedir.\r\n";
            let attached = crate::chat::attach(&data, &session, "rapor.eml", "message/rfc822", mail).unwrap();
            assert_eq!(attached.kind, "document", "extraction never blocks on the runtime it is called from");
            drop(data);
            let _ = std::fs::remove_dir_all(root);
        }
    }
}
