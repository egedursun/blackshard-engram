use std::path::Path;

use resvg::tiny_skia::{Pixmap, Transform};
use resvg::usvg::{Options, Resolvers, Tree};

pub const BIG: &str = "icons/icon.svg";
pub const SMALL: &str = "icons/icon-small.svg";
pub const TRAY: &str = "icons/tray.svg";
pub const OUT: &str = "icons/gen";
pub const SMALL_MAX: u32 = 32;
pub const ICO: [u32; 6] = [16, 24, 32, 48, 64, 256];
pub const ICNS: [(&str, u32); 10] = [
    ("icp4", 16),
    ("icp5", 32),
    ("ic11", 32),
    ("ic12", 64),
    ("ic07", 128),
    ("ic13", 256),
    ("ic08", 256),
    ("ic14", 512),
    ("ic09", 512),
    ("ic10", 1024),
];

pub fn render(svg: &[u8], size: u32) -> Vec<u8> {
    let tree = Tree::from_data(svg, &Options::default(), &Resolvers::default()).expect("icon source is not a valid SVG");
    let mut pixmap = Pixmap::new(size, size).expect("icon size");
    let box_size = tree.size();
    let scale = size as f32 / box_size.width().max(box_size.height());
    resvg::render(&tree, Transform::from_scale(scale, scale), &mut pixmap.as_mut());
    pixmap.encode_png().expect("png encoding")
}

pub fn source_for(size: u32) -> &'static str {
    if size <= SMALL_MAX {
        SMALL
    } else {
        BIG
    }
}

pub fn ico(images: &[(u32, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&[0, 0, 1, 0]);
    out.extend_from_slice(&(images.len() as u16).to_le_bytes());
    let mut offset = 6 + 16 * images.len();
    for (size, png) in images {
        let side = if *size >= 256 { 0 } else { *size as u8 };
        out.extend_from_slice(&[side, side, 0, 0]);
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&32u16.to_le_bytes());
        out.extend_from_slice(&(png.len() as u32).to_le_bytes());
        out.extend_from_slice(&(offset as u32).to_le_bytes());
        offset += png.len();
    }
    for (_, png) in images {
        out.extend_from_slice(png);
    }
    out
}

pub fn icns(entries: &[(&str, Vec<u8>)]) -> Vec<u8> {
    let total: usize = 8 + entries.iter().map(|(_, png)| png.len() + 8).sum::<usize>();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"icns");
    out.extend_from_slice(&(total as u32).to_be_bytes());
    for (kind, png) in entries {
        out.extend_from_slice(kind.as_bytes());
        out.extend_from_slice(&((png.len() + 8) as u32).to_be_bytes());
        out.extend_from_slice(png);
    }
    out
}

pub fn files(root: &Path) -> Vec<(String, Vec<u8>)> {
    let read = |name: &str| std::fs::read(root.join(name)).unwrap_or_else(|e| panic!("{name}: {e}"));
    let (big, small, tray) = (read(BIG), read(SMALL), read(TRAY));
    let at = |size: u32| {
        if source_for(size) == SMALL {
            render(&small, size)
        } else {
            render(&big, size)
        }
    };
    vec![
        ("icon.png".into(), render(&big, 512)),
        ("32x32.png".into(), render(&small, 32)),
        ("128x128.png".into(), render(&big, 128)),
        ("128x128@2x.png".into(), render(&big, 256)),
        ("icon.ico".into(), ico(&ICO.map(|s| (s, at(s))))),
        ("icon.icns".into(), icns(&ICNS.map(|(kind, s)| (kind, at(s))))),
        ("tray/tray.png".into(), render(&tray, 22)),
        ("tray/tray@2x.png".into(), render(&tray, 44)),
        ("tray/color.png".into(), render(&small, 32)),
        ("tray/color@2x.png".into(), render(&small, 64)),
    ]
}

pub fn write(root: &Path) {
    for (name, bytes) in files(root) {
        let path = root.join(OUT).join(name);
        if std::fs::read(&path).ok().as_deref() == Some(bytes.as_slice()) {
            continue;
        }
        std::fs::create_dir_all(path.parent().unwrap()).expect("icon folder");
        std::fs::write(&path, bytes).expect("icon file");
    }
}
