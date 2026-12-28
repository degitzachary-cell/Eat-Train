// TrueCount's reminders. Separate from the other app's push-send: its own
// table, its own keys.
//
//   GET                         the public signing key a phone subscribes with
//   POST with x-cron-secret     send whatever is due (the schedule, every 5 min)
//   POST {joined} with the same  tell a coach that somebody is asking for them
//   POST {endpoint} signed in   send a test to one of the caller's own devices
//
// JWT verification must be OFF: the schedule has no user, and the test route
// checks the caller itself. The schema is tools/sql/et_push.sql.

import webpush from "npm:web-push@3.6.7";

const BASE = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUBJECT = "https://degitzachary-cell.github.io/Eat-Train/";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function db(path: string, method = "GET", body?: unknown) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE, Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json", Prefer: "return=representation",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`database ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

type Config = { public_key: string; private_key: string; cron_secret: string };
async function config(): Promise<Config> {
  const read = async () => (await db("et_push_config?select=*"))[0];
  const held = await read();
  if (held.public_key) return held;
  // First run. Only fills an empty row, so if two calls race the loser reads
  // back the winner's keys.
  const k = webpush.generateVAPIDKeys();
  await db("et_push_config?public_key=is.null", "PATCH", { public_key: k.publicKey, private_key: k.privateKey });
  return await read();
}

// These sit on a lock screen, so no weights and no numbers.
const WORDS: Record<string, { title: string; body: string }> = {
  breakfast: { title: "Breakfast", body: "Not logged yet. Tap to add it." },
  lunch: { title: "Lunch", body: "Not logged yet. Tap to add it." },
  dinner: { title: "Dinner", body: "Not logged yet. Tap to add it." },
  weigh: { title: "Weigh in", body: "Tap to enter today's weight." },
  joined: { title: "Coach request", body: "Someone wants you as their coach. Tap to answer." },
  test: { title: "Reminders are on", body: "They'll look like this." },
};

type Target = { endpoint: string; p256dh: string; auth: string; kind: string; body?: string };
async function send(t: Target, c: Config): Promise<boolean> {
  const req = webpush.generateRequestDetails(
    { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
    JSON.stringify({ kind: t.kind, ...WORDS[t.kind], ...(t.body ? { body: t.body } : {}) }),
    { vapidDetails: { subject: SUBJECT, publicKey: c.public_key, privateKey: c.private_key },
      // A meal reminder is no use hours late; news of a person is. A topic makes
      // a newer reminder replace one still waiting, which news must not do.
      ...(t.kind === "joined" ? { TTL: 86400 } : { TTL: 3600, topic: t.kind }) },
  );
  const res = await fetch(req.endpoint, {
    method: "POST", headers: req.headers as HeadersInit, body: req.body, redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const why = await res.text();
  if (res.ok) return true;
  // The phone has gone: app removed, or permission taken back.
  if (res.status === 404 || res.status === 410) {
    await db(`et_push?endpoint=eq.${encodeURIComponent(t.endpoint)}`, "DELETE");
  } else {
    console.error("push refused", new URL(t.endpoint).host, res.status, why);
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method === "GET") return reply({ key: (await config()).public_key });
    if (req.method !== "POST") return reply({ error: "method" }, 405);

    const secret = req.headers.get("x-cron-secret");
    if (secret !== null) {
      const c = await config();
      if (secret !== c.cron_secret) return reply({ error: "not allowed" }, 401);
      const { joined } = await req.json().catch(() => ({}));
      const due: Target[] = joined
        ? (await db(`et_push?select=endpoint,p256dh,auth&user_id=eq.${encodeURIComponent(joined.coach)}`))
          .map((r: Target) => ({ ...r, kind: "joined",
            body: joined.name ? `${joined.name} wants you as their coach. Tap to answer.` : undefined }))
        : await db("rpc/et_push_due", "POST", {});
      // One bad address must not cost everyone after it their reminder.
      const done = await Promise.allSettled(due.map((t) => send(t, c)));
      for (const d of done) if (d.status === "rejected") console.error("push failed", String(d.reason));
      return reply({ due: due.length, sent: done.filter((d) => d.status === "fulfilled" && d.value).length });
    }

    const who = await fetch(`${BASE}/auth/v1/user`, {
      headers: { apikey: SERVICE, Authorization: req.headers.get("Authorization") ?? "" },
    });
    const user = who.ok ? await who.json() : (await who.body?.cancel(), null);
    if (!user?.id) return reply({ error: "not signed in" }, 401);
    const { endpoint } = await req.json();
    const rows = await db(`et_push?select=endpoint,p256dh,auth&user_id=eq.${user.id}` +
      `&endpoint=eq.${encodeURIComponent(String(endpoint))}`);
    if (!rows.length) return reply({ error: "this device has no reminders" }, 404);
    const sent = await send({ ...rows[0], kind: "test" }, await config());
    return reply({ sent }, sent ? 200 : 502);
  } catch (e) {
    console.error(e);
    return reply({ error: "something went wrong" }, 500);
  }
});
