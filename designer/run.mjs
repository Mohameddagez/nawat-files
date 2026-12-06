// مصمم «نواة الطب»: يخدم كل ساعة على GitHub Actions، ويقرر وحده شن يصمم وينزّل:
//  • بطاقة معلومة/نصيحة/احفظها: يوم إيه ويوم لا من الساعة 4 العشية (ليبيا)، مش الجمعة
//  • «أسبوعك» السبت من الساعة 9 الصبح: امتحانات ومواعيد الأيام السبعة الجاية (لو فيه)
//  • «تحدي الأسبوع» الأربعاء من الساعة 6 العشية: بطاقة + استطلاع مشاركة
//  • «حالة الأسبوع» الأحد من الساعة 6 العشية: حالة + استطلاع Quiz، والحل الاثنين 6 العشية؛ وتتمسح بعد يومين
// node designer/run.mjs [--dry] [--force fact|week|challenge] [--out dir]
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import puppeteer from "puppeteer-core";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const STATE = path.join(DIR, "..", "design-state.json");
const TARGET = "@nawat_altib";
const SITE = "https://nawat-altib.pages.dev";
const RELAY = "https://nawat-relay.dagez2006.workers.dev";
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const DRY = process.argv.includes("--dry"), FORCE = arg("--force"), OUT = arg("--out");

// نفس تذييل الناقل: خط بالنواة فوق وشريط غليظ تحت يقفل المنشور (آخر رسالة في كل منشور)
const footer = (tags) => `━━━━━━ 🧬 ━━━━━━\n${tags.map((t) => "#" + t).join(" ")}\n📲 تابعنا: @nawat_altib\n🌐 الموقع: <a href="${SITE}">nawat-altib.pages.dev</a>\n▰▰▰▰▰▰▰▰▰▰▰▰▰▰\n⠀`;
const strip = (h) => h.replace(/<[^>]+>/g, "");

// وقت ليبيا (UTC+2)
const now = new Date(Date.now() + 2 * 3600000);
const ymd = now.toISOString().slice(0, 10), hour = now.getUTCHours(), wday = now.getUTCDay(); // 0 = الأحد
const dayN = Math.floor(now.getTime() / 86400000);

const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { done: {}, factN: 0, chalN: 0 };
const { OWN, SUBJECTS } = JSON.parse(fs.readFileSync(path.join(DIR, "posts.json"), "utf8"));

const THEME = { anatomy: "gold", embryo: "plum", bio: "teal", physio: "blue", histo: "plum" };
const KIND = { tip: "📌 نصيحة مذاكرة", fact: "💡 معلومة", mn: "🧠 احفظها" };
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const WD = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

const CHALLENGES = [
  { title: "تحدي 7 أيام Active recall", body: "كل يوم اختار موضوع واحد، سكّر الشيت، واكتب كل اللي تتذكره.\nبعدها قارن وصلّح بالأحمر.", steps: ["موضوع واحد في اليوم", "ورقة فاضية بلا شيت", "صلّح وراجع الأحمر بكرة"] },
  { title: "تحدي «ارسمها» ✍️", body: "الأناتومي يتحفظ بالرسم.\nهالأسبوع ارسم بيدك 3 رسومات من المنهج بلا ما تنقل.", steps: ["الضفيرة العضدية Brachial plexus", "عضلات Rotator cuff", "عظام الرسغ Carpal bones"] },
  { title: "تحدي ساعتين بلا تليفون 📵", body: "كل يوم ساعتين مذاكرة والتليفون في حجرة ثانية.\nالتركيز العميق يختصر عليك نص الوقت.", steps: ["حدد الساعتين من الصبح", "التليفون بعيد وصامت", "راحة 10 د بين الساعتين"] },
  { title: "تحدي سؤال اليوم 🧠", body: "جاوب على «سؤال اليوم» كل ليلة الساعة 9 لمدة أسبوع كامل.\nوشوف الشرح حتى لو جاوبت صح.", steps: ["فعّل الإشعارات", "جاوب قبل ما تشوف الإجابة", "اكتب الغلطات في ورقة"] },
  { title: "تحدي «لخّصها في صفحة» 📄", body: "اختار محاضرة وحدة ولخّصها في صفحة وحدة بس.\nاللي ما يدخلش في الصفحة، مش هو الأساس.", steps: ["محاضرة وحدة", "صفحة وحدة بخط إيدك", "راجع منها ليلة الامتحان"] },
  { title: "تحدي «اشرحها لزميلك» 🗣", body: "اشرح موضوع لزميلك في 5 دقايق بكلام بسيط.\nلو تلخبطت، عرفت وين لازم تراجع.", steps: ["اختار موضوع صعب", "اشرحه في 5 دقايق", "خلّيه يسألك سؤالين"] },
  { title: "تحدي النوم بدري 🌙", body: "أسبوع كامل تنام قبل الساعة 12.\nالنوم هو اللي يثبّت اللي ذاكرته في النهار.", steps: ["التليفون بعيد 11:30", "نفس وقت الصحيان", "لاحظ الفرق في التركيز"] },
  { title: "تحدي مراجعة الأسبوع 🔁", body: "آخر الأسبوع خصّص ساعة تراجع فيها كل اللي خديته.\nمراجعة صغيرة كل أسبوع أحسن من مراجعة كبيرة قبل الامتحان.", steps: ["ساعة وحدة بس", "عناوين وملاحظات سريعة", "علّم اللي محتاج تعاوده"] },
];

async function bot(method, fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, typeof v === "string" ? v : JSON.stringify(v));
  if (file) fd.append(file.field, new Blob([file.data], { type: "image/png" }), file.name);
  const r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`, { method: "POST", body: fd });
  const j = await r.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
}

// ستيكر القناة بعد كل منشور (يتسجّل في الناقل /sticker)؛ لو مش مسجّل ما يصير شي
let STICKER, lastSticker, postedNow = false;
async function stick() {
  if (DRY) return;
  if (STICKER === undefined) STICKER = await fetch("https://nawat-relay.dagez2006.workers.dev/sticker?get=1").then((r) => r.json()).then((j) => j.id || "").catch(() => "");
  if (STICKER) try { lastSticker = (await bot("sendSticker", { chat_id: TARGET, sticker: STICKER, disable_notification: "true" })).message_id; } catch (e) { console.log("sticker:", e.message); }
}

let browser;
async function render(data) {
  browser = browser || await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--hide-scrollbars", "--force-color-profile=srgb"] });
  const p = await browser.newPage();
  await p.setViewport({ width: 540, height: 675, deviceScaleFactor: 2 });
  await p.goto(pathToFileURL(path.join(DIR, "design.html")).href, { waitUntil: "networkidle0" });
  await p.evaluate((d) => window.render(d), data);
  const png = await p.screenshot({ type: "png" });
  await p.close();
  return png;
}

async function publish(key, data, caption, after) {
  const png = await render(data);
  if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, key.split(":")[0] + ".png"), png); }
  console.log("→", key, data.title);
  if (DRY) return;
  const m = await bot("sendPhoto", { chat_id: TARGET, caption, parse_mode: "HTML", disable_notification: "true" }, { field: "photo", data: png, name: "nawat.png" });
  try { await bot("setMessageReaction", { chat_id: TARGET, message_id: String(m.message_id), reaction: [{ type: "emoji", emoji: "❤" }] }); } catch {}
  if (after) await after(m);
  postedNow = true;
  await stick();
  state.done[key] = m.message_id;
}

// ── بطاقة معلومة/نصيحة ─────────────────────────────
async function fact(key = "fact:" + ymd) {
  const x = OWN[state.factN % OWN.length];
  const lines = x.t.split("\n");
  const first = strip(lines[0]).trim();
  const titled = first.length <= 34 && lines.length > 1;
  const s = x.s && SUBJECTS[x.s];
  const data = { mode: "fact", theme: x.s ? THEME[x.s] : "teal", chip: KIND[x.k], sub: s ? `${s.emoji} ${s.name}` : "",
    title: titled ? first : KIND[x.k].slice(2).trim(), subtitle: titled ? "" : "من نواة الطب 🧬", body: (titled ? lines.slice(1) : lines).join("\n") };
  const caption = `${KIND[x.k].slice(0, 2)} <b>${KIND[x.k].slice(2).trim()}</b>${s ? ` · ${s.name} ${s.emoji}` : ""}\n\n${x.t}\n\n${footer(["نواة_الطب", x.k === "tip" ? "نصيحة" : "معلومة"])}`;
  await publish(key, data, caption.slice(0, 1024));
  if (!DRY) state.factN++;
}

// ── أسبوعك ─────────────────────────────────────────
async function week() {
  const r = await fetch(RELAY + "/events");
  const { events = [] } = await r.json();
  const toMs = (d) => Date.parse(d + "T00:00:00Z");
  const t0 = toMs(ymd);
  const list = events.filter((e) => toMs(e.d) >= t0 && toMs(e.d) - t0 <= 6 * 86400000).slice(0, 6);
  if (!list.length) { console.log("week: ما فيش مواعيد"); state.done["week:" + ymd] = "empty"; return; }
  const cd = (n) => (n === 0 ? "اليوم ⏰" : n === 1 ? "بكرة" : n === 2 ? "بعد بكرة" : `باقي ${n} أيام`);
  const evs = list.map((e) => {
    const d = new Date(toMs(e.d)), n = Math.round((toMs(e.d) - t0) / 86400000);
    return { day: String(d.getUTCDate()), mon: MONTHS[d.getUTCMonth()], title: (e.title || "").slice(0, 70), note: `${WD[d.getUTCDay()]}${e.t ? " · " + e.t : ""} · ${cd(n)}` };
  });
  const data = { mode: "week", theme: "blue", chip: "🗓 أسبوعك", sub: `${evs.length} ${evs.length > 2 ? "مواعيد" : "موعد"}`, title: "الأسبوع هذا", subtitle: "امتحاناتك ومواعيدك في نظرة وحدة 👀", events: evs };
  const caption = `🗓 <b>أسبوعك في نواة الطب</b>\n\n${evs.map((e) => `▫️ ${e.title.replace(/</g, "&lt;")} · <i>${e.note}</i>`).join("\n")}\n\n⏳ العد التنازلي كامل على <a href="${SITE}/#soon">الموقع</a>\n\n${footer(["نواة_الطب", "مواعيد"])}`;
  await publish("week:" + ymd, data, caption.slice(0, 1024));
}

// ── تحدي الأسبوع ────────────────────────────────────
async function challenge() {
  const c = CHALLENGES[state.chalN % CHALLENGES.length];
  const data = { mode: "challenge", theme: "gold", chip: "🎯 تحدي الأسبوع", sub: "فعالية", title: c.title, subtitle: "", body: c.body, steps: c.steps };
  const caption = `🎯 <b>تحدي الأسبوع: ${c.title}</b>\n\n${c.body}\n\n${c.steps.map((s, i) => `${i + 1}️⃣ ${s}`).join("\n")}\n\nمعانا؟ صوّت تحت 👇`;
  await publish("challenge:" + ymd, data, caption.slice(0, 1024), async () => {
    await bot("sendPoll", { chat_id: TARGET, question: "داخل معانا في التحدي؟ 💪", options: [{ text: "إيه، داخل 🔥" }, { text: "نجرّب 👀" }, { text: "مش هالمرة" }], is_anonymous: "true", disable_notification: "true" });
    await bot("sendMessage", { chat_id: TARGET, text: `☝️ <i>صوّت فوق، ونهاية الأسبوع نشوفوا كم واحد كمّل 💪</i>\n\n${footer(["نواة_الطب", "تحدي_الأسبوع"])}`, parse_mode: "HTML", disable_notification: "true", link_preview_options: { is_disabled: true } });
  });
  if (!DRY) state.chalN++;
}

// ── حالة الأسبوع (designer/cases.json): حالة قصيرة + Quiz، والحل تاني يوم ──
// الكوزات متاعنا تتمسح بعد يومين (قرار المستخدم 2026-12-07): نسجّلوا أرقامها في state.del
const DEL_AFTER = 46 * 3600e3, TG_LIMIT = 48 * 3600e3;
async function caseWeek() {
  const C = JSON.parse(fs.readFileSync(path.join(DIR, "cases.json"), "utf8"));
  const n = state.caseN || 0, c = C[n % C.length];
  const data = { mode: "fact", theme: "blue", chip: "🩺 حالة الأسبوع", sub: "فعالية · شخّصها", title: c.title, subtitle: "", body: c.body };
  const caption = `🩺 <b>حالة الأسبوع</b>\n\n<b>${c.title}</b>\n${c.body}\n\n❓ <b>${c.q}</b>\nجاوب في الاستطلاع تحت 👇\n<i>الحل والشرح بكرة الساعة 6 العشية</i>`;
  const ids = [];
  await publish("case:" + ymd, data, caption.slice(0, 1024), async (m) => {
    ids.push(m.message_id);
    const order = c.o.map((_, i) => i).sort(() => Math.random() - 0.5);
    const p = await bot("sendPoll", { chat_id: TARGET, type: "quiz", question: c.q, options: order.map((i) => ({ text: c.o[i] })), correct_option_id: String(order.indexOf(c.a)), explanation: c.e.slice(0, 200), is_anonymous: "true", disable_notification: "true" });
    const e = await bot("sendMessage", { chat_id: TARGET, text: `☝️ <i>جاوب قبل ما تشوف الحل، وبكرة نشرحوها</i>\n\n${footer(["نواة_الطب", "حالة_الأسبوع"])}`, parse_mode: "HTML", disable_notification: "true", link_preview_options: { is_disabled: true } });
    ids.push(p.message_id, e.message_id);
  });
  if (DRY) return;
  ids.push(lastSticker);
  state.caseLast = { n, mid: ids[0], at: Date.now() };
  (state.del = state.del || []).push({ ids: ids.filter(Number.isInteger), at: Date.now() });
  state.caseN = n + 1;
}
async function caseAnswer() {
  const C = JSON.parse(fs.readFileSync(path.join(DIR, "cases.json"), "utf8"));
  const L = state.caseLast; if (!L) return console.log("caseans: ما فيش حالة");
  const c = C[L.n % C.length];
  const text = `✅ <b>حل حالة الأسبوع: ${c.title}</b>\n\nالإجابة: <b>${c.o[c.a]}</b>\n\n${c.ans}\n\n<i>🩺 حالة جديدة الأحد الجاي</i>\n\n${footer(["نواة_الطب", "حالة_الأسبوع"])}`;
  console.log("→ caseans", c.title);
  if (DRY) return;
  const m = await bot("sendMessage", { chat_id: TARGET, text, parse_mode: "HTML", disable_notification: "true", link_preview_options: { is_disabled: true }, reply_parameters: { message_id: L.mid, allow_sending_without_reply: true } });
  lastSticker = undefined; await stick();
  // الحل يتمسح مع الحالة (في نفس الوقت)
  (state.del = state.del || []).push({ ids: [m.message_id, lastSticker].filter(Number.isInteger), at: L.at });
  state.done["caseans:" + ymd] = m.message_id;
  L.answered = true;
}
// القناة ما ترقدش (قرار المستخدم 2026-12-07): لو ما نزل شي 3 ساعات بين 10 الصبح و10 بالليل، ننزّلوا حاجة من عندنا
// (حلقة من السلاسل، ولا بطاقة معلومة بالدور). آخر منشور نقروه من صفحة القناة العامة
const QUIET_H = 3;
async function lastPostAge() {
  try {
    const h = await fetch("https://t.me/s/nawat_altib").then((r) => r.text());
    const times = [...h.matchAll(/datetime="([^"]+)"/g)].map((m) => Date.parse(m[1])).filter(Boolean);
    return times.length ? (Date.now() - Math.max(...times)) / 3600e3 : 0;
  } catch { return 0; }
}
async function filler() {
  const age = await lastPostAge();
  console.log("filler: آخر منشور من", age.toFixed(1), "ساعة");
  if (age < QUIET_H && FORCE !== "filler") return;
  const k = "fill:" + ymd + ":" + hour;
  state.fillN = (state.fillN || 0) + (DRY ? 0 : 1);
  // بالدور: حلقتين سلاسل وبعدين بطاقة معلومة
  if (state.fillN % 3 === 2) await fact(k);
  else { await series(":f" + hour); if (!postedNow && !DRY) await fact(k); }  // السلاسل كملت: بطاقة
  if (!DRY) state.done[k] = 1;
}
async function sweep() {
  if (DRY || !(state.del || []).length) return;
  const keep = [];
  for (const x of state.del) {
    const age = Date.now() - x.at;
    if (age >= TG_LIMIT) { console.log("del: فات الوقت", x.ids); continue; }
    if (age < DEL_AFTER) { keep.push(x); continue; }
    try { await bot("deleteMessages", { chat_id: TARGET, message_ids: x.ids }); console.log("del:", x.ids); }
    catch (e) { console.log("del err:", e.message); keep.push(x); }
  }
  state.del = keep;
}

// ── السلاسل (designer/series.json): USMLE · PLAB · البحث العلمي بالدور، حلقتين في اليوم (11 الصبح و5 العشية) ──
async function series(slot = "") {
  const S = JSON.parse(fs.readFileSync(path.join(DIR, "series.json"), "utf8"));
  const keys = Object.keys(S.meta);
  state.ser = state.ser || {};
  // نختاروا السلسلة اللي دورها، ونتخطّوا اللي كملت
  let key = null;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[((state.serN || 0) + i) % keys.length];
    if ((state.ser[k] || 0) < S[k].length) { key = k; break; }
  }
  if (!key) { console.log("series: كملوا الكل"); state.done["series:" + ymd + slot] = "end"; return; }
  const m = S.meta[key], n = state.ser[key] || 0, x = S[key][n], total = S[key].length;
  const data = { mode: "fact", theme: m.theme, chip: `${m.emoji} سلسلة ${m.name}`, sub: `الحلقة ${n + 1} من ${total}`, title: x.title, subtitle: "", body: x.body };
  const next = n + 1 < total ? "\n\n<i>📌 تابع السلسلة، الحلقة الجاية قريب</i>" : "\n\n<i>✅ آخر حلقة في السلسلة</i>";
  const caption = `${m.emoji} <b>سلسلة ${m.name}</b> · ${n + 1}/${total}\n\n<b>${x.title}</b>\n\n${x.body}${next}\n\n${footer(["نواة_الطب", m.tag])}`;
  await publish("series:" + ymd + slot, data, caption.slice(0, 1024));
  if (!DRY) { state.ser[key] = n + 1; state.serN = (keys.indexOf(key) + 1) % keys.length; }
}

// ── منشورات من عندنا (designer/queue/*.json) ────────
// { "id": "...", "at": "2026-12-04T18:00" (وقت ليبيا، اختياري), "text": "HTML", "tags": ["..."],
//   "card": { "theme", "chip", "sub", "title", "subtitle", "body" } (اختياري: تنزل صورة مصممة), "silent": true }
// كل واحد ينزل مرة وحدة، واحد في كل دورة، وبرّا ساعات الهدوء (11 بالليل – 7 الصبح)
async function queue() {
  const dir = path.join(DIR, "queue");
  if (!fs.existsSync(dir)) return;
  const nowL = now.toISOString().slice(0, 16);
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const q = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const key = "q:" + (q.id || f);
    if ((state.done[key] || (state.queue || {})[key]) && FORCE !== "queue") continue;
    if (q.at && q.at > nowL && FORCE !== "queue") continue;
    if ((hour >= 23 || hour < 7) && FORCE !== "queue") return;
    const foot = footer(["نواة_الطب", ...(q.tags || [])]);
    const caption = `${q.text}\n\n${foot}`;
    const silent = q.silent === false ? "false" : "true";
    console.log("→", key);
    if (q.card) {
      await publish(key, { mode: "fact", theme: "teal", ...q.card }, caption.slice(0, 1024));
    } else if (!DRY) {
      const m = await bot("sendMessage", { chat_id: TARGET, text: caption, parse_mode: "HTML", disable_notification: silent, link_preview_options: { is_disabled: true } });
      try { await bot("setMessageReaction", { chat_id: TARGET, message_id: String(m.message_id), reaction: [{ type: "emoji", emoji: "❤" }] }); } catch {}
      await stick();
      state.done[key] = m.message_id;
    }
    // سجل دايم للطابور (done يتقص لآخر 60)
    if (!DRY) (state.queue = state.queue || {})[key] = state.done[key] || 1;
    return;
  }
}

const due = (key, ok) => FORCE === key.split(":")[0] || (!FORCE && ok && !state.done[key] && hour < 23);
try {
  if (due("week:" + ymd, wday === 6 && hour >= 9)) await week();
  if (due("challenge:" + ymd, wday === 3 && hour >= 18)) await challenge();
  if (due("case:" + ymd, wday === 0 && hour >= 18)) await caseWeek();
  else if (FORCE === "caseans" || (!FORCE && state.caseLast && !state.caseLast.answered && Date.now() - state.caseLast.at > 20 * 3600e3 && hour >= 18 && hour < 23)) await caseAnswer();
  await sweep();
  if (due("fact:" + ymd, wday !== 5 && dayN % 2 === 0 && hour >= 16)) await fact();
  // حلقتين في اليوم: 11 الصبح و5 العشية (وحدة بس في كل دورة، باش ما ينزلوش ورا بعض)
  if (due("series:" + ymd, hour >= 11)) await series();
  else if (due("series:" + ymd + "b", hour >= 17)) await series("b");
  if (!FORCE || FORCE === "queue") await queue();
  if (FORCE === "filler" || (!FORCE && !postedNow && hour >= 10 && hour < 22)) await filler();
} finally {
  if (browser) await browser.close();
  // نخلّوا آخر 60 مفتاح بس
  state.done = Object.fromEntries(Object.entries(state.done).slice(-60));
  if (!DRY) fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
}
