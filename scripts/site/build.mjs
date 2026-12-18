import { cpSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { REPO_URL, SITE_URL, renderPage, renderRoot } from "./page.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SITE = join(ROOT, "site");
const OUT = resolve(ROOT, process.argv[2] ?? ".build/site");
const DEFAULT_LANGUAGE = "en";

function keys(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

const dictionaries = readdirSync(join(SITE, "locales"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(join(SITE, "locales", f), "utf8")));

const reference = dictionaries.find((d) => d.meta.code === DEFAULT_LANGUAGE);
if (!reference) throw new Error(`Missing ${DEFAULT_LANGUAGE}.json`);
const expected = new Set(keys(reference));
const problems = dictionaries.flatMap((d) => {
  const actual = new Set(keys(d));
  return [
    ...[...expected].filter((k) => !actual.has(k)).map((k) => `${d.meta.code}: missing ${k}`),
    ...[...actual].filter((k) => !expected.has(k)).map((k) => `${d.meta.code}: unexpected ${k}`),
    ...[...actual].filter((k) => !String(k.split(".").reduce((o, p) => o[p], d)).trim()).map((k) => `${d.meta.code}: empty ${k}`),
  ];
});
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const languages = dictionaries
  .map((d) => ({ code: d.meta.code, name: d.meta.name, title: d.meta.title, description: d.meta.description, locale: d.meta.locale }))
  .sort((a, b) => (a.code === DEFAULT_LANGUAGE ? -1 : b.code === DEFAULT_LANGUAGE ? 1 : a.name.localeCompare(b.name)));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const dir of ["assets", "art", "screens"]) cpSync(join(SITE, dir), join(OUT, dir), { recursive: true });
cpSync(join(ROOT, "design/logo/icon.svg"), join(OUT, "assets/icon.svg"));
cpSync(join(ROOT, "design/logo/gem.svg"), join(OUT, "assets/gem.svg"));

execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["vite", "build", "--config", "vite.mobile.config.ts", "--outDir", join(OUT, "m"), "--emptyOutDir"], { cwd: ROOT, stdio: "inherit" });
renameSync(join(OUT, "m", "mobile.html"), join(OUT, "m", "index.html"));

for (const d of dictionaries) {
  mkdirSync(join(OUT, d.meta.code), { recursive: true });
  writeFileSync(join(OUT, d.meta.code, "index.html"), renderPage(d, languages));
}

const root = renderRoot(languages, DEFAULT_LANGUAGE);
writeFileSync(join(OUT, "index.html"), root);
writeFileSync(join(OUT, "404.html"), root.replace(/\.\//g, `${SITE_URL}/`));
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
writeFileSync(
  join(OUT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${languages
    .map(
      (l) =>
        `  <url><loc>${SITE_URL}/${l.code}/</loc>${languages
          .map((a) => `<xhtml:link rel="alternate" hreflang="${a.code}" href="${SITE_URL}/${a.code}/"/>`)
          .join("")}</url>`,
    )
    .join("\n")}\n</urlset>\n`,
);

console.log(`Built ${languages.map((l) => l.code).join(", ")} into ${OUT} (${REPO_URL})`);
