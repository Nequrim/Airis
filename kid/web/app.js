"use strict";
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let Z = null;              // letzter Zustand
let seit = 0;              // letzte Ereignis-ID
let ersterZustand = true;
let gewaehlteRolle = "lehrer";
let warten = false;

async function api(pfad, daten) {
  const opt = daten === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) };
  const r = await fetch(pfad, opt);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler || r.statusText);
  return j;
}

function toast(text, fehler = false) {
  const t = $("#toast");
  t.textContent = text;
  t.className = "toast" + (fehler ? " fehler" : "");
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 4200);
}

function dialog(titel, html, knoepfe) {
  return new Promise((res) => {
    $("#dialogTitel").textContent = titel;
    $("#dialogText").innerHTML = html;
    const k = $("#dialogKnoepfe");
    k.innerHTML = "";
    knoepfe.forEach(([text, wert, klasse]) => {
      const b = document.createElement("button");
      b.textContent = text;
      if (klasse) b.className = klasse;
      b.onclick = () => { $("#dialog").hidden = true; res(wert); };
      k.appendChild(b);
    });
    $("#dialog").hidden = false;
  });
}

/* ---------------- Tabs ---------------- */
function zeigeTab(name) {
  $$("#tabs button").forEach((b) => b.classList.toggle("aktiv", b.dataset.tab === name));
  $$(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + name));
  if (name === "wissen") ladeWissen();
  if (name === "modelle") ladeModelle();
  if (name === "einstellungen") fuelleEinstellungen();
  if (name === "chat") $("#eingabe").focus();
  try { localStorage.setItem("airis_tab", name); } catch (e) {}
}
$$("#tabs button").forEach((b) => (b.onclick = () => zeigeTab(b.dataset.tab)));

/* ---------------- Chat ---------------- */
const verlauf = $("#verlauf");
function unten() { verlauf.scrollTop = verlauf.scrollHeight; }

function blase(n, frage) {
  if (n.art === "aktion") return aktionKarte(n.aktion);
  const d = document.createElement("div");
  d.className = `nachricht ${n.von} ${n.art || ""}`;
  d.textContent = n.text;
  if (n.hinweis) {
    const h = document.createElement("div");
    h.className = "hinweis";
    h.textContent = n.hinweis;
    d.appendChild(h);
  }
  if (n.von === "ki" && ["gehirn", "helfer", "llm", "unsicher"].includes(n.art) && frage) {
    const m = document.createElement("div");
    m.className = "meta";
    m.innerHTML = `<span>${esc(n.quelle || "")}</span>`;
    const gut = document.createElement("button");
    gut.textContent = "👍"; gut.title = "Richtig – merk dir das";
    const schlecht = document.createElement("button");
    schlecht.textContent = "👎"; schlecht.title = "Falsch – ich sage dir die richtige Antwort";
    const antwortText = n.art === "unsicher" ? n.text.replace(/ …\? 🤔$/, "") : n.text;
    gut.onclick = () => feedback(true, frage, antwortText, m);
    schlecht.onclick = () => feedback(false, frage, antwortText, m);
    m.append(gut, schlecht);
    d.appendChild(m);
  } else if (n.quelle) {
    const m = document.createElement("div");
    m.className = "meta";
    m.textContent = n.quelle;
    d.appendChild(m);
  }
  verlauf.appendChild(d);
  return d;
}

function aktionKarte(a) {
  const d = document.createElement("div");
  d.className = "aktion-karte";
  const p = Object.entries(a.params || {}).map(([k, v]) => `${k}: ${v}`).join("\n") || "(keine Angaben)";
  d.innerHTML = `<div class="titel">⚠️ ${esc(a.von)} möchte: ${esc(a.titel)}</div><pre>${esc(p)}</pre>
    <div class="zeile"><button class="primaer">✅ Erlauben</button><button class="gefahr">❌ Ablehnen</button>
    <span class="klein">verfällt nach 10 Minuten</span></div>`;
  const [ja, nein] = d.querySelectorAll("button");
  ja.onclick = async () => {
    ja.disabled = nein.disabled = true;
    try {
      const r = await api("/api/aktion/erlauben", { id: a.id });
      d.querySelector(".zeile").innerHTML = `<span>✅ ${esc(r.text)}</span>`;
    } catch (e) {
      d.querySelector(".zeile").innerHTML = `<span style="color:var(--gefahr)">⚠️ ${esc(e.message)}</span>`;
    }
  };
  nein.onclick = async () => {
    await api("/api/aktion/ablehnen", { id: a.id }).catch(() => {});
    d.querySelector(".zeile").innerHTML = `<span class="klein">❌ abgelehnt</span>`;
  };
  verlauf.appendChild(d);
  return d;
}

async function feedback(gut, frage, antwort, meta) {
  meta.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    const r = await api("/api/feedback", { gut, frage, antwort });
    (r.antworten || []).forEach((n) => blase(n));
    unten();
    if (!gut) $("#eingabe").focus();
  } catch (e) { toast(e.message, true); }
}

async function senden(text) {
  text = (text ?? $("#eingabe").value).trim();
  if (!text || warten) return;
  $("#eingabe").value = "";
  groesse();
  blase({ von: "du", text });
  const tippt = document.createElement("div");
  tippt.className = "nachricht ki denkt";
  tippt.innerHTML = '<span class="tippt"><i></i><i></i><i></i></span>';
  verlauf.appendChild(tippt);
  unten();
  warten = true;
  $("#senden").disabled = true;
  try {
    const r = await api("/api/chat", { text });
    tippt.remove();
    (r.antworten || []).forEach((n) => blase(n, text));
  } catch (e) {
    tippt.remove();
    blase({ von: "ki", art: "unsicher", text: "⚠️ " + e.message });
  }
  warten = false;
  $("#senden").disabled = false;
  unten();
  aktualisieren();
}

function groesse() {
  const t = $("#eingabe");
  t.style.height = "auto";
  t.style.height = Math.min(t.scrollHeight, 180) + "px";
}
$("#eingabe").addEventListener("input", groesse);
$("#eingabe").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); senden(); }
});
$("#eingabeForm").onsubmit = (e) => { e.preventDefault(); senden(); };
$$("#schnell button").forEach((b) => (b.onclick = () => {
  const c = b.dataset.cmd;
  if (c.endsWith(" ")) { $("#eingabe").value = c; $("#eingabe").focus(); } else senden(c);
}));
$$("#modusWahl button").forEach((b) => (b.onclick = async () => {
  await api("/api/einstellungen", { modus: b.dataset.modus });
  aktualisieren();
}));

/* ---------------- Zustand ---------------- */
function zeigeZustand(z) {
  Z = z;
  const g = z.gehirn, st = g.stufe;
  $("#avatar").textContent = st.emoji;
  $("#kiName").textContent = g.name;
  $("#stufe").textContent = st.name;
  $("#stufenBalken").style.width = Math.round(st.fortschritt * 100) + "%";
  $("#stufeNaechste").textContent = st.naechste ? `${st.punkte} / ${st.naechste_ab} Punkte bis ${st.naechste}` : "Voll ausgewachsen 🌟";
  $("#wErinnerungen").textContent = g.erinnerungen;
  $("#wFakten").textContent = g.fakten;
  $("#wWoerter").textContent = g.wortschatz;
  $("#wAgenten").textContent = z.agenten.filter((a) => a.status === "läuft" || a.status === "wartet").length;
  $("#version").textContent = "v" + z.app.version + " · lernende KI";
  document.title = g.name;

  const o = z.ollama;
  $("#ollamaPunkt").classList.toggle("an", !!o.version);
  $("#ollamaText").textContent = o.version ? `Ollama ${o.version}` : "Ollama nicht gestartet";
  $("#modellText").textContent = o.chat_modell ? `Chat: ${o.chat_modell}` : (o.version ? "Kein Modell – Tab „Modelle“" : "Nur eigenes Gehirn");
  $("#ab18Chip").hidden = !z.einstellungen.erwachsen;
  const k = $("#ab18Knopf");
  k.classList.toggle("an", z.einstellungen.erwachsen);
  k.textContent = z.einstellungen.erwachsen ? "🔞 18+ aktiv – ausschalten" : "🔞 18+ Modus";
  $$("#modusWahl button").forEach((b) => b.classList.toggle("aktiv", b.dataset.modus === z.einstellungen.modus));
  $("#autoAgenten2").checked = !!z.einstellungen.auto_agenten;

  if (!ersterZustand) {
    const neu = z.ereignisse.filter((e) => e.id > seit);
    neu.forEach((e) => blase({ von: "ereignis", art: e.art, text: e.text }));
    if (neu.length) unten();
  } else if (verlauf.children.length === 0) {
    const willkommen = g.erinnerungen + g.fakten === 0
      ? `Hallo! Ich bin ${g.name}. 👶 Ich weiß noch gar nichts – bring mir etwas bei! Schreib einfach los, oder tippe /hilfe.`
      : `Hallo, ich bin wieder wach! ${st.emoji} Ich bin jetzt ${st.name} und kenne ${g.erinnerungen} Antworten und ${g.fakten} Fakten.`;
    blase({ von: "ki", art: "gelernt", text: willkommen });
  }
  if (z.ereignisse.length) seit = Math.max(seit, z.ereignisse[z.ereignisse.length - 1].id);
  ersterZustand = false;

  zeigeAgenten(z);
  if (!$("#tab-modelle").hidden) zeigeDownloads(z.downloads);
}

async function aktualisieren() {
  try { zeigeZustand(await api("/api/zustand?seit=" + seit)); } catch (e) { /* Server startet noch */ }
}

/* ---------------- Wissen ---------------- */
let wissenTimer;
async function ladeWissen() {
  const q = encodeURIComponent($("#wissenSuche").value);
  const typ = $("#wissenTyp").value;
  const r = await api(`/api/wissen?q=${q}&typ=${typ}&limit=300`);
  $("#wissenAnzahl").textContent = `${r.gesamt} Einträge${r.gesamt > 300 ? " (die neuesten 300 werden angezeigt)" : ""}`;
  const t = $("#wissenTabelle");
  t.innerHTML = `<tr><th><input type="checkbox" id="alleWaehlen"></th><th>Wenn jemand sagt …</th><th>Antwort / Fakt</th><th>Quelle</th></tr>` +
    r.liste.map((e) => `<tr><td><input type="checkbox" data-id="${e.id}"></td>
      <td class="q">${e.typ === "fakt" ? "📌 <i>Fakt</i>" : esc(e.frage)}</td><td>${esc(e.antwort)}</td>
      <td><span class="marke-quelle">${esc(e.quelle)}</span></td></tr>`).join("");
  $("#alleWaehlen").onchange = (ev) => { $$("#wissenTabelle input[data-id]").forEach((c) => (c.checked = ev.target.checked)); auswahl(); };
  $$("#wissenTabelle input[data-id]").forEach((c) => (c.onchange = auswahl));
  auswahl();
}
function auswahl() { $("#wissenLoeschen").disabled = !$$("#wissenTabelle input[data-id]:checked").length; }
$("#wissenSuche").oninput = () => { clearTimeout(wissenTimer); wissenTimer = setTimeout(ladeWissen, 250); };
$("#wissenTyp").onchange = ladeWissen;
$("#wissenLoeschen").onclick = async () => {
  const ids = $$("#wissenTabelle input[data-id]:checked").map((c) => +c.dataset.id);
  if (!(await dialog("Vergessen?", `<p>${ids.length} Erinnerung(en) werden gelöscht.</p>`, [["Abbrechen", false], ["Vergessen", true, "gefahr"]]))) return;
  await api("/api/wissen/loeschen", { ids });
  toast(`🧽 ${ids.length} vergessen`);
  ladeWissen(); aktualisieren();
};
$("#neuLehren").onclick = async () => {
  const frage = $("#neuFrage").value.trim(), antwort = $("#neuAntwort").value.trim();
  if (!frage || !antwort) return toast("Bitte beides ausfüllen", true);
  await api("/api/wissen/neu", { frage, antwort });
  $("#neuFrage").value = $("#neuAntwort").value = "";
  toast("🧠 Gelernt!"); ladeWissen(); aktualisieren();
};
$("#neuMerken").onclick = async () => {
  const fakt = $("#neuFakt").value.trim();
  if (!fakt) return;
  await api("/api/wissen/neu", { fakt });
  $("#neuFakt").value = "";
  toast("📌 Gemerkt!"); ladeWissen(); aktualisieren();
};

async function importiere(text, name) {
  if (!text.trim()) return toast("Nichts zu lernen", true);
  try {
    const r = await api("/api/import", { text, name });
    toast(`📖 Leser-Agent #${r.agent} lernt${name ? " „" + name + "“" : ""} …`);
    aktualisieren();
  } catch (e) { toast(e.message, true); }
}
$("#importStart").onclick = () => { importiere($("#importText").value); $("#importText").value = ""; };
async function dateienLernen(files) {
  for (const f of files) {
    if (f.size > 20e6) { toast(`${f.name} ist zu groß (max. 20 MB)`, true); continue; }
    importiere(await f.text(), f.name);
  }
}
$("#importDatei").onchange = (e) => dateienLernen(e.target.files);
const dz = $("#dropZone");
dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("drueber"); };
dz.ondragleave = () => dz.classList.remove("drueber");
dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove("drueber"); dateienLernen(e.dataTransfer.files); };
$("#gehirnImport").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (!(await dialog("Gehirn importieren?", "<p>Das aktuelle Gehirn wird <b>ersetzt</b>. Exportiere es vorher, wenn du es behalten willst.</p>",
    [["Abbrechen", false], ["Ersetzen", true, "gefahr"]]))) return;
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  try { await api("/api/import_gehirn", { daten: btoa(bin) }); toast("🧠 Gehirn importiert"); aktualisieren(); ladeWissen(); }
  catch (err) { toast(err.message, true); }
  e.target.value = "";
};

/* ---------------- Agenten ---------------- */
let rollenGezeigt = false;
function zeigeAgenten(z) {
  if (!rollenGezeigt) {
    $("#rollen").innerHTML = Object.entries(z.rollen).map(([k, r]) =>
      `<button class="rolle${k === gewaehlteRolle ? " aktiv" : ""}" data-rolle="${k}"><b>${r.emoji} ${esc(r.name)}</b><span>${esc(r.info)}</span></button>`).join("");
    $$("#rollen .rolle").forEach((b) => (b.onclick = () => {
      gewaehlteRolle = b.dataset.rolle;
      $$("#rollen .rolle").forEach((x) => x.classList.toggle("aktiv", x === b));
    }));
    rollenGezeigt = true;
  }
  const l = $("#agentenListe");
  if (!z.agenten.length) { l.innerHTML = '<p class="klein">Noch keine Agenten. Starte einen oben – oder schreib im Chat z. B. „lerne alles über Dinosaurier“.</p>'; return; }
  l.innerHTML = z.agenten.map((a) => `<div class="agent ${a.status}">
    <div class="kopfzeile"><span class="titel">${a.emoji} ${esc(a.rollen_name)} #${a.id}</span>
      <span class="pille ${a.status}">${a.status}</span></div>
    <div class="auftrag">${esc(a.auftrag || "–")} <span class="klein">· gestartet von ${esc(a.von)}</span></div>
    <div class="dl-balken"><div style="width:${Math.round(a.fortschritt * 100)}%"></div></div>
    <div class="zeile klein" style="margin-top:6px">🧠 ${a.gelernt} gelernt · 📌 ${a.fakten} Fakten
      ${a.status === "läuft" || a.status === "wartet" ? `<button data-stopp="${a.id}" style="margin-left:auto">⏹️ Stopp</button>` : ""}</div>
    <div class="log">${a.log.map((x) => esc(x.text)).join("<br>")}</div></div>`).join("");
  $$("[data-stopp]").forEach((b) => (b.onclick = () => api("/api/agent/stopp", { id: +b.dataset.stopp }).then(aktualisieren)));
}
$("#agentStart").onclick = async () => {
  try {
    const r = await api("/api/agent", { rolle: gewaehlteRolle, auftrag: $("#agentAuftrag").value, anzahl: +$("#agentAnzahl").value || 10 });
    toast(`🚀 Agent #${r.id} gestartet`);
    $("#agentAuftrag").value = "";
    aktualisieren();
  } catch (e) { toast(e.message, true); }
};
$("#alleStoppen").onclick = () => api("/api/agent/stopp", {}).then((r) => { toast(`⏹️ ${r.gestoppt} gestoppt`); aktualisieren(); });
$("#autoAgenten2").onchange = (e) => api("/api/einstellungen", { auto_agenten: e.target.checked });

/* ---------------- Modelle ---------------- */
const gb = (b) => (b / 1e9).toFixed(1).replace(".", ",") + " GB";
let M = null;
async function ladeModelle() {
  try { M = await api("/api/modelle"); } catch (e) { return toast(e.message, true); }
  const ok = !!M.ollama;
  $("#ollamaKarte").innerHTML = ok
    ? `<div class="zeile"><span class="punkt an"></span><b>Ollama ${esc(M.ollama)} läuft</b>
       <span class="klein">– Modelle laufen lokal auf deiner Grafikkarte. Nichts verlässt deinen PC.</span></div>`
    : `<div class="zeile"><span class="punkt"></span><b>Ollama läuft nicht</b></div>
       <p class="klein">AIRIS-KID funktioniert auch ohne (nur eigenes Gehirn). Für Helfer, Volle KI und Sub-Agenten:
       Ollama installieren (macht <code>install.bat</code> automatisch) bzw. starten, dann diese Seite neu öffnen.</p>
       <a class="knopf" href="https://ollama.com/download/windows" target="_blank">⬇️ Ollama herunterladen</a>`;
  const inst = M.installiert.map((m) => m.name);
  const opts = (sel) => `<option value="">Automatisch</option>` + inst.map((n) => `<option ${n === sel ? "selected" : ""}>${esc(n)}</option>`).join("");
  $("#chatModell").innerHTML = opts(Z?.einstellungen.chat_modell);
  $("#agentModell").innerHTML = opts(Z?.einstellungen.agent_modell);

  $("#katalog").innerHTML = M.katalog.map((m) => `<div class="modell${m.ab18 ? " ab18" : ""}" data-name="${esc(m.name)}">
      <div class="zeile"><span class="name">${esc(m.titel)}</span>${m.ab18 ? '<span class="marke18">18+</span>' : ""}</div>
      <div class="technisch">${esc(m.name)}</div>
      <div class="klein">${esc(m.groesse)} · ${esc(m.info)}</div>
      <div class="dl" hidden><div class="dl-balken"><div></div></div><div class="klein dl-text"></div></div>
      <div class="zeile">${m.installiert
        ? `<span class="klein" style="color:var(--gut)">✓ installiert</span>
           <button data-nutze="chat_modell">💬 Chat</button><button data-nutze="agent_modell">🤖 Agenten</button>`
        : `<button class="primaer" data-laden>⬇️ Laden</button>`}</div></div>`).join("")
    + (M.ab18_versteckt ? `<div class="modell"><div class="name">🔞 Uncensored-Modelle</div>
        <div class="klein">Uncensored/abliterierte Modelle (HauhauCS, huihui_ai, DavidAU …) erscheinen nach Aktivierung des 18+ Modus.</div></div>` : "");
  $$("#katalog [data-laden]").forEach((b) => (b.onclick = () => lade(b.closest(".modell").dataset.name)));
  $$("#katalog [data-nutze]").forEach((b) => (b.onclick = () => nutze(b.dataset.nutze, b.closest(".modell").dataset.name)));

  $("#installiert").innerHTML = M.installiert.length ? M.installiert.map((m) => `<div class="inst-zeile">
      <span><b>${esc(m.name)}</b> ${m.ab18 ? '<span class="marke18">18+</span>' : ""} <span class="klein">${gb(m.groesse_bytes)}</span></span>
      <span class="zeile"><button data-n="${esc(m.name)}" data-nutze="chat_modell">💬 Chat</button>
      <button data-n="${esc(m.name)}" data-nutze="agent_modell">🤖 Agenten</button>
      <button class="gefahr" data-loesch="${esc(m.name)}">🗑️</button></span></div>`).join("")
    : '<p class="klein">Noch keine Modelle installiert.</p>';
  $$("#installiert [data-nutze]").forEach((b) => (b.onclick = () => nutze(b.dataset.nutze, b.dataset.n)));
  $$("#installiert [data-loesch]").forEach((b) => (b.onclick = async () => {
    if (!(await dialog("Modell löschen?", `<p>${esc(b.dataset.loesch)} wird von der Festplatte entfernt.</p>`, [["Abbrechen", false], ["Löschen", true, "gefahr"]]))) return;
    await api("/api/modell/loeschen", { name: b.dataset.loesch }).catch((e) => toast(e.message, true));
    ladeModelle(); aktualisieren();
  }));
  if (Z) zeigeDownloads(Z.downloads);
}
function zeigeDownloads(dls) {
  (dls || []).forEach((d) => {
    const k = $$("#katalog .modell").find((x) => x.dataset.name === d.name);
    if (!k) return;
    const box = k.querySelector(".dl");
    box.hidden = d.status === "fertig";
    k.querySelector(".dl-balken > div").style.width = d.gesamt ? Math.round((d.erledigt / d.gesamt) * 100) + "%" : "3%";
    k.querySelector(".dl-text").textContent = d.status === "fehler" ? "⚠️ " + d.text
      : `${d.text}${d.gesamt ? ` – ${gb(d.erledigt)} / ${gb(d.gesamt)}` : ""}`;
    const knopf = k.querySelector("[data-laden]");
    if (knopf) knopf.disabled = d.status === "läuft";
    if (d.status === "fertig" && knopf) ladeModelle();
  });
}
async function lade(name) {
  try { await api("/api/modell/laden", { name }); toast(`⬇️ Lade ${name} …`); setTimeout(aktualisieren, 600); }
  catch (e) { toast(e.message, true); }
}
async function nutze(schluessel, name) {
  try {
    await api("/api/einstellungen", { [schluessel]: name });
    toast(`${schluessel === "chat_modell" ? "💬 Chat" : "🤖 Agenten"}-Modell: ${name}`);
    await aktualisieren(); ladeModelle();
  } catch (e) { toast(e.message, true); }
}
$("#chatModell").onchange = (e) => nutze("chat_modell", e.target.value);
$("#agentModell").onchange = (e) => nutze("agent_modell", e.target.value);
$("#eigenesLaden").onclick = () => { const n = $("#eigenesModell").value.trim(); if (n) { lade(n); $("#eigenesModell").value = ""; } };

$("#ab18Knopf").onclick = async () => {
  if (Z?.einstellungen.erwachsen) {
    await api("/api/erwachsen", { an: false });
    toast("18+ Modus aus – uncensored Modelle sind gesperrt");
  } else {
    const ok = await dialog("🔞 18+ Modus aktivieren",
      `<p>Im 18+ Modus werden <b>uncensored / abliterierte</b> Sprachmodelle freigeschaltet. Diese Modelle haben
       keine oder kaum Inhaltsfilter und können anstößige, verstörende oder falsche Inhalte erzeugen.</p>
       <p>Du bist selbst verantwortlich für die Nutzung und musst die Gesetze deines Landes einhalten.</p>
       <label class="schalter"><input type="checkbox" id="altersCheck"> Ich bestätige, dass ich mindestens 18 Jahre alt bin.</label>`,
      [["Abbrechen", false], ["Aktivieren", true, "primaer"]]);
    if (!ok) return;
    if (!document.getElementById("altersCheck").checked) return toast("Bitte das Alter bestätigen", true);
    await api("/api/erwachsen", { an: true, bestaetigung: "ICH BIN 18" });
    toast("🔞 18+ Modus aktiv");
  }
  await aktualisieren(); ladeModelle();
};

/* ---------------- Einstellungen ---------------- */
function fuelleEinstellungen() {
  if (!Z) return;
  const e = Z.einstellungen;
  $("#eName").value = Z.gehirn.name;
  $("#ePersona").value = e.persona;
  $("#eKindlich").checked = !!e.kindlich;
  $("#eLernen").checked = !!e.aus_gespraech_lernen;
  $("#eAuto").checked = !!e.auto_agenten;
  $("#eTemp").value = e.temperatur; $("#eTempWert").textContent = e.temperatur;
  $("#eCtx").value = String(e.num_ctx);
  $("#ePC").checked = !!e.pc_aktionen;
  $("#eProgramme").value = Object.entries(e.programme || {}).map(([k, v]) => `${k} = ${v}`).join("\n");
  $("#eDaten").textContent = Z.app.daten;
  $("#eArbeitsordner").textContent = Z.app.arbeitsordner;
}
$("#eTemp").oninput = (e) => ($("#eTempWert").textContent = e.target.value);
$("#eSpeichern").onclick = async () => {
  const programme = {};
  $("#eProgramme").value.split("\n").forEach((z) => {
    const i = z.indexOf("=");
    if (i > 0) programme[z.slice(0, i).trim().toLowerCase()] = z.slice(i + 1).trim();
  });
  try {
    await api("/api/einstellungen", {
      name: $("#eName").value.trim(), persona: $("#ePersona").value, kindlich: $("#eKindlich").checked,
      aus_gespraech_lernen: $("#eLernen").checked, auto_agenten: $("#eAuto").checked,
      temperatur: +$("#eTemp").value, num_ctx: +$("#eCtx").value, pc_aktionen: $("#ePC").checked, programme,
    });
    toast("💾 Gespeichert"); aktualisieren();
  } catch (e) { toast(e.message, true); }
};
$("#reset").onclick = async () => {
  const ok = await dialog("Wirklich alles löschen?",
    `<p>AIRIS-KID vergisst <b>alles</b> und wird neu geboren. Das kann nicht rückgängig gemacht werden.</p>
     <label>Tippe <b>LÖSCHEN</b> zur Bestätigung<input id="resetText"></label>`, [["Abbrechen", false], ["Neu geboren werden", true, "gefahr"]]);
  if (!ok) return;
  try {
    await api("/api/reset", { bestaetigung: document.getElementById("resetText").value.trim() });
    verlauf.innerHTML = ""; ersterZustand = true; toast("👶 Neu geboren"); aktualisieren();
  } catch (e) { toast(e.message, true); }
};

/* ---------------- Start ---------------- */
let startTab = "chat";
try { startTab = localStorage.getItem("airis_tab") || "chat"; } catch (e) {}
zeigeTab(startTab);
aktualisieren();
setInterval(aktualisieren, 2000);
