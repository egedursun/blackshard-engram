export const SITE_URL = "https://egedursun.github.io/blackshard-engram";
export const REPO_URL = "https://github.com/egedursun/blackshard-engram";
const RELEASES_URL = `${REPO_URL}/releases/latest`;
const EMAIL = "edogandursun@gmail.com";
const LINKEDIN = "https://www.linkedin.com/in/egedogandursun";
const GITHUB_PROFILE = "https://github.com/egedursun";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ICONS = {
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  voice: '<path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/>',
  face: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01"/><path d="M15 9h.01"/>',
  thinking: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  feeling: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  memories: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="M8 15h.01"/><path d="M12 15h.01"/><path d="M16 15h.01"/>',
  experiences: '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>',
  writings: '<path d="M12.67 19a2 2 0 0 0 1.416-.588l6.154-6.172a6 6 0 0 0-8.49-8.49L5.586 9.914A2 2 0 0 0 5 11.328V18a1 1 0 0 0 1 1z"/><path d="M16 8 2 22"/><path d="M17.5 15H9"/>',
  body: '<circle cx="12" cy="5" r="1"/><path d="m9 20 3-6 3 6"/><path d="m6 8 6 2 6-2"/><path d="M12 10v4"/>',
  dna: '<path d="m10 16 1.5 1.5"/><path d="m14 8-1.5-1.5"/><path d="M15 2c-1.798 1.998-2.518 3.995-2.807 5.993"/><path d="m16.5 10.5 1 1"/><path d="m17 6-2.891-2.891"/><path d="M2 15c6.667-6 13.333 0 20-6"/><path d="m20 9 .891.891"/><path d="M3.109 14.109 4 15"/><path d="m6.5 12.5 1 1"/><path d="m7 18 2.891 2.891"/><path d="M9 22c1.798-1.998 2.518-3.995 2.807-5.993"/>',
  people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  sights: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  local: '<path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z"/><path d="M20.054 15.987H3.946"/>',
  yours: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  lasting: '<path d="M6 16c5 0 7-8 12-8a4 4 0 0 1 0 8c-5 0-7-8-12-8a4 4 0 1 0 0 8"/>',
  mac: '<path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z"/><path d="M20.054 15.987H3.946"/>',
  windows: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>',
  linux: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m7 11 2-2-2-2"/><path d="M11 13h4"/>',
  download: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  sparkle: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>',
  sprout: '<path d="M7 20h10"/><path d="M10 20c5.5-2.5.8-6.4 3-10"/><path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"/><path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"/>',
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  usb: '<circle cx="10" cy="7" r="1"/><circle cx="4" cy="20" r="1"/><path d="M4.7 19.3 19 5"/><path d="m21 3-3 1 2 2Z"/><path d="M9.26 7.68 5 12l2 5"/><path d="m10 14 5 2 3.5-3.5"/><path d="m18 12 1-1 1 1-1 1Z"/>',
  box: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7"/><path d="m7.5 4.27 9 5.15"/>',
  gem: '<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  key: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
  ghost: '<path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  coins: '<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  building: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
  eyeOff: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  sliders: '<path d="M10 5H3"/><path d="M12 19H3"/><path d="M14 3v4"/><path d="M16 17v4"/><path d="M21 12h-9"/><path d="M21 19h-5"/><path d="M21 5h-7"/><path d="M8 10v4"/><path d="M8 12H3"/>',
};

const GITHUB_MARK =
  '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';

const icon = (name, cls = "i") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const HUES = ["violet", "cyan", "pink"];
const CHAPTERS = ["lost", "mirror", "prism", "engram", "generations", "collective"];
const KEEPS = ["voice", "face", "body", "dna", "thinking", "feeling", "memories", "experiences", "people", "writings", "sights"];
const TABS = ["overview", "chat", "questions", "memories", "experiences", "writings", "people", "gallery", "voice", "face", "body", "dna", "brain"];
const STEPS = ["tell", "shape", "speak", "liveOn"];
const PRINCIPLES = ["local", "yours", "lasting"];
const FREE_POINTS = ["account", "subscription", "tier", "ads"];
const FACTS = ["people", "years", "file", "free"];
const PLATFORMS = ["mac", "windows", "linux"];
const NAV = ["story", "app", "free", "memento", "collective", "world", "faq"];
const MEMENTO_POINTS = [["drive", "usb"], ["box", "box"], ["heirloom", "gem"]];
const INTERVIEW_POINTS = [["interviewer", "experiences"], ["qa", "search"], ["private", "lock"]];
const ORDER_FIELDS = [
  { key: "name", type: "text", autocomplete: "name", required: true, max: 120 },
  { key: "email", type: "email", autocomplete: "email", required: true, max: 160 },
  { key: "phone", type: "tel", autocomplete: "tel", required: false, max: 40 },
  { key: "country", type: "text", autocomplete: "country-name", required: true, max: 80 },
  { key: "address", type: "textarea", autocomplete: "street-address", required: true, max: 320, rows: 3, wide: true },
  { key: "message", type: "textarea", autocomplete: "off", required: false, max: 400, rows: 3, wide: true },
];
const INTERVIEW_FIELDS = [
  { key: "name", type: "text", autocomplete: "name", required: true, max: 120 },
  { key: "email", type: "email", autocomplete: "email", required: true, max: 160 },
  { key: "phone", type: "tel", autocomplete: "tel", required: false, max: 40 },
  { key: "country", type: "text", autocomplete: "country-name", required: true, max: 80 },
  { key: "hours", type: "number", autocomplete: "off", required: true, min: 1, maxValue: 2000 },
  { key: "language", type: "select", autocomplete: "off", required: true },
  { key: "message", type: "textarea", autocomplete: "off", required: false, max: 400, rows: 3, wide: true },
];
const CONNECT = [["api", "code"], ["mcp", "plug"]];
const COLLECTIVE = [
  ["sync", "cloud"],
  ["open", "key"],
  ["specters", "ghost"],
  ["found", "search"],
  ["talk", "experiences"],
  ["earn", "coins"],
  ["phone", "phone"],
  ["organization", "building"],
];
const TRUST = [["sealed", "lock"], ["blind", "eyeOff"], ["choice", "sliders"]];
const AUDIENCE = [
  ["descendants", "sprout"],
  ["loved", "home"],
  ["self", "eye"],
  ["humanity", "globe"],
];

const WORLD_README = `${REPO_URL}/blob/main/world/README.md`;
const WORLD_RELEASES = `${REPO_URL}/releases`;
// Every Engram World image on the site, in one place: swap a file here and nowhere else.
// Shots that show World's panel come in each site language (`by`), so each page shows the panel in its own language.
const WORLD_SHOTS = {
  overview: { src: "world-overview.jpg", by: { tr: "world-overview-tr.jpg" }, width: 1600, height: 900 },
  house: { src: "world-station.jpg", width: 1280, height: 720 },
  work: { src: "world-tablet.jpg", width: 1280, height: 720 },
  approvals: { src: "world-approval.jpg", by: { tr: "world-approval-tr.jpg" }, width: 1600, height: 900, position: "100% 50%" },
  day: { src: "world-kitchen.jpg", width: 1280, height: 720 },
  pastimes: { src: "world-beach.jpg", width: 1280, height: 720 },
  games: { src: "world-chess.jpg", by: { tr: "world-chess-tr.jpg" }, width: 1600, height: 900 },
};
const WORLD_FEATURES = ["house", "work", "approvals", "day", "pastimes", "games"];
const WORLD_POINTS = [["robots", "bot"], ["local", "lock"], ["open", "code"], ["languages", "globe"]];

const badge = (name, hue, size = "") => `<span class="badge-icon ${size}" data-hue="${hue}">${icon(name)}</span>`;

function sectionHead(kicker, title, body, id) {
  return `<header class="head reveal">
    <p class="kicker">${esc(kicker)}</p>
    <h2 class="h2"${id ? ` id="${id}"` : ""}>${esc(title)}</h2>
    ${body ? `<p class="lead">${esc(body)}</p>` : ""}
  </header>`;
}

function languageMenu(d, languages, place) {
  const items = languages
    .map(
      (l) => `<li role="none"><a role="menuitem" href="../${l.code}/" hreflang="${l.code}" lang="${l.code}" data-lang="${l.code}"${l.code === d.meta.code ? ' aria-current="true"' : ""}>
        <span class="lang-code">${esc(l.code.toUpperCase())}</span><span class="lang-name">${esc(l.name)}</span>${l.code === d.meta.code ? icon("check") : ""}
      </a></li>`,
    )
    .join("");
  return `<div class="lang lang-${place}" data-lang-menu>
    <button type="button" class="lang-btn" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(d.a11y.language)}: ${esc(d.meta.name)}">
      ${icon("globe")}<span class="lang-label">${esc(d.meta.name)}</span>${icon("chevron", "i chev")}
    </button>
    <ul class="lang-list" role="menu" hidden>${items}</ul>
  </div>`;
}

function fitTopbar() {
  var bar = document.querySelector("[data-topbar]");
  var row = bar && bar.querySelector(".topbar-in");
  if (!row) return;
  var brand = row.querySelector(".brand");
  var end = row.querySelector(".topbar-end");
  var levels = [[false, false], [true, false], [true, true]];
  function fits() {
    var style = getComputedStyle(row);
    var left = row.getBoundingClientRect().left + row.clientLeft;
    return brand.getBoundingClientRect().left >= left + parseFloat(style.paddingLeft) - 0.5 && end.getBoundingClientRect().right <= left + row.clientWidth - parseFloat(style.paddingRight) + 0.5;
  }
  function fit() {
    var wasCompact = bar.classList.contains("compact");
    for (var i = 0; i < levels.length; i++) {
      bar.classList.toggle("compact", levels[i][0]);
      bar.classList.toggle("tight", levels[i][1]);
      if (fits()) break;
    }
    if (bar.classList.contains("compact") !== wasCompact) bar.dispatchEvent(new Event("topbarmode"));
  }
  fit();
  if ("ResizeObserver" in window) new ResizeObserver(fit).observe(row);
  else window.addEventListener("resize", fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
}

function header(d, languages) {
  return `<header class="topbar" data-topbar>
    <div class="wrap">
      <div class="topbar-in">
        <a class="brand" href="#top" aria-label="${esc(d.a11y.home)}">
          <span class="brand-gem"><img src="../assets/gem.svg" alt="" width="22" height="32" /></span>
          <span class="brand-name">BlackShard</span>
        </a>
        <nav class="nav" aria-label="${esc(d.a11y.nav)}">
          ${NAV.map((k) => `<a href="#${k}">${esc(d.nav[k])}</a>`).join("")}
        </nav>
        <div class="topbar-end">
          ${languageMenu(d, languages, "top")}
          <a class="btn btn-sm btn-primary topbar-cta" href="#download">${icon("download")}<span>${esc(d.nav.download)}</span></a>
          <button type="button" class="menu-btn" aria-expanded="false" aria-controls="sheet" aria-label="${esc(d.a11y.menu)}" data-menu>${icon("menu")}</button>
        </div>
        <span class="progress" aria-hidden="true"></span>
      </div>
      <div class="sheet" id="sheet" hidden>
        <nav aria-label="${esc(d.a11y.nav)}">
          ${NAV.map((k) => `<a href="#${k}">${esc(d.nav[k])}${icon("arrow")}</a>`).join("")}
        </nav>
        <a class="btn btn-primary" href="#download">${icon("download")}<span>${esc(d.nav.download)}</span></a>
      </div>
    </div>
  </header>
  <script>(${fitTopbar})()</script>`;
}

function hero(d) {
  return `<section class="hero" id="top">
    <div class="aurora" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="hero-grid" aria-hidden="true"></div>
    <div class="wrap hero-in">
      <p class="pill reveal"><span class="pill-dot">${icon("sparkle")}</span><span>${esc(d.hero.eyebrow)}</span></p>
      <h1 class="h1 reveal">${esc(d.hero.title)}</h1>
      <p class="brandline reveal">${esc(d.hero.brandLine)}</p>
      <p class="hero-body reveal">${esc(d.hero.body)}</p>
      <div class="cta reveal">
        <a class="btn btn-primary btn-lg" href="${RELEASES_URL}" data-primary-download>${icon("download")}<span data-primary-label>${esc(d.hero.primary)}</span></a>
        <a class="btn btn-ghost btn-lg" href="#story"><span>${esc(d.hero.secondary)}</span>${icon("arrow")}</a>
      </div>
      <ul class="trust reveal">
        <li>${icon("monitor")}<span>${esc(d.hero.platforms)}</span></li>
        <li>${icon("code")}<span>${esc(d.hero.trust.openSource)}</span></li>
        <li>${icon("user")}<span>${esc(d.hero.trust.noAccount)}</span></li>
      </ul>
    </div>
    <div class="wrap">
      <figure class="hero-art reveal">
        <span class="hero-art-glow" aria-hidden="true"></span>
        <span class="hero-art-frame"><img src="../art/hero.svg" alt="${esc(d.hero.art)}" width="1200" height="440" /></span>
      </figure>
      <dl class="facts">
        ${FACTS.map(
          (k, i) => `<div class="fact reveal" data-hue="${HUES[i % 3]}">
            <dt>${esc(d.facts[k].value)}</dt>
            <dd>${esc(d.facts[k].label)}</dd>
          </div>`,
        ).join("")}
      </dl>
    </div>
  </section>`;
}

function story(d) {
  const s = d.story;
  return `<section class="section" id="story" aria-labelledby="story-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "story-title")}
      <ol class="chapters">
        ${CHAPTERS.map((k, i) => {
          const c = s.chapters[k];
          return `<li class="chapter${i % 2 ? " flip" : ""}" data-hue="${HUES[i % 3]}">
            <span class="node" aria-hidden="true"></span>
            <figure class="chapter-art reveal"><span class="frame"><img src="../art/${k}.svg" alt="${esc(c.art)}" width="480" height="360" loading="lazy" decoding="async" /></span></figure>
            <div class="chapter-text reveal">
              <span class="numeral" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>
              <p class="kicker">${esc(c.kicker)}</p>
              <h3 class="h3">${esc(c.title)}</h3>
              <p class="body">${esc(c.body)}</p>
              <blockquote class="note">${esc(c.note)}</blockquote>
            </div>
          </li>`;
        }).join("")}
      </ol>
    </div>
  </section>`;
}

function manifesto(d) {
  return `<section class="manifesto" aria-label="${esc(d.manifesto.line2)}">
    <div class="wrap manifesto-in reveal">
      <span class="manifesto-mark" aria-hidden="true"><i></i><img src="../assets/gem.svg" alt="" width="18" height="26" /><i></i></span>
      <p class="manifesto-l1">${esc(d.manifesto.line1)}</p>
      <p class="manifesto-l2">${esc(d.manifesto.line2)}</p>
    </div>
  </section>`;
}

function audience(d) {
  const s = d.audience;
  return `<section class="section" aria-labelledby="audience-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "audience-title")}
      <ul class="grid2">
        ${AUDIENCE.map(
          ([k, ic], i) => `<li class="card audience reveal" data-spot data-hue="${HUES[i % 3]}">
            ${badge(ic, HUES[i % 3], "lg")}
            <div>
              <h3 class="h4">${esc(s.items[k].title)}</h3>
              <p>${esc(s.items[k].body)}</p>
            </div>
          </li>`,
        ).join("")}
      </ul>
    </div>
  </section>`;
}

function keeps(d) {
  const s = d.keeps;
  return `<section class="section" id="keeps" aria-labelledby="keeps-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "keeps-title")}
      <ul class="grid5">
        ${KEEPS.map(
          (k, i) => `<li class="card facet reveal" data-spot>
            ${badge(k, HUES[i % 3])}
            <h3 class="h4">${esc(s.items[k].title)}</h3>
            <p>${esc(s.items[k].body)}</p>
          </li>`,
        ).join("")}
      </ul>
    </div>
  </section>`;
}

function showcase(d) {
  const s = d.app;
  return `<section class="section" id="app" aria-labelledby="app-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "app-title")}
      <div class="show reveal" data-show>
        <div class="tabs-wrap">
          <div class="tabs" role="tablist" aria-labelledby="app-title">
            <span class="tab-ind" aria-hidden="true"></span>
            ${TABS.map(
              (k, i) => `<button type="button" role="tab" id="tab-${k}" aria-controls="panel-${k}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${esc(s.tabs[k].label)}</button>`,
            ).join("")}
          </div>
        </div>
        <div class="screen-wrap">
          <span class="screen-glow" aria-hidden="true"></span>
          <div class="screen">
            <div class="screen-bar" aria-hidden="true"><i></i><i></i><i></i><span>BlackShard</span></div>
            <div class="screen-stage">
              ${TABS.map(
                (k, i) => `<figure role="tabpanel" id="panel-${k}" aria-labelledby="tab-${k}" class="panel${i === 0 ? " on" : ""}"${i === 0 ? "" : " hidden"}>
                  <img src="../screens/${k}.jpg" alt="${esc(s.tabs[k].title)}" width="1680" height="1054" ${i === 0 ? "" : 'loading="lazy"'} />
                </figure>`,
              ).join("")}
            </div>
          </div>
        </div>
        <div class="captions">
          ${TABS.map(
            (k, i) => `<div class="caption" data-caption="${k}"${i === 0 ? "" : " hidden"}>
              <h3 class="h3">${esc(s.tabs[k].title)}</h3>
              <p class="body">${esc(s.tabs[k].body)}</p>
            </div>`,
          ).join("")}
          <p class="fine">${esc(s.demo)}</p>
        </div>
      </div>
    </div>
  </section>`;
}

function flow(d) {
  const s = d.flow;
  return `<section class="section" aria-labelledby="flow-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, "", "flow-title")}
      <ol class="steps">
        ${STEPS.map(
          (k, i) => `<li class="step reveal" data-hue="${HUES[i % 3]}">
            <span class="step-n">${String(i + 1).padStart(2, "0")}</span>
            <h3 class="h4">${esc(s.steps[k].title)}</h3>
            <p>${esc(s.steps[k].body)}</p>
          </li>`,
        ).join("")}
      </ol>
    </div>
  </section>`;
}

function connect(d) {
  const s = d.connect;
  return `<section class="section" id="connect" aria-labelledby="connect-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "connect-title")}
      <ul class="grid2">
        ${CONNECT.map(
          ([k, ic], i) => `<li class="card audience reveal" data-spot data-hue="${HUES[i % 3]}">
            ${badge(ic, HUES[i % 3], "lg")}
            <div>
              <h3 class="h4">${esc(s.items[k].title)}</h3>
              <p>${esc(s.items[k].body)}</p>
            </div>
          </li>`,
        ).join("")}
      </ul>
      <aside class="responsible reveal">
        ${badge("shield", "pink")}
        <div>
          <p>${esc(s.note)}</p>
        </div>
      </aside>
    </div>
  </section>`;
}

function principles(d) {
  const s = d.principles;
  return `<section class="section" aria-labelledby="principles-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, "", "principles-title")}
      <ul class="grid3">
        ${PRINCIPLES.map(
          (k, i) => `<li class="card principle reveal" data-spot data-hue="${HUES[i % 3]}">
            ${badge(k, HUES[i % 3], "lg")}
            <h3 class="h4">${esc(s.items[k].title)}</h3>
            <p>${esc(s.items[k].body)}</p>
          </li>`,
        ).join("")}
      </ul>
    </div>
  </section>`;
}

function free(d) {
  const s = d.free;
  return `<section class="section" id="free" aria-labelledby="free-title">
    <div class="wrap">
      <div class="free reveal">
        <div class="free-main">
          <p class="kicker">${esc(s.kicker)}</p>
          <h2 class="h2" id="free-title"><span class="gradient">${esc(s.title)}</span></h2>
          <p class="lead">${esc(s.body)}</p>
          <ul class="checks">
            ${FREE_POINTS.map((k) => `<li><span class="check">${icon("check")}</span><span>${esc(s.points[k])}</span></li>`).join("")}
          </ul>
        </div>
        <div class="free-side">
          <div class="price">
            <span class="price-v">${esc(s.price)}</span>
            <span class="price-l">${esc(s.priceLabel)}</span>
          </div>
          <aside class="free-note">
            <h3 class="h4">${icon("info")}<span>${esc(s.noteTitle)}</span></h3>
            <p>${esc(s.note)}</p>
          </aside>
        </div>
      </div>
    </div>
  </section>`;
}

function orderField(s, f, form = "memento") {
  const label = s.fields[f.key];
  const id = `order-${form}-${f.key}`;
  const placeholder = s.placeholders[f.key] ? ` placeholder="${esc(s.placeholders[f.key])}"` : "";
  const limit = f.type === "number" ? ` min="${f.min}" max="${f.maxValue}" step="1" inputmode="numeric"` : f.max ? ` maxlength="${f.max}"` : "";
  const common = `id="${id}" name="${esc(label)}" data-field="${f.key}" autocomplete="${f.autocomplete}"${limit}${f.required ? " required" : ""}`;
  const control =
    f.type === "textarea"
      ? `<textarea ${common}${placeholder} rows="${f.rows}"></textarea>`
      : f.type === "select"
        ? `<select ${common}>${Object.entries(s.options[f.key]).map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("")}</select>`
        : `<input ${common}${placeholder} type="${f.type}"${f.type === "email" ? ' spellcheck="false"' : ""} />`;
  return `<div class="field${f.wide ? " wide" : ""}">
    <label for="${id}">${esc(label)}${f.required ? "" : ` <span class="field-opt">${esc(s.optional)}</span>`}</label>
    ${control}
  </div>`;
}

function memento(d) {
  const s = d.memento;
  const o = s.order;
  return `<section class="section" id="memento" aria-labelledby="memento-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "memento-title")}
      <figure class="memento-art reveal">
        <span class="memento-glow" aria-hidden="true"></span>
        <span class="memento-frame"><img src="../assets/memento.jpg" alt="${esc(s.art)}" width="1670" height="939" loading="lazy" decoding="async" /></span>
        <figcaption class="fine">${esc(s.caption)}</figcaption>
      </figure>
      <div class="memento">
        <div class="memento-info">
          <ul class="memento-points">
            ${MEMENTO_POINTS.map(
              ([k, ic], i) => `<li class="memento-point reveal" data-hue="${HUES[i % 3]}">
                ${badge(ic, HUES[i % 3])}
                <div>
                  <h3 class="h4">${esc(s.points[k].title)}</h3>
                  <p>${esc(s.points[k].body)}</p>
                </div>
              </li>`,
            ).join("")}
          </ul>
          <aside class="free-note reveal">
            <h3 class="h4">${icon("info")}<span>${esc(s.noteTitle)}</span></h3>
            <p>${esc(s.note)}</p>
          </aside>
        </div>
        <div class="order reveal" id="order">
          <div class="order-head">
            <h3 class="h3">${esc(o.title)}</h3>
            <p class="order-price"><span class="order-price-v">${esc(o.price)}</span><span class="order-price-l">${esc(o.priceLabel)}</span></p>
          </div>
          <form class="order-form" data-order="memento" action="mailto:${EMAIL}?subject=${encodeURIComponent(o.mail.subject)}" method="post" enctype="text/plain">
            <div class="fields">${ORDER_FIELDS.map((f) => orderField(o, f, "memento")).join("")}</div>
            <button type="submit" class="btn btn-primary btn-lg order-submit">${icon("mail")}<span>${esc(o.submit)}</span></button>
            <p class="order-privacy">${icon("lock")}<span>${esc(o.privacy)}</span></p>
          </form>
          ${orderSent(o, "memento")}
        </div>
      </div>
    </div>
  </section>`;
}

function orderSent(o, form) {
  return `<div class="order-sent" data-order-sent="${form}" role="status" tabindex="-1" hidden>
            <span class="check">${icon("check")}</span>
            <h4 class="h4">${esc(o.sent.title)}</h4>
            <p>${esc(o.sent.body)} <a href="mailto:${EMAIL}" data-order-mail>${EMAIL}</a></p>
            <div class="order-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-order-copy>${icon("copy")}<span data-order-copy-label>${esc(o.sent.copy)}</span></button>
              <button type="button" class="btn btn-ghost btn-sm" data-order-again>${icon("mail")}<span>${esc(o.sent.again)}</span></button>
            </div>
          </div>`;
}

function interview(d) {
  const s = d.interview;
  const o = s.order;
  return `<section class="section" id="interview" aria-labelledby="interview-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "interview-title")}
      <div class="memento">
        <div class="memento-info">
          <ul class="memento-points">
            ${INTERVIEW_POINTS.map(
              ([k, ic], i) => `<li class="memento-point reveal" data-hue="${HUES[i % 3]}">
                ${badge(ic, HUES[i % 3])}
                <div>
                  <h3 class="h4">${esc(s.points[k].title)}</h3>
                  <p>${esc(s.points[k].body)}</p>
                </div>
              </li>`,
            ).join("")}
          </ul>
          <aside class="free-note reveal">
            <h3 class="h4">${icon("info")}<span>${esc(s.noteTitle)}</span></h3>
            <p>${esc(s.note)}</p>
          </aside>
        </div>
        <div class="order reveal" id="interview-order">
          <div class="order-head">
            <h3 class="h3">${esc(o.title)}</h3>
            <p class="order-price"><span class="order-price-v">${esc(o.price)}</span><span class="order-price-l">${esc(o.priceLabel)}</span></p>
          </div>
          <form class="order-form" data-order="interview" action="mailto:${EMAIL}?subject=${encodeURIComponent(o.mail.subject)}" method="post" enctype="text/plain">
            <div class="fields">${INTERVIEW_FIELDS.map((f) => orderField(o, f, "interview")).join("")}</div>
            <button type="submit" class="btn btn-primary btn-lg order-submit">${icon("mail")}<span>${esc(o.submit)}</span></button>
            <p class="order-privacy">${icon("lock")}<span>${esc(o.privacy)}</span></p>
          </form>
          ${orderSent(o, "interview")}
        </div>
      </div>
    </div>
  </section>`;
}

function collective(d) {
  const s = d.collective;
  return `<section class="section" id="collective" aria-labelledby="collective-title">
    <div class="wrap">
      <div class="vision">
        <figure class="vision-art reveal">
          <span class="halo" aria-hidden="true"></span>
          <span class="frame"><img src="../art/collective.svg" alt="${esc(s.art)}" width="480" height="360" loading="lazy" decoding="async" /></span>
        </figure>
        <div class="vision-text reveal">
          <p class="kicker">${esc(s.kicker)}<span class="soon">${esc(s.badge)}</span></p>
          <h2 class="h2" id="collective-title">${esc(s.title)}</h2>
          <p class="lead">${esc(s.body)}</p>
          <blockquote class="note">${esc(s.note)}</blockquote>
        </div>
      </div>
      <header class="head cx-head reveal">
        <p class="kicker">${esc(s.offer.kicker)}</p>
        <h3 class="h2">${esc(s.offer.title)}</h3>
        <p class="lead">${esc(s.offer.body)}</p>
      </header>
      <ul class="grid4 cx-grid">
        ${COLLECTIVE.map(
          ([k, ic], i) => `<li class="card facet reveal" data-spot>
            ${badge(ic, HUES[i % 3])}
            <h4 class="h4">${esc(s.items[k].title)}</h4>
            <p>${esc(s.items[k].body)}</p>
          </li>`,
        ).join("")}
      </ul>
      <div class="cx-trust reveal">
        <div class="cx-trust-head">
          <p class="kicker">${esc(s.trust.kicker)}</p>
          <h3 class="h3">${esc(s.trust.title)}</h3>
        </div>
        <ul class="cx-trust-list">
          ${TRUST.map(
            ([k, ic], i) => `<li data-hue="${HUES[i % 3]}">
              ${badge(ic, HUES[i % 3])}
              <h4 class="h4">${esc(s.trust.items[k].title)}</h4>
              <p>${esc(s.trust.items[k].body)}</p>
            </li>`,
          ).join("")}
        </ul>
        <p class="cx-trust-foot">${icon("eye")}<span>${esc(s.trust.footnote)}</span></p>
      </div>
      <aside class="free-note cx-note reveal">
        <h3 class="h4">${icon("info")}<span>${esc(s.cost.title)}</span></h3>
        <p>${esc(s.cost.body)}</p>
      </aside>
    </div>
  </section>`;
}

function worldShot(key, alt, lang, eager = false) {
  const shot = WORLD_SHOTS[key];
  const src = shot.by?.[lang] ?? shot.src;
  const position = shot.position ? ` style="object-position:${shot.position}"` : "";
  return `<img src="../screens/${src}" alt="${esc(alt)}" width="${shot.width}" height="${shot.height}"${eager ? "" : ' loading="lazy"'} decoding="async"${position} />`;
}

function world(d) {
  const s = d.world;
  const g = s.get;
  return `<section class="section" id="world" aria-labelledby="world-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "world-title")}
      <figure class="world-hero reveal">
        <div class="screen-wrap">
          <span class="screen-glow" aria-hidden="true"></span>
          <div class="screen">
            <div class="screen-bar" aria-hidden="true"><i></i><i></i><i></i><span>Engram World</span></div>
            <div class="world-stage">${worldShot("overview", s.screen, d.meta.code)}</div>
          </div>
        </div>
        <figcaption class="fine">${esc(s.caption)}</figcaption>
      </figure>
      <div class="world-about">
        ${["what", "why"]
          .map(
            (k, i) => `<div class="world-about-text reveal" data-hue="${HUES[i % 3]}">
          <h3 class="h3">${esc(s[k].title)}</h3>
          <p class="body">${esc(s[k].body)}</p>
        </div>`,
          )
          .join("")}
      </div>
      <aside class="free-note world-mind reveal">
        <h3 class="h4">${icon("info")}<span>${esc(s.mind.title)}</span></h3>
        <p>${esc(s.mind.body)}</p>
      </aside>
      <ul class="world-features">
        ${WORLD_FEATURES.map(
          (k, i) => `<li class="card world-feature reveal" data-spot data-hue="${HUES[i % 3]}">
          <span class="world-shot">${worldShot(k, s.features[k].alt, d.meta.code)}</span>
          <div class="world-feature-text">
            <h3 class="h4">${esc(s.features[k].title)}</h3>
            <p>${esc(s.features[k].body)}</p>
          </div>
        </li>`,
        ).join("")}
      </ul>
      <ul class="grid4 world-points">
        ${WORLD_POINTS.map(
          ([k, ic], i) => `<li class="card facet reveal" data-spot>
          ${badge(ic, HUES[i % 3])}
          <h3 class="h4">${esc(s.points[k].title)}</h3>
          <p>${esc(s.points[k].body)}</p>
        </li>`,
        ).join("")}
      </ul>
      <div class="world-get reveal" id="world-get">
        <div class="world-get-row" data-world-source>
          ${badge("box", "cyan", "lg")}
          <div class="world-get-text">
            <h3 class="h4">${esc(g.source.title)}</h3>
            <p>${esc(g.source.body)}</p>
          </div>
          <a class="btn btn-ghost" href="${WORLD_README}#installation" target="_blank" rel="noopener noreferrer">${GITHUB_MARK}<span>${esc(g.source.button)}</span></a>
        </div>
        <div class="world-get-dl" data-world-download hidden>
          <div class="world-get-row">
            ${badge("download", "violet", "lg")}
            <div class="world-get-text">
              <h3 class="h4">${esc(g.download.title)}<span class="version" data-world-version hidden></span></h3>
              <p>${esc(g.download.body)}</p>
            </div>
          </div>
          <div class="world-get-buttons">
            ${PLATFORMS.map((k) => `<a class="btn btn-primary" href="${WORLD_RELEASES}" data-world-asset="${k}">${icon("download")}<span>${esc(d.download.platforms[k].name)}</span></a>`).join("")}
          </div>
          <p class="dl-meta">
            <a href="${WORLD_RELEASES}" target="_blank" rel="noopener noreferrer" data-world-notes>${esc(g.download.notes)}${icon("arrow")}</a>
            <a href="${WORLD_README}" target="_blank" rel="noopener noreferrer">${GITHUB_MARK}<span>${esc(g.download.guide)}</span></a>
          </p>
        </div>
      </div>
      <div class="world-faq">
        <h3 class="h3 reveal">${esc(s.faq.title)}</h3>
        <div class="faq">
          ${Object.keys(s.faq.items)
            .map(
              (k) => `<details class="qa reveal">
            <summary><span>${esc(s.faq.items[k].q)}</span><span class="qa-i">${icon("plus")}</span></summary>
            <div class="qa-a"><p>${esc(s.faq.items[k].a)}</p></div>
          </details>`,
            )
            .join("")}
        </div>
      </div>
    </div>
  </section>`;
}

function download(d) {
  const s = d.download;
  return `<section class="section" id="download" aria-labelledby="download-title">
    <div class="wrap">
      ${sectionHead(s.kicker, s.title, s.body, "download-title")}
      <ul class="grid3 platforms">
        ${PLATFORMS.map(
          (k, i) => `<li class="card platform reveal" data-spot data-platform="${k}">
            <span class="detected-tag" hidden>${esc(s.detected)}</span>
            ${badge(k, HUES[i % 3], "lg")}
            <h3 class="h4">${esc(s.platforms[k].name)}</h3>
            <p>${esc(s.platforms[k].detail)}</p>
            <a class="btn btn-primary" href="${RELEASES_URL}" data-download="${k}">${icon("download")}<span>${esc(s.button)}</span></a>
          </li>`,
        ).join("")}
      </ul>
      <p class="dl-meta reveal">
        <span class="version" data-version hidden></span>
        <a href="${RELEASES_URL}" target="_blank" rel="noopener noreferrer">${esc(s.all)}${icon("arrow")}</a>
        <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">${GITHUB_MARK}<span>${esc(s.source)}</span></a>
      </p>
    </div>
  </section>`;
}

function faq(d) {
  const s = d.faq;
  return `<section class="section" id="faq" aria-labelledby="faq-title">
    <div class="wrap narrow">
      ${sectionHead(s.kicker, s.title, "", "faq-title")}
      <div class="faq">
        ${Object.keys(s.items)
          .map(
            (k) => `<details class="qa reveal">
              <summary><span>${esc(s.items[k].q)}</span><span class="qa-i">${icon("plus")}</span></summary>
              <div class="qa-a"><p>${esc(s.items[k].a)}</p></div>
            </details>`,
          )
          .join("")}
      </div>
      <aside class="responsible reveal">
        ${badge("shield", "violet")}
        <div>
          <h3 class="h4">${esc(d.responsible.title)}</h3>
          <p>${esc(d.responsible.body)}</p>
        </div>
      </aside>
    </div>
  </section>`;
}

function closing(d) {
  const s = d.closing;
  return `<section class="closing" aria-labelledby="closing-title">
    <div class="wrap closing-in reveal">
      <span class="closing-halo" aria-hidden="true"><img class="closing-gem" src="../assets/gem.svg" alt="" width="84" height="120" /></span>
      <h2 class="h2 display" id="closing-title">${esc(s.title)}</h2>
      <p class="lead">${esc(s.body)}</p>
      <a class="btn btn-primary btn-lg" href="#download">${icon("download")}<span>${esc(s.button)}</span></a>
    </div>
  </section>`;
}

function footer(d, languages) {
  const f = d.footer;
  const year = new Date().getUTCFullYear();
  return `<footer class="footer">
    <div class="wrap">
      <div class="footer-in">
        <div class="footer-brand">
          <a class="brand" href="#top" aria-label="${esc(d.a11y.home)}"><span class="brand-gem"><img src="../assets/gem.svg" alt="" width="22" height="32" /></span><span class="brand-name">BlackShard</span></a>
          <p class="footer-tag">${esc(f.tagline)}</p>
          <p class="fine">${esc(f.madeBy)}</p>
        </div>
        <div class="footer-col">
          <h3>${esc(f.project)}</h3>
          <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">${esc(f.github)}</a>
          <a href="${RELEASES_URL}" target="_blank" rel="noopener noreferrer">${esc(f.releases)}</a>
          <a href="${REPO_URL}/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">${esc(f.license)}</a>
        </div>
        <div class="footer-col">
          <h3>${esc(f.contact)}</h3>
          <a href="mailto:${EMAIL}">${EMAIL}</a>
          <a href="${LINKEDIN}" target="_blank" rel="noopener noreferrer">${esc(f.linkedin)}</a>
          <a href="${GITHUB_PROFILE}" target="_blank" rel="noopener noreferrer">github.com/egedursun</a>
        </div>
      </div>
      <div class="footer-base">
        <p class="fine">© ${year} Ege Dogan Dursun · ${esc(f.license)} · ${esc(f.free)}</p>
        ${languageMenu(d, languages, "foot")}
      </div>
    </div>
  </footer>`;
}

export function renderPage(d, languages) {
  const url = `${SITE_URL}/${d.meta.code}/`;
  const alternates = languages
    .map((l) => `<link rel="alternate" hreflang="${l.code}" href="${SITE_URL}/${l.code}/" />`)
    .join("\n    ");
  const runtime = {
    forOs: d.download.forOs,
    version: d.download.version,
    os: Object.fromEntries(PLATFORMS.map((k) => [k, d.download.platforms[k].name])),
    orders: {
      memento: {
        email: EMAIL,
        subject: d.memento.order.mail.subject,
        greeting: d.memento.order.mail.greeting,
        priceLabel: d.memento.order.mail.price,
        price: d.memento.order.price,
        fields: d.memento.order.fields,
        options: {},
        copy: d.memento.order.sent.copy,
        copied: d.memento.order.sent.copied,
      },
      interview: {
        email: EMAIL,
        subject: d.interview.order.mail.subject,
        greeting: d.interview.order.mail.greeting,
        priceLabel: d.interview.order.mail.price,
        price: d.interview.order.mail.priceValue,
        fields: d.interview.order.fields,
        options: d.interview.order.options,
        copy: d.interview.order.sent.copy,
        copied: d.interview.order.sent.copied,
      },
    },
  };
  return `<!doctype html>
<html lang="${d.meta.code}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <script>document.documentElement.classList.add("js")</script>
    <title>${esc(d.meta.title)}</title>
    <meta name="description" content="${esc(d.meta.description)}" />
    <meta name="theme-color" content="#07070b" />
    <meta name="color-scheme" content="dark" />
    <link rel="canonical" href="${url}" />
    ${alternates}
    <link rel="alternate" hreflang="x-default" href="${SITE_URL}/" />
    <link rel="icon" type="image/svg+xml" href="../assets/icon.svg" />
    <link rel="apple-touch-icon" href="../assets/icon-180.png" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="BlackShard" />
    <meta property="og:title" content="${esc(d.meta.title)}" />
    <meta property="og:description" content="${esc(d.meta.description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:locale" content="${d.meta.locale}" />
    <meta property="og:image" content="${SITE_URL}/assets/og-${d.meta.code}.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(d.meta.title)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(d.meta.title)}" />
    <meta name="twitter:description" content="${esc(d.meta.description)}" />
    <meta name="twitter:image" content="${SITE_URL}/assets/og-${d.meta.code}.jpg" />
    <link rel="preload" as="image" href="../art/hero.svg" />
    <link rel="stylesheet" href="../assets/site.css" />
    <script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "BlackShard",
      operatingSystem: "macOS, Windows, Linux",
      applicationCategory: "LifestyleApplication",
      description: d.meta.description,
      url,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      license: "https://www.apache.org/licenses/LICENSE-2.0",
      author: { "@type": "Person", name: "Ege Dogan Dursun" },
    })}</script>
  </head>
  <body>
    <a class="skip" href="#main">${esc(d.a11y.skip)}</a>
    <div class="ambient" aria-hidden="true"><span class="stars"></span><span class="stars stars-2"></span></div>
    ${header(d, languages)}
    <main id="main">
      ${hero(d)}
      ${story(d)}
      ${manifesto(d)}
      ${keeps(d)}
      ${showcase(d)}
      ${flow(d)}
      ${connect(d)}
      ${audience(d)}
      ${principles(d)}
      ${free(d)}
      ${interview(d)}
      ${memento(d)}
      ${collective(d)}
      ${world(d)}
      ${download(d)}
      ${faq(d)}
      ${closing(d)}
    </main>
    ${footer(d, languages)}
    <script type="application/json" id="site-i18n">${JSON.stringify(runtime).replace(/</g, "\\u003c")}</script>
    <script src="../assets/releases.js" defer></script>
    <script src="../assets/site.js" defer></script>
  </body>
</html>
`;
}

export function renderRoot(languages, fallback) {
  const codes = JSON.stringify(languages.map((l) => l.code));
  const intro = languages
    .map((l) => `<section lang="${l.code}"><h2><a href="./${l.code}/" hreflang="${l.code}">${esc(l.title)}</a></h2><p>${esc(l.description)}</p><p><a href="./${l.code}/" hreflang="${l.code}">${esc(l.name)}</a></p></section>`)
    .join("\n      ");
  const main = languages.find((l) => l.code === fallback) ?? languages[0];
  const alternates = languages.map((l) => `<link rel="alternate" hreflang="${l.code}" href="${SITE_URL}/${l.code}/" />`).join("\n    ");
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>BlackShard</title>
    <meta name="description" content="${esc(main.description)}" />
    <meta name="theme-color" content="#07070b" />
    <link rel="icon" type="image/svg+xml" href="./assets/icon.svg" />
    <link rel="apple-touch-icon" href="./assets/icon-180.png" />
    <link rel="canonical" href="${SITE_URL}/${fallback}/" />
    ${alternates}
    <link rel="alternate" hreflang="x-default" href="${SITE_URL}/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="BlackShard" />
    <meta property="og:title" content="${esc(main.title)}" />
    <meta property="og:description" content="${esc(main.description)}" />
    <meta property="og:url" content="${SITE_URL}/" />
    <meta property="og:locale" content="${main.locale}" />
    ${languages.filter((l) => l.code !== main.code).map((l) => `<meta property="og:locale:alternate" content="${l.locale}" />`).join("\n    ")}
    <meta property="og:image" content="${SITE_URL}/assets/og-${main.code}.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(main.title)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(main.title)}" />
    <meta name="twitter:description" content="${esc(main.description)}" />
    <meta name="twitter:image" content="${SITE_URL}/assets/og-${main.code}.jpg" />
    <style>html,body{margin:0;min-height:100%;background:#07070b;color:#a9a8be;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}body{display:grid;place-items:center;min-height:100vh}a{color:#c4b5fd}main{max-width:36rem;padding:2rem 1rem}h2{font-size:1.1rem;color:#e7e6f2}</style>
    <script>
      (function () {
        var codes = ${codes};
        var pick = null;
        try { pick = localStorage.getItem("blackshard.site.language"); } catch (e) {}
        if (codes.indexOf(pick) < 0) {
          pick = null;
          var prefs = navigator.languages || [navigator.language || ""];
          for (var i = 0; i < prefs.length && !pick; i++) {
            var base = String(prefs[i]).toLowerCase().split("-")[0];
            if (codes.indexOf(base) >= 0) pick = base;
          }
        }
        location.replace("./" + (pick || "${fallback}") + "/" + location.hash);
      })();
    </script>
  </head>
  <body>
    <noscript>
      <main>
      ${intro}
      </main>
    </noscript>
  </body>
</html>
`;
}
