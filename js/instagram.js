document.addEventListener("DOMContentLoaded", () => {
  const feed = document.querySelector("[data-ig-feed]");
  if (!feed) return;

  const grid = feed.querySelector(".ig-grid");

  function renderItem(item) {
    const link = document.createElement("a");
    link.className = "ig-item";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    const img = document.createElement("img");
    img.src = item.image;
    img.alt = item.caption || "Příspěvek Šnytárny na Instagramu";
    img.loading = "lazy";
    img.decoding = "async";
    link.appendChild(img);

    if (item.type === "VIDEO") {
      const badge = document.createElement("span");
      badge.className = "ig-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = "▶";
      link.appendChild(badge);
    }

    return link;
  }

  // když feed nejde načíst, zůstane jen tlačítko na profil
  fetch("/ig/feed.php")
    .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
    .then((data) => {
      const items = (data.items || []).slice(0, 6);
      if (!items.length) return;
      items.forEach((item) => grid.appendChild(renderItem(item)));
      grid.hidden = false;
    })
    .catch(() => {});
});
