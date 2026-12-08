use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Block {
    Bullet { level: usize, text: String },
    Para { text: String },
    Code { text: String },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Slide {
    pub title: Option<String>,
    pub body: Vec<Block>,
    pub notes: String,
}

fn bullet(line: &str) -> Option<(usize, String)> {
    let indent = line.chars().take_while(|c| *c == ' ' || *c == '\t').map(|c| if c == '\t' { 2 } else { 1 }).sum::<usize>();
    let rest = line.trim_start();
    let text = rest.strip_prefix("- ").or_else(|| rest.strip_prefix("* ")).or_else(|| rest.strip_prefix("+ ")).map(str::to_string).or_else(|| {
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        (digits > 0 && rest[digits..].starts_with(". ")).then(|| rest.to_string())
    })?;
    Some(((indent / 2).min(4), text))
}

pub fn parse(text: &str) -> Vec<Slide> {
    let mut slides = Vec::new();
    let mut lines: Vec<&str> = Vec::new();
    let mut fenced = false;
    for line in text.lines() {
        if line.trim_start().starts_with("```") {
            fenced = !fenced;
        }
        if !fenced && line.trim() == "---" {
            slides.push(slide(&lines));
            lines.clear();
        } else {
            lines.push(line);
        }
    }
    slides.push(slide(&lines));
    slides.retain(|s| s.title.is_some() || !s.body.is_empty() || !s.notes.is_empty());
    slides
}

fn slide(lines: &[&str]) -> Slide {
    let mut title = None;
    let mut body = Vec::new();
    let mut notes: Vec<String> = Vec::new();
    let mut in_notes = false;
    let mut code: Option<Vec<String>> = None;
    let mut para: Vec<String> = Vec::new();
    let flush = |para: &mut Vec<String>, body: &mut Vec<Block>| {
        if !para.is_empty() {
            body.push(Block::Para { text: para.join(" ") });
            para.clear();
        }
    };
    for line in lines {
        if in_notes {
            notes.push(line.to_string());
            continue;
        }
        if let Some(lines) = code.as_mut() {
            if line.trim_start().starts_with("```") {
                body.push(Block::Code { text: lines.join("\n") });
                code = None;
            } else {
                lines.push(line.to_string());
            }
            continue;
        }
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("Notes:").or_else(|| trimmed.strip_prefix("Note:")).or_else(|| trimmed.strip_prefix("???")) {
            flush(&mut para, &mut body);
            in_notes = true;
            if !rest.trim().is_empty() {
                notes.push(rest.trim().to_string());
            }
            continue;
        }
        if trimmed.starts_with("```") {
            flush(&mut para, &mut body);
            code = Some(Vec::new());
            continue;
        }
        if title.is_none() && body.is_empty() && para.is_empty() && trimmed.starts_with('#') {
            let heading = trimmed.trim_start_matches('#').trim();
            if !heading.is_empty() {
                title = Some(heading.to_string());
                continue;
            }
        }
        if trimmed.is_empty() {
            flush(&mut para, &mut body);
            continue;
        }
        if let Some((level, text)) = bullet(line) {
            flush(&mut para, &mut body);
            body.push(Block::Bullet { level, text });
            continue;
        }
        let heading = trimmed.trim_start_matches('#').trim();
        para.push(if trimmed.starts_with('#') { heading.to_string() } else { trimmed.to_string() });
    }
    if let Some(lines) = code {
        body.push(Block::Code { text: lines.join("\n") });
    }
    flush(&mut para, &mut body);
    Slide { title, body, notes: notes.join("\n").trim().to_string() }
}

#[derive(Debug, PartialEq)]
struct Run {
    text: String,
    bold: bool,
    italic: bool,
    code: bool,
}

fn runs(text: &str) -> Vec<Run> {
    let mut out: Vec<Run> = Vec::new();
    let (mut bold, mut italic, mut code) = (false, false, false);
    let mut current = String::new();
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    let push = |out: &mut Vec<Run>, current: &mut String, bold: bool, italic: bool, code: bool| {
        if !current.is_empty() {
            out.push(Run { text: std::mem::take(current), bold, italic, code });
        }
    };
    while i < chars.len() {
        let c = chars[i];
        if c == '`' {
            push(&mut out, &mut current, bold, italic, code);
            code = !code;
            i += 1;
        } else if !code && c == '*' && chars.get(i + 1) == Some(&'*') {
            push(&mut out, &mut current, bold, italic, code);
            bold = !bold;
            i += 2;
        } else if !code && (c == '*' || c == '_') && (italic || chars.get(i + 1).is_some_and(|n| !n.is_whitespace())) {
            push(&mut out, &mut current, bold, italic, code);
            italic = !italic;
            i += 1;
        } else if !code && c == '[' {
            let rest: String = chars[i..].iter().collect();
            if let (Some(close), Some(open)) = (rest.find("]("), rest.find(')')) {
                if open > close {
                    current.push_str(&rest[1..close]);
                    i += rest[..=open].chars().count();
                    continue;
                }
            }
            current.push(c);
            i += 1;
        } else {
            current.push(c);
            i += 1;
        }
    }
    push(&mut out, &mut current, bold, italic, code);
    out
}

fn xml(text: &str) -> String {
    text.chars().filter(|c| !c.is_control() || *c == '\t').collect::<String>().replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn paragraph_runs(text: &str, size: u32, lang: &str, color: &str) -> String {
    let mut out = String::new();
    for run in runs(text) {
        let font = if run.code { "<a:latin typeface=\"Courier New\"/><a:cs typeface=\"Courier New\"/>" } else { "" };
        out.push_str(&format!(
            "<a:r><a:rPr lang=\"{lang}\" sz=\"{size}\"{}{} dirty=\"0\"><a:solidFill><a:srgbClr val=\"{color}\"/></a:solidFill>{font}</a:rPr><a:t>{}</a:t></a:r>",
            if run.bold { " b=\"1\"" } else { "" },
            if run.italic { " i=\"1\"" } else { "" },
            xml(&run.text)
        ));
    }
    if out.is_empty() {
        out = format!("<a:endParaRPr lang=\"{lang}\" sz=\"{size}\" dirty=\"0\"/>");
    }
    out
}

const NS: &str = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";
const GROUP: &str = "<p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"0\" cy=\"0\"/><a:chOff x=\"0\" y=\"0\"/><a:chExt cx=\"0\" cy=\"0\"/></a:xfrm></p:grpSpPr>";
const WIDTH: i64 = 12_192_000;
const HEIGHT: i64 = 6_858_000;
const INK: &str = "1F2330";
const MUTED: &str = "4A5160";

struct Frame {
    x: i64,
    y: i64,
    w: i64,
    h: i64,
}

fn text_box(id: u32, name: &str, at: Frame, anchor: &str, paragraphs: &str) -> String {
    let Frame { x, y, w, h } = at;
    format!(
        "<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"{name}\"/><p:cNvSpPr txBox=\"1\"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"{x}\" y=\"{y}\"/><a:ext cx=\"{w}\" cy=\"{h}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap=\"square\" lIns=\"0\" rIns=\"0\" anchor=\"{anchor}\"><a:normAutofit/></a:bodyPr><a:lstStyle/>{paragraphs}</p:txBody></p:sp>"
    )
}

fn slide_xml(slide: &Slide, lang: &str) -> String {
    let margin = 609_600;
    let only_title = slide.body.iter().all(|b| matches!(b, Block::Para { .. })) && slide.body.len() <= 2 && slide.title.is_some();
    let mut shapes = String::new();
    if only_title {
        let title = format!("<a:p><a:pPr algn=\"l\"/>{}</a:p>", paragraph_runs(slide.title.as_deref().unwrap_or(""), 4400, lang, INK).replace("<a:rPr ", "<a:rPr b=\"1\" "));
        shapes.push_str(&text_box(2, "Title", Frame { x: margin, y: 2_057_400, w: WIDTH - 2 * margin, h: 1_371_600 }, "b", &title));
        let subtitle: String = slide.body.iter().map(|b| if let Block::Para { text } = b { format!("<a:p><a:pPr algn=\"l\"/>{}</a:p>", paragraph_runs(text, 2200, lang, MUTED)) } else { String::new() }).collect();
        if !subtitle.is_empty() {
            shapes.push_str(&text_box(3, "Subtitle", Frame { x: margin, y: 3_566_160, w: WIDTH - 2 * margin, h: 1_371_600 }, "t", &subtitle));
        }
    } else {
        let mut top = margin;
        if let Some(title) = &slide.title {
            let p = format!("<a:p>{}</a:p>", paragraph_runs(title, 3200, lang, INK).replace("<a:rPr ", "<a:rPr b=\"1\" "));
            shapes.push_str(&text_box(2, "Title", Frame { x: margin, y: 457_200, w: WIDTH - 2 * margin, h: 914_400 }, "b", &p));
            top = 1_554_480;
        }
        let mut body = String::new();
        for block in &slide.body {
            match block {
                Block::Bullet { level, text } => {
                    let indent = 342_900 + *level as i64 * 457_200;
                    body.push_str(&format!("<a:p><a:pPr marL=\"{indent}\" lvl=\"{level}\" indent=\"-342900\"><a:spcBef><a:spcPts val=\"600\"/></a:spcBef><a:buFont typeface=\"Arial\"/><a:buChar char=\"{}\"/></a:pPr>{}</a:p>", if *level == 0 { "•" } else { "–" }, paragraph_runs(text, if *level == 0 { 2200 } else { 2000 }, lang, INK)));
                }
                Block::Para { text } => body.push_str(&format!("<a:p><a:pPr><a:spcBef><a:spcPts val=\"900\"/></a:spcBef><a:buNone/></a:pPr>{}</a:p>", paragraph_runs(text, 2000, lang, INK))),
                Block::Code { text } => {
                    for line in text.lines() {
                        body.push_str(&format!("<a:p><a:pPr><a:buNone/></a:pPr>{}</a:p>", paragraph_runs(&format!("`{line}`"), 1500, lang, MUTED)));
                    }
                }
            }
        }
        if !body.is_empty() {
            shapes.push_str(&text_box(3, "Content", Frame { x: margin, y: top, w: WIDTH - 2 * margin, h: HEIGHT - top - margin }, "t", &body));
        }
    }
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<p:sld {NS}><p:cSld><p:spTree>{GROUP}{shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>")
}

fn notes_xml(notes: &str, lang: &str) -> String {
    let paragraphs: String = notes.lines().map(|l| format!("<a:p>{}</a:p>", paragraph_runs(l, 1200, lang, "000000"))).collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<p:notes {NS}><p:cSld><p:spTree>{GROUP}<p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Notes\"/><p:cNvSpPr><a:spLocks noGrp=\"1\"/></p:cNvSpPr><p:nvPr><p:ph type=\"body\" idx=\"1\"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>{paragraphs}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>"
    )
}

fn theme(name: &str) -> String {
    let colors = [("dk1", "000000"), ("lt1", "FFFFFF"), ("dk2", "1F2330"), ("lt2", "EEF0F5"), ("accent1", "7C5CFF"), ("accent2", "22B8CF"), ("accent3", "F472B6"), ("accent4", "F59E0B"), ("accent5", "10B981"), ("accent6", "64748B"), ("hlink", "2563EB"), ("folHlink", "7C3AED")];
    let scheme: String = colors.iter().map(|(k, v)| format!("<a:{k}><a:srgbClr val=\"{v}\"/></a:{k}>")).collect();
    let fill = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>";
    let line = "<a:ln w=\"9525\"><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill></a:ln>";
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"{name}\"><a:themeElements><a:clrScheme name=\"BlackShard\">{scheme}</a:clrScheme><a:fontScheme name=\"BlackShard\"><a:majorFont><a:latin typeface=\"Calibri\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:majorFont><a:minorFont><a:latin typeface=\"Calibri\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:minorFont></a:fontScheme><a:fmtScheme name=\"BlackShard\"><a:fillStyleLst>{fill}{fill}{fill}</a:fillStyleLst><a:lnStyleLst>{line}{line}{line}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>{fill}{fill}{fill}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>"
    )
}

fn rels(items: &[(&str, &str, String)]) -> String {
    let body: String = items.iter().map(|(id, kind, target)| format!("<Relationship Id=\"{id}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}\" Target=\"{target}\"/>")).collect();
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{body}</Relationships>")
}

pub fn pptx(text: &str, title: &str, lang: &str) -> std::io::Result<Vec<u8>> {
    let mut slides = parse(text);
    if slides.is_empty() {
        slides.push(Slide { title: Some(title.to_string()), body: Vec::new(), notes: String::new() });
    }
    let lang = if lang.is_empty() { "en-US" } else { lang };
    let mut files: Vec<(String, String)> = Vec::new();
    let mut types = String::from("<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/ppt/presentation.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml\"/><Override PartName=\"/ppt/slideMasters/slideMaster1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml\"/><Override PartName=\"/ppt/slideLayouts/slideLayout1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml\"/><Override PartName=\"/ppt/theme/theme1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.theme+xml\"/><Override PartName=\"/ppt/theme/theme2.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.theme+xml\"/><Override PartName=\"/ppt/notesMasters/notesMaster1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>");
    let mut slide_ids = String::new();
    let mut presentation_rels: Vec<(String, &str, String)> = vec![("rId1".into(), "slideMaster", "slideMasters/slideMaster1.xml".into())];
    for (i, slide) in slides.iter().enumerate() {
        let n = i + 1;
        types.push_str(&format!("<Override PartName=\"/ppt/slides/slide{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slide+xml\"/>"));
        files.push((format!("ppt/slides/slide{n}.xml"), slide_xml(slide, lang)));
        let mut slide_rels = vec![("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml".to_string())];
        if !slide.notes.is_empty() {
            types.push_str(&format!("<Override PartName=\"/ppt/notesSlides/notesSlide{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml\"/>"));
            files.push((format!("ppt/notesSlides/notesSlide{n}.xml"), notes_xml(&slide.notes, lang)));
            files.push((format!("ppt/notesSlides/_rels/notesSlide{n}.xml.rels"), rels(&[("rId1", "notesMaster", "../notesMasters/notesMaster1.xml".into()), ("rId2", "slide", format!("../slides/slide{n}.xml"))])));
            slide_rels.push(("rId2", "notesSlide", format!("../notesSlides/notesSlide{n}.xml")));
        }
        files.push((format!("ppt/slides/_rels/slide{n}.xml.rels"), rels(&slide_rels)));
        slide_ids.push_str(&format!("<p:sldId id=\"{}\" r:id=\"rId{}\"/>", 255 + n, n + 1));
        presentation_rels.push((format!("rId{}", n + 1), "slide", format!("slides/slide{n}.xml")));
    }
    let count = slides.len();
    presentation_rels.push((format!("rId{}", count + 2), "theme", "theme/theme1.xml".into()));
    presentation_rels.push((format!("rId{}", count + 3), "notesMaster", "notesMasters/notesMaster1.xml".into()));
    let presentation = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<p:presentation {NS} saveSubsetFonts=\"1\"><p:sldMasterIdLst><p:sldMasterId id=\"2147483648\" r:id=\"rId1\"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id=\"rId{}\"/></p:notesMasterIdLst><p:sldIdLst>{slide_ids}</p:sldIdLst><p:sldSz cx=\"{WIDTH}\" cy=\"{HEIGHT}\"/><p:notesSz cx=\"6858000\" cy=\"9144000\"/></p:presentation>",
        count + 3
    );
    let master = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<p:sldMaster {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"FFFFFF\"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMap bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\" folHlink=\"folHlink\"/><p:sldLayoutIdLst><p:sldLayoutId id=\"2147483649\" r:id=\"rId1\"/></p:sldLayoutIdLst></p:sldMaster>");
    let layout = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<p:sldLayout {NS} type=\"blank\" preserve=\"1\"><p:cSld name=\"Blank\"><p:spTree>{GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>");
    let notes_master = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<p:notesMaster {NS}><p:cSld><p:spTree>{GROUP}<p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"Notes Placeholder\"/><p:cNvSpPr><a:spLocks noGrp=\"1\"/></p:cNvSpPr><p:nvPr><p:ph type=\"body\" idx=\"1\"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"685800\" y=\"4400550\"/><a:ext cx=\"5486400\" cy=\"3600450\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang=\"{lang}\"/></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:clrMap bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\" folHlink=\"folHlink\"/></p:notesMaster>");
    let core = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title></cp:coreProperties>", xml(title));
    let presentation_rels: Vec<(&str, &str, String)> = presentation_rels.iter().map(|(a, b, c)| (a.as_str(), *b, c.clone())).collect();
    let mut all: Vec<(String, String)> = vec![
        ("[Content_Types].xml".into(), format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">{types}</Types>")),
        ("_rels/.rels".into(), rels(&[("rId1", "officeDocument", "ppt/presentation.xml".into())]).replace("</Relationships>", "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>")),
        ("docProps/core.xml".into(), core),
        ("ppt/presentation.xml".into(), presentation),
        ("ppt/_rels/presentation.xml.rels".into(), rels(&presentation_rels)),
        ("ppt/slideMasters/slideMaster1.xml".into(), master),
        ("ppt/slideMasters/_rels/slideMaster1.xml.rels".into(), rels(&[("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml".into()), ("rId2", "theme", "../theme/theme1.xml".into())])),
        ("ppt/slideLayouts/slideLayout1.xml".into(), layout),
        ("ppt/slideLayouts/_rels/slideLayout1.xml.rels".into(), rels(&[("rId1", "slideMaster", "../slideMasters/slideMaster1.xml".into())])),
        ("ppt/notesMasters/notesMaster1.xml".into(), notes_master),
        ("ppt/notesMasters/_rels/notesMaster1.xml.rels".into(), rels(&[("rId1", "theme", "../theme/theme2.xml".into())])),
        ("ppt/theme/theme1.xml".into(), theme("BlackShard")),
        ("ppt/theme/theme2.xml".into(), theme("BlackShard Notes")),
    ];
    all.extend(files);
    let refs: Vec<(&str, String)> = all.iter().map(|(n, b)| (n.as_str(), b.clone())).collect();
    super::sheet::package(&refs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_markdown_deck_splits_into_slides_with_titles_bullets_and_notes() {
        let deck = "# Yaz planı\nAile toplantısı · 2026\n\n---\n\n## Nereye gidiyoruz\n- Kapadokya\n  - balon turu **sabah**\n- Ege kıyısı\n\nNotes: Önce bütçeyi sor.\nKısa tut.\n---\n```\nkod --- değil\n```";
        let slides = parse(deck);
        assert_eq!(slides.len(), 3);
        assert_eq!(slides[0].title.as_deref(), Some("Yaz planı"));
        assert_eq!(slides[1].body[1], Block::Bullet { level: 1, text: "balon turu **sabah**".into() });
        assert_eq!(slides[1].notes, "Önce bütçeyi sor.\nKısa tut.");
        assert_eq!(slides[2].body, vec![Block::Code { text: "kod --- değil".into() }], "--- inside a code block doesn't split a slide");
        assert_eq!(runs("a **b** `c` [d](http://x)").iter().map(|r| (r.text.as_str(), r.bold, r.code)).collect::<Vec<_>>(), vec![("a ", false, false), ("b", true, false), (" ", false, false), ("c", false, true), (" d", false, false)]);
        let bytes = pptx(deck, "Yaz planı", "tr-TR").unwrap();
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        for name in ["ppt/slides/slide3.xml", "ppt/notesSlides/notesSlide2.xml", "ppt/theme/theme1.xml"] {
            assert!(zip.by_name(name).is_ok(), "{name}");
        }
        let mut second = String::new();
        std::io::Read::read_to_string(&mut zip.by_name("ppt/slides/slide2.xml").unwrap(), &mut second).unwrap();
        assert!(second.contains("Nereye gidiyoruz") && second.contains("b=\"1\"") && second.contains("lvl=\"1\""));
    }
}
