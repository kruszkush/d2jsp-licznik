// Telemark na stronie d2jsp: okno gry na wierzchu strony, dosyłanie zaległych skoków i odczyt tabel (/tm/tabele serwera
// Lotnika, lotnik/serwer/telemark.js) dla rysuj.js. Tabele tygodnia, miesiąca i roku są w grze (Mateusz 23.12;
// zastąpione: karty mistrzów i wyścigi na stronie). Kopiowane do docs[/test]/telemark/ przez scripts/d2jsp-publikuj.sh.
(function () {
  const PROD = location.hostname === "kruszkush.github.io" && !location.pathname.includes("/test/");
  const API = "https://us-east1-rich-chimera-344319.cloudfunctions.net/" + (PROD ? "lotnik" : "lotnik-test");
  // Wersja z adresu tego skryptu (?v=) idzie do adresu gry: bez niej przeglądarka trzyma starą grę 10 minut po wrzutce.
  const WERSJA = new URL(document.currentScript.src).searchParams.get("v") || "0";
  const GAME = new URL("telemark/index.html", document.baseURI).href + "?v=" + encodeURIComponent(WERSJA);
  const ODSWIEZ_MS = 60000;
  const store = (k) => {
    try {
      return localStorage.getItem(k) || "";
    } catch (e) {
      return "";
    }
  };
  const haslo = () => store("lotnik.haslo");

  const css = document.createElement("style");
  css.textContent = `
.tm-okno{position:fixed;inset:0;z-index:97;background:#020617;display:flex;align-items:center;justify-content:center}
.tm-okno[hidden]{display:none!important}
.tm-okno .tm-box{position:relative;width:min(97vw,2200px);height:min(calc(100vh - 56px),1300px);margin-top:44px;background:#000;border-radius:10px;overflow:hidden}
.tm-okno iframe{width:100%;height:100%;border:0;display:block}
/* Krzyżyk na pasku nad grą, nie na niej: w rogu gry leży wskaźnik wiatru. */
.tm-okno .tm-x{position:fixed;top:6px;right:max(8px,calc((100vw - min(97vw,2200px)) / 2));z-index:2;background:rgba(15,23,42,.85);color:#e2e8f0;border:1px solid rgba(248,250,252,.35);font-size:16px;line-height:1;padding:6px 11px}
body.tm-on>:not(.tm-okno){visibility:hidden!important}
body.tm-on *,body.tm-on ::before,body.tm-on ::after{animation-play-state:paused!important}
@media (max-width:760px),(max-height:500px){.tm-okno{align-items:flex-end}.tm-okno .tm-box{width:100vw;height:calc(100% - 38px);margin:0;border-radius:0}.tm-okno .tm-x{right:6px}}
`;
  document.head.appendChild(css);

  // --- okno gry -----------------------------------------------------------------------------------------------
  let okno = null,
    frame = null,
    last = null;
  function open(query) {
    if (!okno) {
      okno = document.createElement("div");
      okno.className = "tm-okno";
      okno.hidden = true;
      okno.innerHTML =
        '<div class="tm-box"><iframe title="Telemark" allow="fullscreen; gamepad"></iframe>' +
        '<button type="button" class="tm-x" aria-label="Zamknij Telemark">✕</button></div>';
      frame = okno.querySelector("iframe");
      okno.querySelector(".tm-x").addEventListener("click", pytajIZamknij);
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && okno && !okno.hidden && document.activeElement !== frame) pytajIZamknij();
      });
      document.body.appendChild(okno);
    }
    last = document.activeElement;
    frame.src = GAME + (query || "").replace("?", "&");
    okno.hidden = false;
    document.body.classList.add("tm-on");
    // Na telefonie gra od razu na cały ekran (bez paska adresu i zakładek): przeglądarka pozwala na to tylko
    // zaraz po stuknięciu, a open() woła klik. iPhone tego nie umie i zostaje okno. Mateusz 15.11.
    if (matchMedia("(pointer: coarse)").matches && okno.requestFullscreen && !document.fullscreenElement) {
      okno.requestFullscreen().catch(() => {});
    }
    frame.focus();
  }
  // „X” w trakcie skoku: gra wstrzymuje skok i sama pyta (src/d2jsp/leave-question.tsx).
  function pytajIZamknij() {
    try {
      const pytanie = frame.contentWindow.tmCzyWyjsc;
      if (typeof pytanie === "function") {
        frame.focus();
        if (pytanie()) return;
      }
    } catch (e) {}
    close();
  }
  function close() {
    if (!okno || okno.hidden) return;
    okno.hidden = true;
    if (document.fullscreenElement === okno) document.exitFullscreen().catch(() => {});
    frame.src = "about:blank";
    document.body.classList.remove("tm-on");
    if (last && last.focus) last.focus({ preventScroll: true });
    load(true);
    dosylaj();
    if (typeof window.tmPoGrze === "function") window.tmPoGrze(); // mapa „Szczytowanie miesiąca” (strona-glowna/szczyt.js)
  }
  // Skok z mapy (strona-glowna/szczyt.js); gra w oknie sama wraca na mapę przez tmZamknij (src/d2jsp/map-jump.tsx).
  window.tmSkacz = (hill) => open("?mapa=" + encodeURIComponent(hill));
  window.tmZamknij = close;

  // --- skoki, które nie doszły przed zamknięciem okna -----------------------------------------------------------
  // Ta sama kolejka co w grze (src/d2jsp/api.ts: PENDING_KEY); gdy okno jest otwarte, dosyła je sama gra.
  const KOLEJKA = (PROD ? "p." : "") + "telemark.doWyslania";
  let dosylanie = 0;
  async function dosylaj(proba = 0) {
    clearTimeout(dosylanie);
    if (okno && !okno.hidden) return;
    let q = {};
    try {
      q = JSON.parse(store(KOLEJKA) || "{}") || {};
    } catch (e) {}
    for (const [gid, p] of Object.entries(q)) {
      const headers = { "Content-Type": "application/json" };
      if (!PROD && haslo()) headers["X-Lotnik-Haslo"] = haslo();
      const trasa = p.trasa === "/tm/mapa-end" ? p.trasa : "/tm/end";
      let r = null,
        j = null;
      try {
        r = await fetch(API + trasa, { method: "POST", headers, body: JSON.stringify({ bilet: p.bilet, inputs: p.inputs, wynik: p.wynik, dev: p.dev }) });
        j = await r.json();
      } catch (e) {}
      const koniec = r && (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 403 && r.status !== 429));
      if (!koniec && Date.now() <= p.until) continue;
      try {
        // Kolejka czytana jeszcze raz: gra mogła w tym czasie dopisać nowy skok.
        const teraz = JSON.parse(store(KOLEJKA) || "{}") || {};
        delete teraz[gid];
        localStorage.setItem(KOLEJKA, JSON.stringify(teraz));
      } catch (e) {}
      delete q[gid];
      if (r && r.ok && j && j.stan && typeof window.tmSzczytStan === "function") window.tmSzczytStan(j.stan);
    }
    if (Object.keys(q).length) dosylanie = setTimeout(() => dosylaj(proba + 1), Math.min(60, 5 * 2 ** proba) * 1000);
  }

  // --- awatary graczy dla gry w oknie ---
  const avatars = () => {
    try {
      return (typeof D !== "undefined" && D && D.avatars) || {};
    } catch {
      return {};
    }
  };
  window.tmAvatars = avatars; // dla gry w oknie (src/d2jsp/week-table.tsx czyta parent.tmAvatars)
  window.tmGraj = () => open("");
  window.tmTabela = (k) => open("?tab=" + encodeURIComponent(k)); // klik w lidera: pełna tabela w grze
  window.tmOgladaj = (gid) => open("?ogladaj=" + encodeURIComponent(gid)); // ▶ przy rekordach skoczni i skokach zamkniętego miesiąca

  let timer = 0;
  async function load(fresh) {
    clearTimeout(timer);
    timer = setTimeout(() => load(false), ODSWIEZ_MS);
    const headers = { "Content-Type": "application/json" };
    if (!PROD && haslo()) headers["X-Lotnik-Haslo"] = haslo();
    let j = null;
    try {
      const r = await fetch(API + "/tm/tabele", {
        method: "POST",
        headers,
        body: JSON.stringify(fresh && !PROD ? { fresh: true } : {}),
      });
      j = await r.json();
      if (!r.ok) throw new Error(j && j.error);
    } catch (e) {
      const msg =
        j && j.haslo
          ? "Wyniki: strona testowa wymaga hasła testerów (wpisz je w grze: ZAGRAJ)."
          : "Wyniki Telemarka chwilowo niedostępne.";
      if (typeof window.tmBrak === "function") window.tmBrak(msg);
      return;
    }
    if (typeof window.tmStrona === "function") window.tmStrona(j); // d2jsp/strona-glowna/rysuj.js
  }

  load(false);
  dosylaj();
})();
