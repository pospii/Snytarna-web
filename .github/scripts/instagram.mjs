// Poslední příspěvky z Instagramu do webu (spouští .github/workflows/instagram.yml).
//
// Instagram API s přihlášením přes Instagram (profesionální účet), oprávnění
// instagram_business_basic. Token čteme jen z proměnných prostředí (GitHub secrets),
// do webu se nikdy nedostane: ukládáme jen zmenšené obrázky, odkazy a popisky.
//
//  1. Stáhne posledních POCET příspěvků (GET graph.instagram.com/<verze>/<IG_USER_ID>/media).
//  2. Obrázky zmenší na čtverec 480 × 480 px (WebP) do images/instagram/<id>.webp,
//     obrázky starších příspěvků smaže.
//  3. Data uloží do data/instagram.json a vygeneruje HTML mezi značkami
//     <!-- instagram:start --> a <!-- instagram:end --> v index.html.
//
// Proměnné: IG_ACCESS_TOKEN (povinná), IG_USER_ID (volitelná, jinak „me“).
// Bez tokenu skript nic nemění a skončí bez chyby.
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

// verze API platí zhruba 2 roky (v27.0 z 4. 11. 2026), pak ji stačí zvýšit
const API = "https://graph.instagram.com/v27.0";
const POCET = 9;
const PROFIL = "https://www.instagram.com/snytarna/";

const root = path.resolve(process.argv[2] || ".");
const imgDir = path.join(root, "images/instagram");
const jsonFile = path.join(root, "data/instagram.json");
const indexFile = path.join(root, "index.html");

const token = (process.env.IG_ACCESS_TOKEN || "").trim();
const userId = (process.env.IG_USER_ID || "").trim() || "me";

if (!token) {
  console.log("::notice::Secret IG_ACCESS_TOKEN není nastavený, příspěvky z Instagramu nestahuji.");
  process.exit(0);
}

// Chyba API: přechodné výpadky (síť, 5xx, limit) jen jako varování, ostatní
// (neplatný nebo prošlý token, chybějící oprávnění) shodí běh, ať o nich víme.
class ApiError extends Error {
  constructor(message, transient) {
    super(message);
    this.transient = transient;
  }
}

async function getJson(url) {
  let res;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new ApiError(`síťová chyba: ${e.message}`, true);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const err = body.error || {};
    const transient = res.status >= 500 || res.status === 429 || [1, 2, 4, 17, 341].includes(err.code);
    // zpráva z API token neobsahuje, URL s tokenem nikdy nevypisujeme
    throw new ApiError(`HTTP ${res.status}, ${err.type || ""} ${err.code || ""}: ${err.message || "neznámá chyba"}`, transient);
  }
  return body;
}

async function fetchPosts() {
  const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
  const url = `${API}/${encodeURIComponent(userId)}/media?fields=${fields}&limit=${POCET + 6}&access_token=${encodeURIComponent(token)}`;
  const { data = [] } = await getJson(url);
  const posts = [];
  for (const m of data) {
    // u videa náhled, u fotek a alb (první fotka) media_url
    const image = m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url;
    if (!image || !m.permalink) continue;
    posts.push({
      id: String(m.id).replace(/\D/g, ""),
      permalink: m.permalink,
      type: m.media_type,
      date: m.timestamp,
      caption: (m.caption || "").trim(),
      imageUrl: image,
    });
    if (posts.length === POCET) break;
  }
  return posts;
}

async function saveImage(post, existing) {
  const name = `${post.id}.webp`;
  if (!existing.has(name)) {
    const res = await fetch(post.imageUrl);
    if (!res.ok) throw new ApiError(`obrázek příspěvku ${post.id}: HTTP ${res.status}`, true);
    const buf = Buffer.from(await res.arrayBuffer());
    await sharp(buf).rotate().resize(480, 480, { fit: "cover" }).webp({ quality: 74 }).toFile(path.join(imgDir, name));
  }
  return `/images/instagram/${name}`;
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function shortCaption(text, max = 140) {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= max) return oneLine;
  return oneLine.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

function czDate(iso) {
  const d = new Date(iso);
  return `${d.getUTCDate()}. ${d.getUTCMonth() + 1}. ${d.getUTCFullYear()}`;
}

function renderHtml(posts) {
  const follow = `          <p class="ig-follow">
            <a class="btn btn-secondary" href="${PROFIL}" target="_blank" rel="noopener noreferrer">
              <i class="icofont-instagram" aria-hidden="true"></i> Sledujte nás na Instagramu
            </a>
          </p>`;
  if (!posts.length) return follow;
  const items = posts
    .map((p) => {
      const alt = p.caption ? shortCaption(p.caption) : `Příspěvek na Instagramu z ${czDate(p.date)}`;
      const video = p.type === "VIDEO" ? `\n                <span class="ig-badge">Video</span>` : "";
      return `            <li>
              <a class="ig-item" href="${esc(p.permalink)}" target="_blank" rel="noopener noreferrer">
                <img src="${p.image}" alt="${esc(alt)}" width="480" height="480" loading="lazy" decoding="async" />${video}
              </a>
            </li>`;
    })
    .join("\n");
  return `          <ul class="ig-grid">
${items}
          </ul>
${follow}`;
}

async function main() {
  const posts = await fetchPosts();
  if (!posts.length) {
    console.log("::warning::Instagram nevrátil žádné příspěvky s obrázkem, web nechávám beze změny.");
    return;
  }

  await mkdir(imgDir, { recursive: true });
  const existing = new Set((await readdir(imgDir)).filter((f) => f.endsWith(".webp")));
  for (const p of posts) p.image = await saveImage(p, existing);

  // obrázky příspěvků, které už nezobrazujeme
  const keep = new Set(posts.map((p) => `${p.id}.webp`));
  for (const f of existing) if (!keep.has(f)) await rm(path.join(imgDir, f));

  // do JSON jen veřejná data, bez URL z CDN Instagramu (obsahují podpisy a expirují)
  const data = posts.map(({ imageUrl, ...p }) => p);
  await mkdir(path.dirname(jsonFile), { recursive: true });
  await writeFile(jsonFile, JSON.stringify({ profile: PROFIL, posts: data }, null, 2) + "\n");

  const html = await readFile(indexFile, "utf8");
  const re = /(<!-- instagram:start[^>]*-->\n)[\s\S]*?(\n\s*<!-- instagram:end -->)/;
  if (!re.test(html)) throw new Error("V index.html chybí značky <!-- instagram:start --> / <!-- instagram:end -->.");
  await writeFile(indexFile, html.replace(re, (m, a, b) => a + renderHtml(data) + b));
  console.log(`Instagram: ${posts.length} příspěvků (nejnovější ${posts[0].date}).`);
}

main().catch((e) => {
  if (e instanceof ApiError && e.transient) {
    console.log(`::warning::Instagram API je dočasně nedostupné (${e.message}), zkusím to příště.`);
    process.exit(0);
  }
  console.log(`::error::Instagram: ${e.message}`);
  process.exit(1);
});
