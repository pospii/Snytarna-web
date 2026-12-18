document.addEventListener("DOMContentLoaded", () => {
  const statusEl = document.getElementById("opening-status");
  if (!statusEl) return;

  // Běžně út–so 16:00–23:00, neděle a pondělí zavřeno.
  // Sváteční dny bere ze seznamu v js/holiday-hours.js, pokud je načtený.
  const REGULAR = { open: "16:00", close: "23:00" };
  const special = (window.SNYTARNA_HOLIDAY && window.SNYTARNA_HOLIDAY.days) || [];
  const DAY_IN = ["v neděli", "v pondělí", "v úterý", "ve středu", "ve čtvrtek", "v pátek", "v sobotu"];

  const pad = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toMinutes = (t) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  };

  // vrátí {open, close, note, special} nebo null, když je zavřeno
  function hoursFor(date) {
    const s = special.find((d) => d.date === isoDate(date));
    if (s) return s.open ? { ...s, special: true } : null;
    const day = date.getDay();
    return day === 0 || day === 1 ? null : REGULAR;
  }

  // text, kdy se zase uvidíme (od zítřka dál)
  function nextOpening(from) {
    for (let i = 1; i <= 14; i++) {
      const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
      const hours = hoursFor(date);
      if (!hours) continue;
      if (i === 1) return `zítra od ${hours.open}`;
      if (hours.special) return `uvidíme se ${date.getDate()}. ${date.getMonth() + 1}. od ${hours.open}`;
      return `uvidíme se ${DAY_IN[date.getDay()]}`;
    }
    return "brzy na viděnou";
  }

  const now = new Date();
  const day = now.getDay();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const hours = hoursFor(now);

  if (!hours) {
    const isSpecial = special.some((d) => d.date === isoDate(now));
    if (!isSpecial && day === 0) {
      statusEl.textContent = "ZAVŘENO · akce na objednávku";
    } else {
      statusEl.textContent = `ZAVŘENO · ${nextOpening(now)}`;
    }
    return;
  }

  const openMinutes = toMinutes(hours.open);
  const closeMinutes = hours.close ? toMinutes(hours.close) : null;

  // Před otevřením
  if (nowMinutes < openMinutes) {
    const diff = openMinutes - nowMinutes;
    statusEl.textContent = diff <= 60 ? `Otevíráme za ${diff} min` : `Otevíráme v ${hours.open}`;
    return;
  }

  // Otevřeno bez známé zavírací doby
  if (closeMinutes === null) {
    statusEl.textContent = hours.note ? `Otevřeno · ${hours.note}` : "Otevřeno";
    return;
  }

  // Otevřeno
  if (nowMinutes < closeMinutes) {
    const diff = closeMinutes - nowMinutes;
    statusEl.textContent = diff <= 60 ? `Zavíráme za ${diff} min` : `Otevřeno do ${hours.close}`;
    return;
  }

  // Po zavíračce
  statusEl.textContent = `Už máme zavřeno · ${nextOpening(now)}`;
});
