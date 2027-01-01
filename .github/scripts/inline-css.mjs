// CSS přímo do <head>: při nasazení nahradí odkazy na místní styly
// (<link rel="stylesheet" href="/css/…">, styles.css) jedním <style> s jejich
// zmenšeným obsahem. Stránka pak nečeká na žádný další soubor (nic neblokuje
// vykreslení) a po dočtení stylů nic neposkočí. Celé CSS webu má po kompresi ~7 kB.
// V gitu zůstávají stránky s obyčejnými <link>, upravuje se jen kopie
// v GitHub Actions těsně před nahráním (viz .github/workflows/deploy.yml).
//
// Použití: node .github/scripts/inline-css.mjs [složka webu]   (výchozí: aktuální složka)
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { transform } from "lightningcss";

const root = path.resolve(process.argv[2] || ".");
// odkaz na místní styl: href="/css/x.css?v=…", "styles.css", "/styles.css?v=…"
const LINK = /[ \t]*<link rel="stylesheet" href="(\/?(?:css\/)?[\w.-]+\.css)(?:\?[^"]*)?"\s*\/?>\n?/g;

const cache = new Map();
async function minified(href) {
  if (!cache.has(href)) {
    const file = path.join(root, href.replace(/^\//, ""));
    const { code } = transform({ filename: file, code: await readFile(file), minify: true });
    cache.set(href, code.toString());
  }
  return cache.get(href);
}

const pages = (await readdir(root)).filter((f) => f.endsWith(".html"));
for (const page of pages) {
  const file = path.join(root, page);
  const html = await readFile(file, "utf8");
  const hrefs = [...html.matchAll(LINK)].map((m) => m[1]);
  if (!hrefs.length) continue;
  // všechny styly ve stejném pořadí na místo prvního odkazu
  const css = (await Promise.all(hrefs.map(minified))).join("");
  let first = true;
  const out = html.replace(LINK, (m) => {
    if (!first) return "";
    first = false;
    const indent = m.match(/^[ \t]*/)[0];
    return `${indent}<style>${css}</style>\n`;
  });
  await writeFile(file, out);
  console.log(`CSS v <head>: ${page} (${hrefs.join(", ")})`);
}
