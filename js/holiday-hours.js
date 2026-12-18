// Sváteční otevírací doba.
// Seznam níže řídí vyskakovací okno na úvodní stránce, kartu v Aktualitách a na Kontaktu
// i stav „Dnes“ v úvodu (js/opening-hours.js). Po posledním dni se vše samo skryje.
// Den bez "open" = zavřeno, den bez "close" = otevřeno od daného času,
// "suffix" se jen připíše za čas (např. otazníky, když ještě není jisté).
window.SNYTARNA_HOLIDAY = {
  id: "vanoce-2026",
  title: "Vánoční otevírací doba",
  showFrom: "2026-12-01",
  days: [
    { date: "2026-12-22", open: "16:00", close: "23:00" },
    { date: "2026-12-23" },
    { date: "2026-12-24", open: "20:00", close: "24:00" },
    { date: "2026-12-25" },
    { date: "2026-12-26", open: "14:00", close: "23:00" },
    { date: "2026-12-27" },
    { date: "2026-12-28" },
    { date: "2026-12-29", open: "16:00", close: "23:00" },
    { date: "2026-12-30", open: "16:00", close: "23:00" },
    { date: "2026-12-31", open: "16:00", close: "22:00", suffix: " ???" },
    { date: "2027-01-01", open: "16:00", close: "23:00", note: "Novoroční česnečka" },
    { date: "2027-01-02", open: "16:00", close: "23:00" },
  ],
};

document.addEventListener("DOMContentLoaded", () => {
  const holiday = window.SNYTARNA_HOLIDAY;
  const days = holiday.days;
  const WEEKDAYS = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];
  const STORAGE_KEY = `snytarna-${holiday.id}-zavreno`;

  const pad = (n) => String(n).padStart(2, "0");
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  // ISO data jdou porovnávat jako text
  if (today < holiday.showFrom || today > days[days.length - 1].date) return;

  function buildList() {
    const list = document.createElement("dl");
    list.className = "hours-list holiday-list";

    days.forEach((day) => {
      const [y, m, d] = day.date.split("-").map(Number);
      const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()];

      const row = document.createElement("div");
      row.className = "hours-row";
      if (day.date === today) row.classList.add("is-today");
      if (day.date < today) row.classList.add("is-past");

      const dt = document.createElement("dt");
      dt.textContent = `${weekday} ${d}. ${m}.`;
      if (day.note) {
        const note = document.createElement("span");
        note.className = "hours-note";
        note.textContent = ` · ${day.note}`;
        dt.appendChild(note);
      }

      const dd = document.createElement("dd");
      if (!day.open) dd.textContent = "Zavřeno";
      else if (!day.close) dd.textContent = `od ${day.open}`;
      else dd.textContent = `${day.open} – ${day.close}`;
      if (day.suffix) dd.textContent += day.suffix;

      row.append(dt, dd);
      list.appendChild(row);
    });

    return list;
  }

  // Karta v Aktualitách (úvod) a pod běžnou otevírací dobou (kontakt)
  document.querySelectorAll("[data-holiday-hours]").forEach((slot) => {
    const title = document.createElement("h3");
    title.className = "holiday-card__title";
    title.textContent = holiday.title;
    slot.append(title, buildList());
    slot.hidden = false;
  });

  // Vyskakovací okno jen na úvodní stránce a jen dokud ho návštěvník nezavře
  if (!document.querySelector("[data-holiday-popup]")) return;
  try {
    if (localStorage.getItem(STORAGE_KEY)) return;
  } catch (e) {
    // bez úložiště se okno ukáže při každé návštěvě
  }

  const modal = document.createElement("div");
  modal.className = "menu-modal holiday-modal is-open";
  modal.innerHTML = `
    <div class="menu-modal__backdrop" data-close></div>
    <div class="menu-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="holidayModalTitle">
      <button class="menu-modal__close" type="button" aria-label="Zavřít" data-close>×</button>
      <div class="menu-modal__content holiday-modal__content">
        <p class="holiday-modal__kicker">Krásné svátky přeje Šnytárna</p>
        <h2 class="menu-modal__title" id="holidayModalTitle"></h2>
        <div class="holiday-modal__list"></div>
        <button class="btn btn-primary holiday-modal__ok" type="button" data-close>Rozumím</button>
      </div>
    </div>`;
  modal.querySelector("#holidayModalTitle").textContent = holiday.title;
  modal.querySelector(".holiday-modal__list").appendChild(buildList());

  const lastFocus = document.activeElement;

  function close() {
    modal.remove();
    document.body.style.overflow = "";
    document.removeEventListener("keydown", onKey);
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch (e) {}
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function onKey(e) {
    if (e.key === "Escape") close();
  }

  modal.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", close));
  document.addEventListener("keydown", onKey);
  document.body.appendChild(modal);
  document.body.style.overflow = "hidden";
  modal.querySelector(".holiday-modal__ok").focus();
});
