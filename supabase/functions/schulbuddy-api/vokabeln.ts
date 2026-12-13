// Vokabel-Arena: Lernrunden (Leitner-System), XP/Level, Tages-Serie, Abzeichen,
// Familien-Rangliste und Belohnungs-Shop. Alle Punkte werden hier serverseitig
// berechnet – das Frontend schickt nur die gegebenen Antworten.

// deno-lint-ignore-file no-explicit-any

export const SPRACHEN_PRO_KIND: Record<string, string[]> = {
  Mila: ["en", "fr", "es"],
  Jojo: ["en", "fr"],
  Mikko: ["en", "fr"],
};
const KINDER = Object.keys(SPRACHEN_PRO_KIND);
const SPRACH_START: Record<string, number> = { en: 5, fr: 7, es: 9 }; // ab welcher Klasse
const SPRACH_NAME: Record<string, string> = { en: "Englisch", fr: "Französisch", es: "Spanisch" };

const INTERVALLE = [0, 1, 3, 7, 14, 30]; // Tage bis zur nächsten Abfrage je Leitner-Box
const GEMEISTERT_AB_BOX = 4;
const RUNDE_GROESSE = 10;
const MC_ANTEIL = 0.2; // Anteil der Fragen mit Auswahlfeldern statt Eintippen
const MAX_FAELLIG_PRO_RUNDE = 4; // Wiederholungen pro Runde, der Rest sind neue Wörter (mehr Abwechslung)
const PAUSE_MINUTEN = 90; // gerade abgefragte Wörter kommen frühestens danach wieder
const MUENZ_TAGESLIMIT = 40; // Münzen aus Lernrunden pro Tag (Boni zählen extra)
const KI_LISTEN_PRO_TAG = 5;
const ABZEICHEN_BONUS = 5;
const LEVEL_BONUS_PRO_LEVEL = 5; // Levelaufstieg auf Level L bringt L × 5 Münzen

// Münzbonus für alle Level, die zwischen vorher und nachher erreicht wurden
function levelBonus(vorher: number, nachher: number): { level: number; muenzen: number }[] {
  const out = [];
  for (let l = vorher + 1; l <= nachher; l++) out.push({ level: l, muenzen: l * LEVEL_BONUS_PRO_LEVEL });
  return out;
}

export const ABZEICHEN = [
  { id: "erste_runde", emoji: "🎉", name: "Los geht's!", text: "Erste Lernrunde geschafft" },
  { id: "perfekt", emoji: "💯", name: "Fehlerfrei", text: "Eine Runde mit 10 von 10" },
  { id: "tipp_profi", emoji: "⌨️", name: "Tipp-Profi", text: "Mind. 5 getippte Wörter in einer Runde – alle richtig" },
  { id: "streak_3", emoji: "🔥", name: "Am Ball", text: "3 Tage am Stück gelernt" },
  { id: "streak_7", emoji: "🚀", name: "Wochen-Flamme", text: "7 Tage am Stück gelernt" },
  { id: "streak_14", emoji: "☄️", name: "Unaufhaltsam", text: "14 Tage am Stück gelernt" },
  { id: "streak_30", emoji: "🌋", name: "Vulkan", text: "30 Tage am Stück gelernt" },
  { id: "meister_50", emoji: "📗", name: "Wortsammler", text: "50 Wörter gemeistert" },
  { id: "meister_150", emoji: "📘", name: "Wortschatz-Jäger", text: "150 Wörter gemeistert" },
  { id: "meister_300", emoji: "📕", name: "Wandelndes Wörterbuch", text: "300 Wörter gemeistert" },
  { id: "fleissig", emoji: "🐝", name: "Fleißbiene", text: "3 Runden an einem Tag" },
  { id: "polyglott", emoji: "🌍", name: "Polyglott", text: "In einer Woche alle deine Sprachen geübt" },
  { id: "fruehaufsteher", emoji: "🌅", name: "Frühaufsteher", text: "Eine Runde vor 7:30 Uhr" },
  { id: "nachteule", emoji: "🦉", name: "Nachteule", text: "Eine Runde nach 21 Uhr" },
  { id: "eigene_liste", emoji: "✍️", name: "Selbst gemacht", text: "Erste eigene Vokabelliste angelegt" },
];
const STREAK_BONI: Record<number, number> = { 3: 5, 7: 10, 14: 25, 30: 50, 60: 75, 100: 125 };
// Münzen pro Runde (seit 29.11.2026 etwa halbiert, damit die Belohnungen ihren Wert behalten)
export function rundenMuenzenRoh(richtig: number, vollstaendig: boolean, perfekt: boolean): number {
  return Math.floor(richtig / 2) + (vollstaendig && richtig >= 5 ? 2 : 0) + (perfekt ? 3 : 0);
}

import { elternMelden } from "./push.ts";

// ---------------- Datum (immer Berliner Zeit) ----------------
function berlinDatum(d: Date = new Date()): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }); // YYYY-MM-DD
}
function berlinStunde(d: Date = new Date()): number {
  const s = d.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false });
  const [h, m] = s.split(":").map(Number);
  return h + m / 60;
}
function plusTage(datum: string, n: number): string {
  const d = new Date(datum + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function wochenStart(datum: string): string {
  const d = new Date(datum + "T12:00:00Z");
  const wt = (d.getUTCDay() + 6) % 7; // Mo = 0
  return plusTage(datum, -wt);
}
// Level L braucht 150·L·(L−1) XP (seit 05.12.2026 dreimal so viel wie vorher)
export function levelAusXp(xp: number): number {
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + xp / 37.5)) / 2));
}
// Erreichte Level gehen nicht verloren (level_min = Stand bei der Umstellung)
export function levelVon(p: any, xp: number = p?.xp || 0): number {
  return Math.max(p?.level_min || 1, levelAusXp(xp));
}
const VOLLE_XP_RUNDEN_PRO_TAG = 3; // ab der 4. Runde am Tag gibt es nur halbe XP

// ---------------- Antwort-Bewertung (identisch im Frontend) ----------------
function norm(s: string): string {
  return String(s || "").toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[’`´]/g, "'")
    .replace(/[.,!?¿¡;:…"«»]/g, " ")
    .replace(/\s+/g, " ").trim();
}
function ohneAkzente(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe").replace(/æ/g, "ae");
}
function ohneArtikel(s: string): string {
  return s.replace(/^(?:(?:the|to|a|an|le|la|les|un|une|des|el|los|las|un|una|unos|unas)\s+|l')/, "").trim();
}
function varianten(loesung: string): string[] {
  const ganz = norm(loesung);
  const teile = String(loesung).split(/\s*[\/;]\s*/).map(norm).filter(Boolean);
  return [...new Set([ganz, ...teile])];
}
function lev(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}
export function bewerteTippen(antwort: string, loesung: string): { status: string; hinweis?: string } {
  const a = norm(antwort);
  if (!a) return { status: "falsch" };
  const vs = varianten(loesung);
  if (vs.includes(a)) return { status: "richtig" };
  const aA = ohneAkzente(a);
  if (vs.some((v) => ohneAkzente(v) === aA)) return { status: "fast", hinweis: "Achte auf die Akzente!" };
  const vArt = vs.find((v) => ohneAkzente(ohneArtikel(v)) === ohneAkzente(ohneArtikel(a)));
  if (vArt) return { status: "fast", hinweis: vArt.startsWith("to ") ? "Das „to“ gehört dazu!" : "Artikel nicht vergessen!" };
  if (vs.some((v) => v.length >= 6 && lev(ohneAkzente(v), aA) <= 1)) return { status: "fast", hinweis: "Kleiner Tippfehler!" };
  return { status: "falsch" };
}

// ---------------- DB-Helfer ----------------
async function alle(build: (von: number, bis: number) => any): Promise<any[]> {
  const out: any[] = [];
  for (let von = 0; ; von += 1000) {
    const { data, error } = await build(von, von + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function klasseVon(supabase: any, kind: string): Promise<number> {
  const { data } = await supabase.from("kinder_info").select("klasse").eq("child", kind).maybeSingle();
  const m = String(data?.klasse || "").match(/\d+/);
  return m ? Number(m[0]) : 7;
}
async function profilHolen(supabase: any, name: string) {
  const { data } = await supabase.from("lern_profil").select("*").eq("name", name).maybeSingle();
  if (data) return data;
  await supabase.from("lern_profil").insert({ name });
  return { name, xp: 0, muenzen: 0, streak: 0, streak_max: 0, letzter_lerntag: null, abzeichen: [] };
}
function aktuelleStreak(p: any, heute: string): number {
  if (!p.letzter_lerntag) return 0;
  return p.letzter_lerntag >= plusTage(heute, -1) ? p.streak : 0;
}
function sichtbareWoerter(supabase: any, kind: string, sprache: string, klasse: number) {
  return alle((von, bis) =>
    supabase.from("quiz_vokabeln")
      .select("id, wort_de, wort_fremd, thema, klasse, besitzer, quelle")
      .eq("sprache", sprache).lte("klasse", klasse)
      .or(`besitzer.is.null,besitzer.eq.${kind}`)
      .order("id").range(von, bis)
  );
}
async function fortschrittMap(supabase: any, kind: string): Promise<Map<string, any>> {
  const rows = await alle((von, bis) =>
    supabase.from("vokabel_fortschritt").select("vokabel_id, box, box_vorher, faellig_am, richtig, falsch, zuletzt")
      .eq("name", kind).order("vokabel_id").range(von, bis)
  );
  return new Map(rows.map((r: any) => [r.vokabel_id, r]));
}
function mischen<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// ---------------- Fotos (werden nicht gespeichert, nur an die KI geschickt) ----------------
const BILD_TYPEN = ["image/jpeg", "image/png", "image/webp"];
export function bildBlock(b: any): any | null {
  if (!b || typeof b.data !== "string" || !BILD_TYPEN.includes(b.media_type)) return null;
  if (b.data.length < 100 || b.data.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(b.data.slice(0, 200))) return null;
  return { type: "image", source: { type: "base64", media_type: b.media_type, data: b.data } };
}
// Tageslimit für KI-Bildauswertungen; zählt den Aufruf mit, wenn er erlaubt ist.
export async function kiLimitOk(supabase: any, name: string, art: string, max: number): Promise<boolean> {
  const heute = berlinDatum();
  const { data } = await supabase.from("ki_nutzung").select("created_at").eq("name", name).eq("art", art)
    .gte("created_at", new Date(Date.now() - 36 * 3600000).toISOString());
  const anzahl = (data || []).filter((r: any) => berlinDatum(new Date(r.created_at)) === heute).length;
  if (anzahl >= max) return false;
  await supabase.from("ki_nutzung").insert({ name, art });
  return true;
}

async function pinnwand(supabase: any, name: string, text: string) {
  await supabase.from("nachrichten").insert({ name, text: text.slice(0, 200) });
}

async function rangliste(supabase: any, heute: string) {
  const ws = wochenStart(heute);
  const vorwoche = plusTage(ws, -7);
  const seit = new Date(Date.now() - 16 * 86400000).toISOString();
  const logs = await alle((von, bis) =>
    supabase.from("lern_log").select("name, xp, gesamt, created_at").gte("created_at", seit).order("id").range(von, bis)
  );
  const { data: profile } = await supabase.from("lern_profil").select("name, xp, muenzen, streak, letzter_lerntag, level_min").in("name", KINDER);
  const pm = new Map((profile || []).map((p: any) => [p.name, p]));
  const woche: Record<string, { xp: number; runden: number }> = {};
  const vor: Record<string, number> = {};
  for (const k of KINDER) { woche[k] = { xp: 0, runden: 0 }; vor[k] = 0; }
  for (const l of logs) {
    if (!(l.name in woche)) continue;
    const d = berlinDatum(new Date(l.created_at));
    if (d >= ws) { woche[l.name].xp += l.xp; if (l.gesamt > 0) woche[l.name].runden++; }
    else if (d >= vorwoche) vor[l.name] += l.xp;
  }
  const maxVor = Math.max(...Object.values(vor));
  const vorwochenSieger = maxVor > 0 ? KINDER.filter((k) => vor[k] === maxVor) : [];
  const liste = KINDER.map((k) => {
    const p: any = pm.get(k) || {};
    return {
      name: k, wocheXp: woche[k].xp, runden: woche[k].runden,
      level: levelVon(p), streak: aktuelleStreak(p, heute),
      xpGesamt: p.xp || 0, muenzen: p.muenzen || 0,
      krone: vorwochenSieger.includes(k),
    };
  }).sort((a, b) => b.wocheXp - a.wocheXp || b.runden - a.runden);
  return { liste, wochenStart: ws };
}

// ---------------- Haupt-Handler ----------------
export async function handleVokabeln(
  action: string, body: Record<string, any>, user: string, isKind: boolean,
  supabase: any, json: (b: unknown, s?: number) => Response, anthropicKey?: string,
): Promise<Response | null> {
  if (!action.startsWith("vk_")) return null;
  const heute = berlinDatum();
  const nurKind = () => (isKind ? null : json({ error: "nur_kinder" }, 403));
  const nurEltern = () => (isKind ? json({ error: "nur_eltern" }, 403) : null);
  // Für wen wird gehandelt? Kinder immer für sich, Eltern für ein angegebenes Kind.
  const zielKind = (): string | null => {
    if (isKind) return user;
    const f = String(body.fuer || "");
    return KINDER.includes(f) ? f : null;
  };

  // ---------- Übersicht für ein Kind ----------
  if (action === "vk_uebersicht") {
    const verbot = nurKind(); if (verbot) return verbot;
    const klasse = await klasseVon(supabase, user);
    const profil = await profilHolen(supabase, user);
    const fm = await fortschrittMap(supabase, user);
    const sprachen = [];
    let gemeistertGesamt = 0;
    for (const s of SPRACHEN_PRO_KIND[user]) {
      const woerter = await sichtbareWoerter(supabase, user, s, klasse);
      const themen = new Map<string, any>();
      let faellig = 0, gemeistert = 0, neu = 0;
      for (const w of woerter) {
        const key = `${w.klasse}|${w.thema}|${w.besitzer ? 1 : 0}`;
        if (!themen.has(key)) themen.set(key, { thema: w.thema, klasse: w.klasse, eigen: !!w.besitzer, anzahl: 0, gemeistert: 0 });
        const t = themen.get(key);
        t.anzahl++;
        const f = fm.get(w.id);
        if (!f) neu++;
        else {
          if (f.faellig_am <= heute) faellig++;
          if (f.box >= GEMEISTERT_AB_BOX) { gemeistert++; t.gemeistert++; }
        }
      }
      gemeistertGesamt += gemeistert;
      const themenListe = [...themen.values()].sort((a, b) =>
        Number(b.eigen) - Number(a.eigen) || b.klasse - a.klasse || String(a.thema).localeCompare(String(b.thema), "de")
      );
      sprachen.push({
        code: s, name: SPRACH_NAME[s], lernjahr: klasse - SPRACH_START[s] + 1,
        gesamt: woerter.length, faellig, gemeistert, neu, themen: themenListe,
      });
    }
    const { data: shop } = await supabase.from("belohnungen").select("id, titel, emoji, kosten, ab_level").eq("aktiv", true).order("ab_level").order("kosten");
    const { data: meine } = await supabase.from("einloesungen").select("id, titel, emoji, kosten, status, created_at")
      .eq("name", user).order("created_at", { ascending: false }).limit(10);
    const { data: einsprueche } = await supabase.from("einsprueche").select("id, frage, loesung, antwort, sprache, status, created_at")
      .eq("name", user).gte("created_at", new Date(Date.now() - 14 * 86400000).toISOString())
      .order("created_at", { ascending: false }).limit(10);
    const { data: klausurBoni } = await supabase.from("klausur_boni").select("id, fach, datum, muenzen, status, created_at")
      .eq("name", user).gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
      .order("created_at", { ascending: false }).limit(10);
    const { data: heuteLogs } = await supabase.from("lern_log").select("muenzen, created_at").eq("name", user)
      .gte("created_at", new Date(Date.now() - 36 * 3600000).toISOString());
    const muenzenHeute = (heuteLogs || []).filter((l: any) => berlinDatum(new Date(l.created_at)) === heute)
      .reduce((s: number, l: any) => s + l.muenzen, 0);
    return json({
      klasse,
      profil: {
        xp: profil.xp, muenzen: profil.muenzen, level: levelVon(profil),
        streak: aktuelleStreak(profil, heute), streakMax: profil.streak_max,
        heuteGelernt: profil.letzter_lerntag === heute, abzeichen: profil.abzeichen || [],
        gemeistert: gemeistertGesamt, muenzenHeute, muenzLimit: MUENZ_TAGESLIMIT,
      },
      sprachen, abzeichenKatalog: ABZEICHEN, rangliste: await rangliste(supabase, heute),
      shop: shop || [], einloesungen: meine || [], einsprueche: einsprueche || [], klausurBoni: klausurBoni || [],
    });
  }

  // ---------- Neue Lernrunde zusammenstellen ----------
  if (action === "vk_runde") {
    const verbot = nurKind(); if (verbot) return verbot;
    const sprache = String(body.sprache || "");
    if (!SPRACHEN_PRO_KIND[user].includes(sprache)) return json({ error: "sprache_nicht_erlaubt" }, 400);
    const thema = body.thema ? String(body.thema) : null;
    const klasse = await klasseVon(supabase, user);
    const alleWoerter = await sichtbareWoerter(supabase, user, sprache, klasse);
    const pool = thema ? alleWoerter.filter((w) => w.thema === thema) : alleWoerter;
    if (pool.length < 4) return json({ error: "zu_wenig_woerter" }, 400);
    const fm = await fortschrittMap(supabase, user);

    // Gerade erst abgefragte Wörter bekommen eine Pause, damit nicht dieselben Wörter Runde für Runde kommen.
    const pauseBis = Date.now() - PAUSE_MINUTEN * 60000;
    const inPause = (w: any) => { const z = fm.get(w.id)?.zuletzt; return !!z && new Date(z).getTime() > pauseBis; };
    const faellig = mischen(pool.filter((w) => fm.get(w.id)?.faellig_am <= heute && !inPause(w)))
      .sort((a, b) => String(fm.get(a.id).faellig_am).localeCompare(String(fm.get(b.id).faellig_am)) || fm.get(a.id).box - fm.get(b.id).box);
    const neu = mischen(pool.filter((w) => !fm.has(w.id)));
    const rest = mischen(pool.filter((w) => fm.has(w.id) && fm.get(w.id).faellig_am > heute && !inPause(w)))
      .sort((a, b) => String(fm.get(a.id).faellig_am).localeCompare(String(fm.get(b.id).faellig_am)));
    const pausiert = mischen(pool.filter((w) => inPause(w)));
    // höchstens 4 Wiederholungen (die am längsten fälligen zuerst), Rest neue Wörter aus allen Themen;
    // nur wenn das nicht reicht: weitere fällige, dann bald fällige, zuletzt pausierte Wörter.
    const auswahl: any[] = [...faellig.slice(0, MAX_FAELLIG_PRO_RUNDE)];
    for (const w of [...neu, ...faellig.slice(MAX_FAELLIG_PRO_RUNDE), ...rest, ...pausiert]) {
      if (auswahl.length >= RUNDE_GROESSE) break;
      if (!auswahl.includes(w)) auswahl.push(w);
    }

    const fragen = mischen(auswahl).map((w) => {
      const box = fm.get(w.id)?.box ?? 0;
      // Abgefragt wird immer das deutsche Wort, geantwortet in der Fremdsprache.
      // In der Regel wird getippt; nur ab und zu (ca. jede 5. Frage) gibt es Auswahlfelder zur Abwechslung.
      const typ = Math.random() < MC_ANTEIL ? "mc" : "tippen";
      const richtung = "de2f";
      const frage = richtung === "de2f" ? w.wort_de : w.wort_fremd;
      const loesung = richtung === "de2f" ? w.wort_fremd : w.wort_de;
      let optionen: string[] | undefined;
      if (typ === "mc") {
        const passt = (x: any) => x.id !== w.id && norm(x.wort_de) !== norm(w.wort_de) && norm(x.wort_fremd) !== norm(w.wort_fremd);
        const gleichesThema = mischen(alleWoerter.filter((x) => x.thema === w.thema && passt(x)));
        const andere = mischen(alleWoerter.filter((x) => x.thema !== w.thema && passt(x)));
        const ablenker: string[] = [];
        for (const x of [...gleichesThema, ...andere]) {
          const t = richtung === "de2f" ? x.wort_fremd : x.wort_de;
          if (!ablenker.some((a) => norm(a) === norm(t)) && norm(t) !== norm(loesung)) ablenker.push(t);
          if (ablenker.length === 3) break;
        }
        optionen = mischen([loesung, ...ablenker]);
      }
      return { id: w.id, typ, richtung, frage, loesung, optionen, thema: w.thema, box };
    });
    return json({ sprache, thema, fragen });
  }

  // ---------- Runde auswerten & belohnen ----------
  if (action === "vk_runde_ende") {
    const verbot = nurKind(); if (verbot) return verbot;
    const sprache = String(body.sprache || "");
    if (!SPRACHEN_PRO_KIND[user].includes(sprache)) return json({ error: "sprache_nicht_erlaubt" }, 400);
    const antworten = (Array.isArray(body.antworten) ? body.antworten : []).slice(0, 20);
    const ids = [...new Set(antworten.map((a: any) => String(a.id)))];
    if (!ids.length) return json({ error: "keine_antworten" }, 400);
    const klasse = await klasseVon(supabase, user);
    const { data: woerter } = await supabase.from("quiz_vokabeln").select("id, wort_de, wort_fremd, klasse, besitzer, sprache").in("id", ids);
    const wm = new Map((woerter || [])
      .filter((w: any) => w.sprache === sprache && w.klasse <= klasse && (!w.besitzer || w.besitzer === user))
      .map((w: any) => [w.id, w]));
    const fm = await fortschrittMap(supabase, user);

    let xp = 0, richtig = 0, kette = 0, tippGesamt = 0, tippRichtig = 0;
    const gesehen = new Set<string>();
    const ergebnis: any[] = [];
    const updates: any[] = [];
    for (const a of antworten) {
      const w: any = wm.get(String(a.id));
      if (!w || gesehen.has(w.id)) continue;
      gesehen.add(w.id);
      const richtung = a.richtung === "f2de" ? "f2de" : "de2f";
      const loesung = richtung === "de2f" ? w.wort_fremd : w.wort_de;
      let status = "falsch", hinweis: string | undefined;
      if (a.typ === "tippen") {
        tippGesamt++;
        ({ status, hinweis } = bewerteTippen(String(a.antwort || ""), loesung));
        if (status !== "falsch") tippRichtig++;
      } else {
        status = norm(String(a.antwort || "")) === norm(loesung) ? "richtig" : "falsch";
      }
      const ok = status !== "falsch";
      if (ok) {
        richtig++; kette++;
        xp += a.typ === "tippen" ? (status === "richtig" ? 15 : 12) : 10;
        if (kette % 5 === 0) xp += 10; // Kombo-Bonus
      } else kette = 0;
      const alt = fm.get(w.id);
      const box = ok ? Math.min((alt?.box ?? 0) + 1, 5) : 0;
      updates.push({
        name: user, vokabel_id: w.id, box, box_vorher: alt?.box ?? 0,
        richtig: (alt?.richtig ?? 0) + (ok ? 1 : 0), falsch: (alt?.falsch ?? 0) + (ok ? 0 : 1),
        faellig_am: plusTage(heute, ok ? INTERVALLE[box] : 0), zuletzt: new Date().toISOString(),
      });
      fm.set(w.id, { box });
      ergebnis.push({ id: w.id, status, hinweis, loesung });
    }
    const gesamt = ergebnis.length;
    if (!gesamt) return json({ error: "keine_gueltigen_antworten" }, 400);
    if (updates.length) await supabase.from("vokabel_fortschritt").upsert(updates);

    const vollstaendig = gesamt >= 8;
    const perfekt = gesamt >= RUNDE_GROESSE && richtig === gesamt;
    if (vollstaendig) xp += 20;
    if (perfekt) xp += 30;

    // Münzen mit Tageslimit
    const { data: letzteLogs } = await supabase.from("lern_log").select("muenzen, sprache, gesamt, created_at").eq("name", user)
      .gte("created_at", new Date(Date.now() - 8 * 86400000).toISOString());
    const heuteLogs = (letzteLogs || []).filter((l: any) => berlinDatum(new Date(l.created_at)) === heute);
    const muenzenHeute = heuteLogs.reduce((s: number, l: any) => s + l.muenzen, 0);
    const rundenMuenzenVoll = rundenMuenzenRoh(richtig, vollstaendig, perfekt);
    let rundenMuenzen = rundenMuenzenVoll;
    rundenMuenzen = Math.max(0, Math.min(rundenMuenzen, MUENZ_TAGESLIMIT - muenzenHeute));
    const bonus: { grund: string; muenzen: number }[] = [];

    // Profil, Serie, Abzeichen
    const profil = await profilHolen(supabase, user);
    const levelVorher = levelVon(profil);
    // Tagesbremse: ab der 4. vollständigen Runde am Tag nur halbe XP
    const rundenHeuteVorher = heuteLogs.filter((l: any) => l.gesamt > 0).length;
    const xpGedrosselt = rundenHeuteVorher >= VOLLE_XP_RUNDEN_PRO_TAG;
    if (xpGedrosselt) xp = Math.round(xp / 2);
    let streak = profil.streak || 0;
    if (vollstaendig && profil.letzter_lerntag !== heute) {
      streak = profil.letzter_lerntag === plusTage(heute, -1) ? streak + 1 : 1;
      if (STREAK_BONI[streak]) bonus.push({ grund: `🔥 ${streak} Tage am Stück`, muenzen: STREAK_BONI[streak] });
    }
    const hatte = new Set<string>(profil.abzeichen || []);
    const neueAbzeichen: string[] = [];
    const vergib = (id: string, bedingung: boolean) => {
      if (bedingung && !hatte.has(id)) { hatte.add(id); neueAbzeichen.push(id); }
    };
    let gemeistert = 0;
    for (const f of fm.values()) if (f.box >= GEMEISTERT_AB_BOX) gemeistert++;
    const stunde = berlinStunde();
    const ws = wochenStart(heute);
    const sprachenWoche = new Set<string>([sprache, ...(letzteLogs || [])
      .filter((l: any) => berlinDatum(new Date(l.created_at)) >= ws).map((l: any) => l.sprache)]);
    vergib("erste_runde", vollstaendig);
    vergib("perfekt", perfekt);
    vergib("tipp_profi", tippGesamt >= 5 && tippRichtig === tippGesamt);
    vergib("streak_3", streak >= 3);
    vergib("streak_7", streak >= 7);
    vergib("streak_14", streak >= 14);
    vergib("streak_30", streak >= 30);
    vergib("meister_50", gemeistert >= 50);
    vergib("meister_150", gemeistert >= 150);
    vergib("meister_300", gemeistert >= 300);
    vergib("fleissig", vollstaendig && heuteLogs.filter((l: any) => l.gesamt > 0).length + 1 >= 3);
    vergib("polyglott", SPRACHEN_PRO_KIND[user].every((s) => sprachenWoche.has(s)));
    vergib("fruehaufsteher", vollstaendig && stunde < 7.5);
    vergib("nachteule", vollstaendig && stunde >= 21);
    for (const id of neueAbzeichen) {
      const a = ABZEICHEN.find((x) => x.id === id)!;
      bonus.push({ grund: `${a.emoji} Abzeichen „${a.name}“`, muenzen: ABZEICHEN_BONUS });
    }

    const neuXp = profil.xp + xp;
    for (const lb of levelBonus(levelVorher, levelVon(profil, neuXp))) {
      bonus.push({ grund: `⬆️ Level ${lb.level} erreicht`, muenzen: lb.muenzen });
    }
    await supabase.from("lern_profil").update({
      xp: neuXp, streak, streak_max: Math.max(profil.streak_max || 0, streak),
      letzter_lerntag: vollstaendig ? heute : profil.letzter_lerntag,
      abzeichen: [...hatte], updated_at: new Date().toISOString(),
    }).eq("name", user);
    await supabase.from("lern_log").insert({
      name: user, sprache, thema: body.thema ? String(body.thema).slice(0, 60) : null,
      richtig, gesamt, xp, muenzen: rundenMuenzen,
    });
    const muenzenGesamt = rundenMuenzen + bonus.reduce((s, b) => s + b.muenzen, 0);
    let kontostand = profil.muenzen;
    if (muenzenGesamt > 0) {
      const { data } = await supabase.rpc("vk_muenzen_buchen", { p_name: user, p_delta: muenzenGesamt });
      kontostand = data ?? kontostand + muenzenGesamt;
    }
    const levelNachher = levelVon(profil, neuXp);
    if (levelNachher > levelVorher && levelNachher % 5 === 0) {
      await pinnwand(supabase, user, `🏆 ${user} hat in der Vokabel-Arena Level ${levelNachher} erreicht!`);
    }
    return json({
      ergebnis, richtig, gesamt, xp, rundenMuenzen, bonus, muenzenGesamt, kontostand,
      limitErreicht: rundenMuenzen < rundenMuenzenVoll,
      neueAbzeichen, levelVorher, levelNachher, xpGesamt: neuXp, streak, perfekt, xpGedrosselt,
    });
  }

  // ---------- Eigene Vokabeln ----------
  if (action === "vk_eigene_speichern") {
    const kind = zielKind();
    if (!kind) return json({ error: "kind_fehlt" }, 400);
    const sprache = String(body.sprache || "");
    if (!SPRACHEN_PRO_KIND[kind].includes(sprache)) return json({ error: "sprache_nicht_erlaubt" }, 400);
    const thema = String(body.thema || "").trim().slice(0, 40);
    if (!thema) return json({ error: "thema_fehlt" }, 400);
    const zeilen = String(body.text || "").split(/\r?\n/).map((z) => z.trim()).filter(Boolean).slice(0, 80);
    const paare: { de: string; fremd: string }[] = [];
    const fehler: string[] = [];
    for (const z of zeilen) {
      const m = z.match(/^(.+?)\s*(?:=|;|\t| - | – )\s*(.+)$/);
      if (!m || m[1].length > 80 || m[2].length > 80) { fehler.push(z); continue; }
      paare.push({ de: m[1].trim(), fremd: m[2].trim() });
    }
    if (!paare.length) return json({ error: "keine_paare", fehler }, 400);
    const klasse = await klasseVon(supabase, kind);
    const { error } = await supabase.from("quiz_vokabeln").insert(paare.map((p) => ({
      sprache, niveau: "eigen", wort_de: p.de, wort_fremd: p.fremd, klasse, thema,
      quelle: "eigen", besitzer: kind, erstellt_von: user,
    })));
    if (error) return json({ error: "db_error", detail: error.message }, 500);
    // Abzeichen für die erste eigene Liste
    const profil = await profilHolen(supabase, kind);
    const ab = new Set<string>(profil.abzeichen || []);
    let neuesAbzeichen = false;
    if (isKind && !ab.has("eigene_liste")) {
      ab.add("eigene_liste");
      neuesAbzeichen = true;
      await supabase.from("lern_profil").update({ abzeichen: [...ab] }).eq("name", kind);
      await supabase.rpc("vk_muenzen_buchen", { p_name: kind, p_delta: ABZEICHEN_BONUS });
    }
    return json({ ok: true, anzahl: paare.length, fehler, neuesAbzeichen });
  }

  if (action === "vk_thema_loeschen") {
    const kind = zielKind();
    if (!kind) return json({ error: "kind_fehlt" }, 400);
    const { error } = await supabase.from("quiz_vokabeln").delete()
      .eq("besitzer", kind).eq("sprache", String(body.sprache || "")).eq("thema", String(body.thema || ""));
    if (error) return json({ error: "db_error" }, 500);
    return json({ ok: true });
  }

  // ---------- KI erstellt eine Vokabelliste zu einem Wunschthema ----------
  if (action === "vk_ki_thema") {
    const kind = zielKind();
    if (!kind) return json({ error: "kind_fehlt" }, 400);
    if (!anthropicKey) return json({ error: "no_api_key" }, 500);
    const sprache = String(body.sprache || "");
    if (!SPRACHEN_PRO_KIND[kind].includes(sprache)) return json({ error: "sprache_nicht_erlaubt" }, 400);
    const thema = String(body.thema || "").trim().slice(0, 40);
    if (thema.length < 3) return json({ error: "thema_fehlt" }, 400);
    const anzahl = Math.min(Math.max(Number(body.anzahl) || 20, 8), 30);
    const { data: heutige } = await supabase.from("quiz_vokabeln").select("thema, created_at")
      .eq("erstellt_von", user).eq("quelle", "ki_eigen").gte("created_at", new Date(Date.now() - 36 * 3600000).toISOString());
    const themenHeute = new Set((heutige || []).filter((r: any) => berlinDatum(new Date(r.created_at)) === heute).map((r: any) => r.thema));
    if (themenHeute.size >= KI_LISTEN_PRO_TAG) return json({ error: "ki_limit" }, 429);

    const klasse = await klasseVon(supabase, kind);
    const lernjahr = klasse - SPRACH_START[sprache] + 1;
    const regeln: Record<string, string> = {
      en: 'Englische Verben mit "to" (z. B. "to travel"), Substantive ohne Artikel.',
      fr: 'Französische Substantive mit bestimmtem Artikel; bei l\' das Genus in Klammern, z. B. "l\'école (f.)".',
      es: 'Spanische Substantive mit bestimmtem Artikel (el/la/los/las).',
    };
    const prompt = `Erstelle ${anzahl} Vokabeln zum Thema "${thema}" für ${SPRACH_NAME[sprache]} im ${lernjahr}. Lernjahr ` +
      `(Klasse ${klasse}, Gymnasium in Schleswig-Holstein). Wähle typische Lehrbuch-Vokabeln für dieses Niveau. ` +
      `${regeln[sprache]} Deutsche Substantive mit Artikel. Keine Duplikate. ` +
      `Antworte NUR mit einem JSON-Array im Format [{"de":"…","fremd":"…"}], ohne weiteren Text.`;
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": anthropicKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "claude-haiku-5-5", max_tokens: 6000,
        system: "Du bist ein erfahrener Fremdsprachenlehrer und erstellst korrekte Vokabellisten. Du antwortest ausschließlich mit gültigem JSON.",
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!resp.ok) return json({ error: "anthropic_error", detail: await resp.text() }, 502);
    const data = await resp.json();
    const text = (data?.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    let liste: any[] = [];
    try { liste = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)); } catch { /* unten behandelt */ }
    const paare = (Array.isArray(liste) ? liste : [])
      .filter((p) => p && typeof p.de === "string" && typeof p.fremd === "string" && p.de.trim() && p.fremd.trim())
      .slice(0, anzahl)
      .map((p) => ({
        sprache, niveau: "ki", wort_de: p.de.trim().slice(0, 80), wort_fremd: p.fremd.trim().slice(0, 80),
        klasse, thema, quelle: "ki_eigen", besitzer: kind, erstellt_von: user,
      }));
    if (paare.length < 4) {
      return json({
        error: "ki_antwort_unbrauchbar",
        detail: { stop: data?.stop_reason, bloecke: (data?.content || []).map((b: any) => b.type), anfang: text.slice(0, 200) },
      }, 502);
    }
    const { error } = await supabase.from("quiz_vokabeln").insert(paare);
    if (error) return json({ error: "db_error", detail: error.message }, 500);
    return json({ ok: true, anzahl: paare.length, beispiele: paare.slice(0, 3).map((p) => `${p.wort_de} = ${p.wort_fremd}`) });
  }

  // ---------- Foto einer Vokabelheft-/Buchseite auslesen ----------
  if (action === "vk_foto_lesen") {
    const kind = zielKind();
    if (!kind) return json({ error: "kind_fehlt" }, 400);
    if (!anthropicKey) return json({ error: "no_api_key" }, 500);
    const sprache = String(body.sprache || "");
    if (!SPRACHEN_PRO_KIND[kind].includes(sprache)) return json({ error: "sprache_nicht_erlaubt" }, 400);
    const block = bildBlock(body.bild);
    if (!block) return json({ error: "bild_ungueltig" }, 400);
    if (!(await kiLimitOk(supabase, user, "vokabel_foto", 10))) return json({ error: "foto_limit" }, 429);
    const prompt = `Auf dem Foto ist eine Seite aus einem Vokabelheft oder Schulbuch für ${SPRACH_NAME[sprache]}. ` +
      `Lies ALLE Vokabelpaare ab (Wort in der Fremdsprache und deutsche Bedeutung). Übernimm die Schreibweise genau, ` +
      `inklusive Akzenten, Artikeln und Klammerzusätzen. Ergänze nichts, was nicht auf dem Foto steht, und lass Unleserliches weg. ` +
      `Ignoriere Beispielsätze, Lautschrift und Seitenzahlen. Wenn eine Überschrift (z. B. Unit, Lektion, Thema) erkennbar ist, ` +
      `nimm sie als Thema, sonst ein kurzes passendes Thema (max. 4 Wörter). ` +
      `Antworte NUR mit JSON: {"thema":"…","paare":[{"de":"…","fremd":"…"}]}. Ohne erkennbare Vokabeln: {"thema":"","paare":[]}`;
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": anthropicKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "claude-haiku-5-5", max_tokens: 8000,
        system: "Du liest handschriftliche und gedruckte Vokabellisten sehr genau ab. Du antwortest ausschließlich mit gültigem JSON.",
        messages: [{ role: "user", content: [block, { type: "text", text: prompt }] }],
      }),
    });
    if (!resp.ok) return json({ error: "anthropic_error", detail: await resp.text() }, 502);
    const data = await resp.json();
    const text = (data?.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    let erg: any = {};
    try { erg = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { /* unten behandelt */ }
    const sauber = (x: string) => x.replace(/[=\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const paare = (Array.isArray(erg.paare) ? erg.paare : [])
      .filter((p: any) => p && typeof p.de === "string" && typeof p.fremd === "string")
      .map((p: any) => ({ de: sauber(p.de), fremd: sauber(p.fremd) }))
      .filter((p: any) => p.de && p.fremd)
      .slice(0, 80);
    if (!paare.length) return json({ error: "keine_vokabeln_erkannt" }, 422);
    return json({
      ok: true, anzahl: paare.length, thema: sauber(String(erg.thema || "")).slice(0, 40),
      zeilen: paare.map((p: any) => `${p.de} = ${p.fremd}`).join("\n"),
    });
  }

  // ---------- „Ich hatte recht“: Einspruch gegen eine falsch gewertete Tipp-Antwort ----------
  if (action === "vk_einspruch") {
    const verbot = nurKind(); if (verbot) return verbot;
    const antwort = String(body.antwort || "").trim().slice(0, 80);
    if (!antwort) return json({ error: "antwort_fehlt" }, 400);
    const { data: w } = await supabase.from("quiz_vokabeln").select("id, sprache, wort_de, wort_fremd, besitzer")
      .eq("id", body.vokabel_id).maybeSingle();
    if (!w || (w.besitzer && w.besitzer !== user) || !SPRACHEN_PRO_KIND[user].includes(w.sprache)) {
      return json({ error: "nicht_gefunden" }, 404);
    }
    // Nur für Wörter, die gerade (innerhalb von 24 h) falsch beantwortet wurden – und nur, wenn die Antwort wirklich als falsch gilt.
    const { data: f } = await supabase.from("vokabel_fortschritt").select("zuletzt, falsch")
      .eq("name", user).eq("vokabel_id", w.id).maybeSingle();
    if (!f || f.falsch < 1 || Date.now() - new Date(f.zuletzt).getTime() > 24 * 3600000) return json({ error: "zu_alt" }, 400);
    if (bewerteTippen(antwort, w.wort_fremd).status !== "falsch") return json({ error: "war_richtig" }, 400);
    const { data: offen } = await supabase.from("einsprueche").select("id, vokabel_id").eq("name", user).eq("status", "offen");
    if ((offen || []).some((e: any) => e.vokabel_id === w.id)) return json({ ok: true, schon: true });
    if ((offen || []).length >= 15) return json({ error: "zu_viele_einsprueche" }, 429);
    const { error } = await supabase.from("einsprueche").insert({
      name: user, vokabel_id: w.id, sprache: w.sprache, frage: w.wort_de, loesung: w.wort_fremd, antwort,
    });
    if (error) return json({ error: "db_error", detail: error.message }, 500);
    await elternMelden(supabase, {
      title: `🙋 Einspruch von ${user}`,
      body: `„${w.wort_de}“: ${user} schrieb „${antwort}“ (gespeichert: ${w.wort_fremd}) – bitte in der Vokabel-Arena prüfen.`,
      url: "./#vokabeln", tag: `einspruch-${w.id}-${user}`,
    });
    return json({ ok: true });
  }

  if (action === "vk_einspruch_bearbeiten") {
    const verbot = nurEltern(); if (verbot) return verbot;
    const status = body.status === "angenommen" ? "angenommen" : "abgelehnt";
    const { data: e } = await supabase.from("einsprueche").select("*").eq("id", body.id).eq("status", "offen").maybeSingle();
    if (!e) return json({ error: "nicht_gefunden" }, 404);
    await supabase.from("einsprueche").update({ status, bearbeitet_von: user, bearbeitet_am: new Date().toISOString() }).eq("id", e.id);
    if (status === "angenommen") {
      // Lernstand wiederherstellen: so, als wäre die Antwort richtig gewesen.
      const { data: f } = await supabase.from("vokabel_fortschritt").select("*").eq("name", e.name).eq("vokabel_id", e.vokabel_id).maybeSingle();
      if (f) {
        const box = Math.max(f.box, Math.min((f.box_vorher ?? 0) + 1, 5));
        await supabase.from("vokabel_fortschritt").update({
          box, richtig: f.richtig + 1, falsch: Math.max(0, f.falsch - 1), faellig_am: plusTage(heute, INTERVALLE[box]),
        }).eq("name", e.name).eq("vokabel_id", e.vokabel_id);
      }
      // Punkte nachträglich gutschreiben (wie eine richtige Tipp-Antwort)
      const p = await profilHolen(supabase, e.name);
      await supabase.from("lern_profil").update({ xp: p.xp + 15, updated_at: new Date().toISOString() }).eq("name", e.name);
      await supabase.from("lern_log").insert({ name: e.name, sprache: e.sprache, thema: "Einspruch", richtig: 1, gesamt: 0, xp: 15, muenzen: 1 });
      const lvBonus = levelBonus(levelVon(p), levelVon(p, p.xp + 15)).reduce((s2, b) => s2 + b.muenzen, 0);
      await supabase.rpc("vk_muenzen_buchen", { p_name: e.name, p_delta: 1 + lvBonus });
      // Antwort als gültige Alternative übernehmen (gilt dann für alle, die dieses Wort lernen)
      if (body.uebernehmen) {
        const { data: w } = await supabase.from("quiz_vokabeln").select("wort_fremd").eq("id", e.vokabel_id).maybeSingle();
        if (w && bewerteTippen(e.antwort, w.wort_fremd).status === "falsch") {
          await supabase.from("quiz_vokabeln").update({ wort_fremd: `${w.wort_fremd} / ${e.antwort}`.slice(0, 160) }).eq("id", e.vokabel_id);
        }
      }
      await pinnwand(supabase, user, `🙋 ${e.name}: „${e.antwort}“ für „${e.frage}“ zählt als richtig (+15 XP, +1 🪙).`);
    }
    return json({ ok: true });
  }

  // ---------- Klausur-Bonus bestätigen (Eltern) ----------
  if (action === "vk_klausurbonus_bearbeiten") {
    const verbot = nurEltern(); if (verbot) return verbot;
    const status = body.status === "bestaetigt" ? "bestaetigt" : "abgelehnt";
    const { data: b } = await supabase.from("klausur_boni").select("*").eq("id", body.id).eq("status", "offen").maybeSingle();
    if (!b) return json({ error: "nicht_gefunden" }, 404);
    await supabase.from("klausur_boni").update({ status, bearbeitet_von: user, bearbeitet_am: new Date().toISOString() }).eq("id", b.id);
    if (status === "bestaetigt") {
      await supabase.rpc("vk_muenzen_buchen", { p_name: b.name, p_delta: b.muenzen });
      await pinnwand(supabase, user, `📅 ${b.name}: +${b.muenzen} 🪙 fürs Eintragen von ${b.fach}${b.datum ? ` am ${b.datum}` : ""} – gut organisiert!`);
    }
    return json({ ok: true });
  }

  // ---------- Shop: Kinder lösen ein ----------
  if (action === "vk_einloesen") {
    const verbot = nurKind(); if (verbot) return verbot;
    const { data: b } = await supabase.from("belohnungen").select("*").eq("id", body.belohnung_id).eq("aktiv", true).maybeSingle();
    if (!b) return json({ error: "nicht_gefunden" }, 404);
    const ich = await profilHolen(supabase, user);
    if (levelVon(ich) < (b.ab_level || 1)) return json({ error: "level_zu_niedrig", ab_level: b.ab_level }, 400);
    const { data: stand, error } = await supabase.rpc("vk_muenzen_buchen", { p_name: user, p_delta: -b.kosten });
    if (error) return json({ error: "zu_wenig_muenzen" }, 400);
    await supabase.from("einloesungen").insert({ name: user, belohnung_id: b.id, titel: b.titel, emoji: b.emoji, kosten: b.kosten });
    await pinnwand(supabase, user, `${b.emoji} ${user} möchte „${b.titel}“ einlösen (${b.kosten} 🪙) – bitte in der Vokabel-Arena bestätigen.`);
    await elternMelden(supabase, {
      title: `${b.emoji} ${user} möchte eine Belohnung einlösen`,
      body: `„${b.titel}“ für ${b.kosten} 🪙 – bitte in der Vokabel-Arena freigeben.`,
      url: "./#vokabeln", tag: `einloesung-${user}-${b.id}`,
    });
    return json({ ok: true, kontostand: stand });
  }

  if (action === "vk_einloesung_zurueckziehen") {
    const verbot = nurKind(); if (verbot) return verbot;
    const { data: e } = await supabase.from("einloesungen").select("*").eq("id", body.id).eq("name", user).eq("status", "offen").maybeSingle();
    if (!e) return json({ error: "nicht_gefunden" }, 404);
    await supabase.from("einloesungen").delete().eq("id", e.id);
    const { data: stand } = await supabase.rpc("vk_muenzen_buchen", { p_name: user, p_delta: e.kosten });
    return json({ ok: true, kontostand: stand });
  }

  // ---------- Eltern: Überblick & Verwaltung ----------
  if (action === "vk_eltern") {
    const verbot = nurEltern(); if (verbot) return verbot;
    const kinder = [];
    for (const k of KINDER) {
      const klasse = await klasseVon(supabase, k);
      const p = await profilHolen(supabase, k);
      const fm = await fortschrittMap(supabase, k);
      const proSprache: Record<string, { gemeistert: number; geuebt: number; faellig: number }> = {};
      const ids = [...fm.keys()];
      const sprachVon = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 150) {
        const { data } = await supabase.from("quiz_vokabeln").select("id, sprache").in("id", ids.slice(i, i + 150));
        for (const w of data || []) sprachVon.set(w.id, w.sprache);
      }
      for (const s of SPRACHEN_PRO_KIND[k]) proSprache[s] = { gemeistert: 0, geuebt: 0, faellig: 0 };
      for (const [id, f] of fm) {
        const s = sprachVon.get(id);
        if (!s || !proSprache[s]) continue;
        proSprache[s].geuebt++;
        if (f.box >= GEMEISTERT_AB_BOX) proSprache[s].gemeistert++;
        if (f.faellig_am <= heute) proSprache[s].faellig++;
      }
      kinder.push({
        name: k, klasse, xp: p.xp, level: levelVon(p), muenzen: p.muenzen,
        streak: aktuelleStreak(p, heute), streakMax: p.streak_max, letzterLerntag: p.letzter_lerntag,
        abzeichen: (p.abzeichen || []).length,
        sprachen: SPRACHEN_PRO_KIND[k].map((s) => ({ code: s, name: SPRACH_NAME[s], ...proSprache[s] })),
      });
    }
    const { data: offen } = await supabase.from("einloesungen").select("*").eq("status", "offen").order("created_at");
    const { data: einsprueche } = await supabase.from("einsprueche").select("*").eq("status", "offen").order("created_at");
    const { data: klausurBoni } = await supabase.from("klausur_boni").select("*").eq("status", "offen").order("created_at");
    const { data: verlauf } = await supabase.from("einloesungen").select("*").neq("status", "offen")
      .order("bearbeitet_am", { ascending: false }).limit(10);
    const { data: belohnungen } = await supabase.from("belohnungen").select("*").order("aktiv", { ascending: false }).order("ab_level").order("kosten");
    const eigeneThemen = await alle((von, bis) =>
      supabase.from("quiz_vokabeln").select("besitzer, sprache, thema, quelle").not("besitzer", "is", null).order("id").range(von, bis)
    );
    const themenMap = new Map<string, any>();
    for (const t of eigeneThemen) {
      const key = `${t.besitzer}|${t.sprache}|${t.thema}`;
      if (!themenMap.has(key)) themenMap.set(key, { besitzer: t.besitzer, sprache: t.sprache, thema: t.thema, quelle: t.quelle, anzahl: 0 });
      themenMap.get(key).anzahl++;
    }
    return json({
      kinder, offen: offen || [], einsprueche: einsprueche || [], klausurBoni: klausurBoni || [], verlauf: verlauf || [], belohnungen: belohnungen || [],
      eigeneThemen: [...themenMap.values()], rangliste: await rangliste(supabase, heute),
      sprachenProKind: SPRACHEN_PRO_KIND, sprachName: SPRACH_NAME,
    });
  }

  if (action === "vk_einloesung_bearbeiten") {
    const verbot = nurEltern(); if (verbot) return verbot;
    const status = body.status === "abgelehnt" ? "abgelehnt" : "erledigt";
    const { data: e } = await supabase.from("einloesungen").select("*").eq("id", body.id).eq("status", "offen").maybeSingle();
    if (!e) return json({ error: "nicht_gefunden" }, 404);
    await supabase.from("einloesungen").update({ status, bearbeitet_von: user, bearbeitet_am: new Date().toISOString() }).eq("id", e.id);
    if (status === "abgelehnt") await supabase.rpc("vk_muenzen_buchen", { p_name: e.name, p_delta: e.kosten });
    await pinnwand(supabase, user, status === "erledigt"
      ? `✅ ${e.name}: „${e.titel}“ ist freigegeben – viel Spaß!`
      : `↩️ ${e.name}: „${e.titel}“ wurde abgelehnt, die ${e.kosten} 🪙 sind zurück auf deinem Konto.`);
    return json({ ok: true });
  }

  if (action === "vk_belohnung_speichern") {
    const verbot = nurEltern(); if (verbot) return verbot;
    const titel = String(body.titel || "").trim().slice(0, 60);
    const kosten = Math.round(Number(body.kosten));
    const emoji = String(body.emoji || "🎁").trim().slice(0, 8) || "🎁";
    const abLevel = Math.min(Math.max(Math.round(Number(body.ab_level) || 1), 1), 50);
    if (body.id) {
      const upd: any = {};
      if (body.ab_level !== undefined) upd.ab_level = abLevel;
      if (typeof body.aktiv === "boolean") upd.aktiv = body.aktiv;
      if (titel) upd.titel = titel;
      if (kosten > 0) upd.kosten = kosten;
      if (body.emoji) upd.emoji = emoji;
      const { error } = await supabase.from("belohnungen").update(upd).eq("id", body.id);
      if (error) return json({ error: "db_error" }, 500);
    } else {
      if (!titel || !(kosten > 0)) return json({ error: "ungueltig" }, 400);
      const { error } = await supabase.from("belohnungen").insert({ titel, kosten, emoji, aktiv: true, ab_level: abLevel });
      if (error) return json({ error: "db_error" }, 500);
    }
    return json({ ok: true });
  }

  return json({ error: "unknown_action" }, 400);
}
