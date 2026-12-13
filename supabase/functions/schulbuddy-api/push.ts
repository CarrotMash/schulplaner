// Handy-Benachrichtigungen (Web Push) für Klausur-Erinnerungen.
// Die VAPID-Schlüssel erzeugt die Funktion beim ersten Bedarf selbst und legt sie in
// `app_geheimnisse` ab (nur mit Service-Role lesbar). Erinnert wird 3 Tage und 1 Tag vorher,
// jeweils das betroffene Kind und beide Eltern; `push_log` verhindert Doppelungen.

// deno-lint-ignore-file no-explicit-any
import webpush from "npm:web-push@3.6.7";

const ELTERN = ["Papa", "Mama"];
const KINDER = ["Mila", "Jojo", "Mikko"];
const ERINNERUNG_TAGE = [3, 1];
const WOCHENTAG = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

let vapidGesetzt = false;
let vapidPublic = "";

async function geheimnis(supabase: any, name: string): Promise<string | null> {
  const { data } = await supabase.from("app_geheimnisse").select("wert").eq("name", name).maybeSingle();
  return data?.wert ?? null;
}

async function vapid(supabase: any): Promise<string> {
  if (vapidGesetzt) return vapidPublic;
  let pub = await geheimnis(supabase, "vapid_public");
  let priv = await geheimnis(supabase, "vapid_private");
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys();
    // Falls zwei Aufrufe gleichzeitig erzeugen: der erste gewinnt, danach neu lesen.
    await supabase.from("app_geheimnisse").upsert(
      [{ name: "vapid_public", wert: k.publicKey }, { name: "vapid_private", wert: k.privateKey }],
      { onConflict: "name", ignoreDuplicates: true },
    );
    pub = await geheimnis(supabase, "vapid_public");
    priv = await geheimnis(supabase, "vapid_private");
  }
  webpush.setVapidDetails("mailto:schulbuddy@example.invalid", pub!, priv!);
  vapidGesetzt = true;
  vapidPublic = pub!;
  return vapidPublic;
}

function berlinDatum(d: Date = new Date()): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
}
function plusTage(datum: string, n: number): string {
  const d = new Date(datum + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function datumText(iso: string): string {
  const d = new Date(iso + "T12:00:00Z");
  return `${WOCHENTAG[d.getUTCDay()]}, ${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
}

// Schickt eine Meldung an alle Geräte der genannten Personen; abgelaufene Abos werden entfernt.
async function sendeAn(supabase: any, namen: string[], meldung: Record<string, unknown>): Promise<number> {
  await vapid(supabase);
  const { data: abos } = await supabase.from("push_abos").select("id, endpoint, p256dh, auth").in("name", namen);
  let ok = 0;
  for (const a of abos || []) {
    try {
      await webpush.sendNotification(
        { endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
        JSON.stringify(meldung),
        { TTL: 24 * 3600 },
      );
      ok++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await supabase.from("push_abos").delete().eq("id", a.id);
      else console.error("push_fehler", e?.statusCode, String(e?.body || e));
    }
  }
  return ok;
}

// Meldung an die Eltern (z. B. wenn etwas freizugeben ist); Fehler dürfen die eigentliche Aktion nie stören
export async function elternMelden(supabase: any, meldung: Record<string, unknown>): Promise<void> {
  try { await sendeAn(supabase, ELTERN, meldung); } catch (e) { console.error("eltern_push", String(e)); }
}

// Aktionen ohne Login (nur der tägliche Cron-Job)
export async function pushOhneLogin(
  action: string, body: Record<string, any>, supabase: any, json: (b: unknown, s?: number) => Response,
): Promise<Response | null> {
  // Export für das Google-Apps-Skript in Papas Google-Konto (Klausuren → Google Kalender), eigenes Token
  if (action === "kalender_export") {
    const token = await geheimnis(supabase, "kalender_token");
    if (!token || String(body.kalender_token || "") !== token) return json({ error: "forbidden" }, 403);
    const { data } = await supabase.from("klausuren").select("id, titel, child, start_date, note")
      .gte("start_date", berlinDatum()).order("start_date");
    return json({
      klausuren: (data || []).map((k: any) => ({
        id: k.id, child: k.child, fach: String(k.titel || "").split("\n").pop() || "Klausur",
        start_date: String(k.start_date).slice(0, 10), note: k.note || "",
      })),
    });
  }
  if (action !== "push_erinnerungen") return null;
  const token = await geheimnis(supabase, "cron_token");
  if (!token || String(body.cron_token || "") !== token) return json({ error: "forbidden" }, 403);
  const heute = berlinDatum();
  let gesendet = 0;
  for (const tage of ERINNERUNG_TAGE) {
    const ziel = plusTage(heute, tage);
    const { data: klausuren } = await supabase.from("klausuren").select("id, titel, child, start_date, note").eq("start_date", ziel);
    for (const k of klausuren || []) {
      const fach = String(k.titel || "").split("\n").pop() || "Klausur";
      const wann = tage === 1 ? "morgen" : `in ${tage} Tagen`;
      const empfaenger = [...(KINDER.includes(k.child) ? [k.child] : []), ...ELTERN];
      for (const name of empfaenger) {
        // Nur einmal pro Klausur, Person und Vorlauf
        const { error } = await supabase.from("push_log").insert({ klausur_id: k.id, name, tage });
        if (error) continue;
        const istKind = name === k.child;
        gesendet += await sendeAn(supabase, [name], {
          title: `📅 ${fach} ${wann}`,
          body: istKind
            ? `${datumText(ziel)}${k.note ? ` · ${k.note}` : ""} – ${tage === 1 ? "Letzter Check: Hast du alles wiederholt? Viel Erfolg! 🍀" : "Jetzt ist ein guter Moment, mit dem Lernen zu starten. 💪"}`
            : `${k.child}: ${fach} am ${datumText(ziel)}${k.note ? ` · ${k.note}` : ""}`,
          url: "./#klausuren",
          tag: `klausur-${k.id}-${tage}`,
        });
      }
    }
  }
  return json({ ok: true, gesendet });
}

// Aktionen mit Login
export async function handlePush(
  action: string, body: Record<string, any>, user: string, supabase: any, json: (b: unknown, s?: number) => Response,
): Promise<Response | null> {
  if (!action.startsWith("push_")) return null;

  if (action === "push_key") return json({ key: await vapid(supabase) });

  if (action === "push_abo") {
    const abo = body.abo || {};
    const endpoint = String(abo.endpoint || "");
    const p256dh = String(abo.keys?.p256dh || "");
    const auth = String(abo.keys?.auth || "");
    if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) return json({ error: "abo_ungueltig" }, 400);
    const { error } = await supabase.from("push_abos").upsert(
      { name: user, endpoint, p256dh, auth, geraet: String(body.geraet || "").slice(0, 120) },
      { onConflict: "endpoint" },
    );
    if (error) return json({ error: "db_error", detail: error.message }, 500);
    return json({ ok: true });
  }

  if (action === "push_abo_loeschen") {
    await supabase.from("push_abos").delete().eq("endpoint", String(body.endpoint || "")).eq("name", user);
    return json({ ok: true });
  }

  if (action === "push_test") {
    const n = await sendeAn(supabase, [user], {
      title: "🔔 SchulBuddy-Erinnerungen sind aktiv",
      body: "So sieht es aus, wenn eine Klausur ansteht – 3 Tage und 1 Tag vorher.",
      url: "./#klausuren", tag: "test",
    });
    return json({ ok: n > 0, gesendet: n });
  }

  return json({ error: "unknown_action" }, 400);
}
