use std::io::Read;
use std::path::Path;

use crate::agent::Kind;

pub const VIDEO_EXTENSIONS: [&str; 13] = ["mp4", "mov", "m4v", "webm", "mkv", "avi", "wmv", "flv", "mpg", "mpeg", "3gp", "mts", "m2ts"];
pub const AUDIO_EXTENSIONS: [&str; 14] = ["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "aif", "aiff", "caf", "wma", "amr", "weba"];
pub const PACKAGE_EXTENSIONS: [&str; 14] = ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "tbz", "tbz2", "xz", "txz", "zst", "lz4", "cab"];

pub fn extension(name: &str) -> String {
    Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase()
}

pub fn kind_of(name: &str) -> Option<Kind> {
    let ext = extension(name);
    if VIDEO_EXTENSIONS.contains(&ext.as_str()) {
        Some(Kind::Video)
    } else if AUDIO_EXTENSIONS.contains(&ext.as_str()) {
        Some(Kind::Audio)
    } else {
        None
    }
}

pub fn kept_kind(name: &str) -> Kind {
    if PACKAGE_EXTENSIONS.contains(&extension(name).as_str()) {
        Kind::Package
    } else {
        Kind::File
    }
}

pub fn kept_name(id: &str, name: &str) -> String {
    let ext: String = extension(name).chars().filter(char::is_ascii_alphanumeric).take(12).collect();
    if ext.is_empty() {
        format!("{id}.file")
    } else {
        format!("{id}.file.{ext}")
    }
}

pub fn mime_of(name: &str) -> &'static str {
    match extension(name).as_str() {
        "txt" | "log" => "text/plain",
        "md" | "markdown" => "text/markdown",
        "csv" => "text/csv",
        "tsv" => "text/tab-separated-values",
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "xml" => "application/xml",
        "json" => "application/json",
        "yaml" | "yml" => "application/yaml",
        "js" | "mjs" => "text/javascript",
        "ts" | "tsx" | "jsx" | "py" | "rs" | "go" | "java" | "kt" | "swift" | "c" | "h" | "cpp" | "hpp" | "cs" | "rb" | "php" | "sh" | "sql" | "toml" | "ini" | "lua" | "dart" | "r" | "pl" | "scala" => "text/plain",
        "pdf" => "application/pdf",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "odt" => "application/vnd.oasis.opendocument.text",
        "ods" => "application/vnd.oasis.opendocument.spreadsheet",
        "rtf" => "application/rtf",
        "epub" => "application/epub+zip",
        "zip" => "application/zip",
        "rar" => "application/vnd.rar",
        "7z" => "application/x-7z-compressed",
        "tar" => "application/x-tar",
        "gz" | "tgz" => "application/gzip",
        "bz2" | "tbz" | "tbz2" => "application/x-bzip2",
        "xz" | "txz" => "application/x-xz",
        "zst" => "application/zstd",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "heic" => "image/heic",
        "tif" | "tiff" => "image/tiff",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "psd" => "image/vnd.adobe.photoshop",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "ogg" | "oga" => "audio/ogg",
        "opus" => "audio/opus",
        "aif" | "aiff" => "audio/aiff",
        "caf" => "audio/x-caf",
        "wma" => "audio/x-ms-wma",
        "amr" => "audio/amr",
        "weba" => "audio/webm",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "wmv" => "video/x-ms-wmv",
        "flv" => "video/x-flv",
        "mpg" | "mpeg" => "video/mpeg",
        "3gp" => "video/3gpp",
        "mts" | "m2ts" => "video/mp2t",
        _ => "application/octet-stream",
    }
}

pub fn package_entries(path: &Path) -> Vec<String> {
    let name = path.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let entries = if name.ends_with(".zip") {
        zip_entries(path)
    } else if name.ends_with(".tar") {
        std::fs::File::open(path).ok().map(tar_entries)
    } else if name.ends_with(".tgz") || name.ends_with(".tar.gz") || name.ends_with(".gz") {
        std::fs::File::open(path).ok().map(|f| tar_entries(flate2::read::GzDecoder::new(f)))
    } else {
        None
    };
    entries.unwrap_or_default()
}

fn zip_entries(path: &Path) -> Option<Vec<String>> {
    let archive = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
    Some(archive.file_names().filter_map(Result::ok).filter(|n| !n.ends_with('/')).map(|n| n.into_owned()).collect())
}

fn tar_entries<R: Read>(reader: R) -> Vec<String> {
    let mut archive = tar::Archive::new(reader);
    let Ok(entries) = archive.entries() else { return Vec::new() };
    entries
        .filter_map(Result::ok)
        .filter(|e| e.header().entry_type().is_file())
        .filter_map(|e| e.path().ok().map(|p| p.to_string_lossy().into_owned()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_known_extension_gets_its_media_type_and_the_rest_are_bytes() {
        let cases = [
            ("not.TXT", "text/plain"), ("a.md", "text/markdown"), ("t.csv", "text/csv"), ("t.tsv", "text/tab-separated-values"), ("p.htm", "text/html"), ("s.css", "text/css"), ("x.xml", "application/xml"), ("j.json", "application/json"), ("c.yml", "application/yaml"), ("m.mjs", "text/javascript"), ("main.rs", "text/plain"),
            ("r.pdf", "application/pdf"), ("w.doc", "application/msword"), ("w.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), ("e.xls", "application/vnd.ms-excel"), ("e.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), ("p.ppt", "application/vnd.ms-powerpoint"), ("p.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"), ("o.odt", "application/vnd.oasis.opendocument.text"), ("o.ods", "application/vnd.oasis.opendocument.spreadsheet"), ("r.rtf", "application/rtf"), ("b.epub", "application/epub+zip"),
            ("a.zip", "application/zip"), ("a.rar", "application/vnd.rar"), ("a.7z", "application/x-7z-compressed"), ("a.tar", "application/x-tar"), ("a.tgz", "application/gzip"), ("a.bz2", "application/x-bzip2"), ("a.txz", "application/x-xz"), ("a.zst", "application/zstd"),
            ("i.png", "image/png"), ("i.jpeg", "image/jpeg"), ("i.gif", "image/gif"), ("i.webp", "image/webp"), ("i.heic", "image/heic"), ("i.tif", "image/tiff"), ("i.bmp", "image/bmp"), ("i.svg", "image/svg+xml"), ("i.psd", "image/vnd.adobe.photoshop"),
            ("s.mp3", "audio/mpeg"), ("s.m4a", "audio/mp4"), ("s.aac", "audio/aac"), ("s.wav", "audio/wav"), ("s.flac", "audio/flac"), ("s.oga", "audio/ogg"), ("s.opus", "audio/opus"), ("s.aiff", "audio/aiff"), ("s.caf", "audio/x-caf"), ("s.wma", "audio/x-ms-wma"), ("s.amr", "audio/amr"), ("s.weba", "audio/webm"),
            ("v.m4v", "video/mp4"), ("v.mov", "video/quicktime"), ("v.webm", "video/webm"), ("v.mkv", "video/x-matroska"), ("v.avi", "video/x-msvideo"), ("v.wmv", "video/x-ms-wmv"), ("v.flv", "video/x-flv"), ("v.mpeg", "video/mpeg"), ("v.3gp", "video/3gpp"), ("v.m2ts", "video/mp2t"),
            ("bilinmeyen.xyz", "application/octet-stream"), ("uzantısız", "application/octet-stream"),
        ];
        for (name, mime) in cases {
            assert_eq!(mime_of(name), mime, "{name}");
        }
    }

    mod package_integration {
        mod integration {
            use super::super::*;

            #[test]
            fn archives_list_their_files_but_not_their_folders() {
                use std::io::Write;
                let dir = crate::testing::TempDir::new("files-archives");
                let zip_path = dir.join("paket.zip");
                {
                    let mut zip = zip::ZipWriter::new(std::fs::File::create(&zip_path).unwrap());
                    zip.add_directory("klasör/", zip::write::SimpleFileOptions::default()).unwrap();
                    zip.start_file("klasör/not.txt", zip::write::SimpleFileOptions::default()).unwrap();
                    zip.write_all(b"not").unwrap();
                    zip.finish().unwrap();
                }
                assert_eq!(package_entries(&zip_path), vec!["klasör/not.txt".to_string()]);
                let tar_bytes = {
                    let mut builder = tar::Builder::new(Vec::new());
                    let mut header = tar::Header::new_gnu();
                    header.set_size(3);
                    header.set_cksum();
                    builder.append_data(&mut header, "veri/a.csv", &b"1,2"[..]).unwrap();
                    builder.into_inner().unwrap()
                };
                std::fs::write(dir.join("arsiv.tar"), &tar_bytes).unwrap();
                assert_eq!(package_entries(&dir.join("arsiv.tar")), vec!["veri/a.csv".to_string()]);
                let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
                gz.write_all(&tar_bytes).unwrap();
                std::fs::write(dir.join("arsiv.tar.gz"), gz.finish().unwrap()).unwrap();
                assert_eq!(package_entries(&dir.join("arsiv.tar.gz")), vec!["veri/a.csv".to_string()]);
                std::fs::write(dir.join("bozuk.zip"), b"zip degil").unwrap();
                assert!(package_entries(&dir.join("bozuk.zip")).is_empty() && package_entries(&dir.join("yok.tar")).is_empty() && package_entries(&dir.join("belge.pdf")).is_empty());
            }
        }
    }

    mod integration {
        use super::*;

        #[test]
        fn kinds_names_and_package_listings() {
            assert_eq!((kind_of("a.MKV"), kind_of("b.opus"), kind_of("c.zip")), (Some(Kind::Video), Some(Kind::Audio), None));
            assert_eq!((kept_kind("x.tar.gz"), kept_kind("y.psd"), kept_kind("Makefile")), (Kind::Package, Kind::File, Kind::File));
            assert_eq!((mime_of("Kira.PDF"), mime_of("notlar.txt"), mime_of("gezi.zip"), mime_of("Makefile")), ("application/pdf", "text/plain", "application/zip", "application/octet-stream"));
            assert_eq!((kept_name("ab", "x.tar.gz"), kept_name("ab", "Makefile"), kept_name("ab", "a.j/son")), ("ab.file.gz".to_string(), "ab.file".to_string(), "ab.file".to_string()));
            let dir = std::env::temp_dir().join(format!("bs-chat-files-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let path = dir.join("p.file.zip");
            {
                let mut w = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
                w.add_directory("fotoğraflar/", zip::write::SimpleFileOptions::default()).unwrap();
                w.start_file("fotoğraflar/deniz.jpg", zip::write::SimpleFileOptions::default()).unwrap();
                std::io::Write::write_all(&mut w, b"x").unwrap();
                w.finish().unwrap();
            }
            assert_eq!(package_entries(&path), vec!["fotoğraflar/deniz.jpg".to_string()]);
            std::fs::write(dir.join("q.file.rar"), b"Rar!").unwrap();
            assert!(package_entries(&dir.join("q.file.rar")).is_empty());
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
