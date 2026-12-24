use crate::words::Lang;

include!(concat!(env!("OUT_DIR"), "/tools.rs"));

const SURFACES: [&str; 2] = ["typewriter", "whiteboard"];

fn find(id: &str) -> Option<&'static (&'static str, &'static str, &'static str)> {
    TOOLS.iter().find(|(known, _, _)| *known == id)
}

pub fn tool(id: &str, lang: Lang) -> String {
    let base = match id.rsplit_once('.') {
        Some((head, surface)) if SURFACES.contains(&surface) && find(head).is_some() => head,
        _ => id,
    };
    match (find(base), lang) {
        (Some((_, tr, _)), Lang::Tr) => tr.to_string(),
        (Some((_, _, en)), Lang::En) => en.to_string(),
        (None, Lang::Tr) if id.contains("__") => "Dış bir hizmet".into(),
        (None, Lang::En) if id.contains("__") => "An outside service".into(),
        (None, Lang::Tr) => "Bir araç".into(),
        (None, Lang::En) => "A tool".into(),
    }
}
