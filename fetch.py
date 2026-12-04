# جالب الملفات: حساب تيليجرام يقرا القنوات، ولما ينزل ملف (PDF/PowerPoint/Word)
# يحمّله، والبوت @med2006bot ينشره في @nawat_altib بنفس شكل الناقل.
# يخدم على GitHub Actions كل 10 دقايق. الحالة (آخر رسالة شفناها + الملفات اللي نزلت) في state.json
import asyncio, html, json, os, re, sys, time
import requests
from telethon import TelegramClient
from telethon.sessions import StringSession

TARGET = "@nawat_altib"
SITE = "https://nawat-altib.pages.dev"
EXTS = {".pdf", ".ppt", ".pptx", ".doc", ".docx"}
MAX_BYTES = 45 * 1024 * 1024      # حد البوت 50MB
PER_RUN = 6                       # ملفات في كل دورة (باش ما نزحموش القناة مرة وحدة)
SEEN_MAX = 400
STATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "state.json")
DRY = "--dry" in sys.argv         # يطبع شن كان بينزل بدون نشر

FOOTER = ("━━━━━━━━━━━━━━\n#نواة_الطب #مصادر\n📲 تابعنا: @nawat_altib\n"
          f'🌐 الموقع: <a href="{SITE}">nawat-altib.pages.dev</a>\n⠀')
EMOJI_START = re.compile(r"^[\U0001F300-\U0001FAFF☀-➿]")


def sources():
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sources.txt")
    with open(p, encoding="utf-8") as f:
        return [l.strip() for l in f if l.strip() and not l.startswith("#")]


def load():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"last": {}, "seen": []}


def save(st):
    st["seen"] = st["seen"][-SEEN_MAX:]
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=1)


def file_info(m):
    d = m.document
    if not d:
        return None
    name = getattr(m.file, "name", None) or ""
    ext = (os.path.splitext(name)[1] or m.file.ext or "").lower()
    if ext not in EXTS or not d.size or d.size > MAX_BYTES:
        return None
    return {"name": name or f"file{ext}", "size": d.size, "ext": ext}


def clean_caption(text, src):
    """نشيلوا روابط القناة المصدر ومعرّفها وتوقيعها، ونخلّوا باقي الكلام."""
    if not text:
        return ""
    out = []
    for line in text.splitlines():
        l = re.sub(rf"(https?://)?(t\.me|telegram\.me)/(s/)?{re.escape(src)}\S*", "", line, flags=re.I)
        l = re.sub(rf"@{re.escape(src)}\b", "", l, flags=re.I)
        if re.fullmatch(r"\s*(#\S+\s*)+", l):  # سطر هاشتاقات بس (توقيع القناة)
            continue
        out.append(l.rstrip())
    t = "\n".join(out).strip()
    return re.sub(r"\n{3,}", "\n\n", t)


def caption_for(text, src):
    body = html.escape(clean_caption(text, src))
    head = "" if body and EMOJI_START.match(body) else "📚 <b>مصادر</b>"
    room = 1024 - len(FOOTER) - len(head) - 8
    if len(body) > room:
        body = body[: room - 1].rstrip() + "…"
    return "\n\n".join(x for x in (head, body, FOOTER) if x)


def bot(method, data=None, files=None):
    r = requests.post(f"https://api.telegram.org/bot{os.environ['BOT_TOKEN']}/{method}", data=data, files=files, timeout=300)
    j = r.json()
    if not j.get("ok"):
        raise RuntimeError(f"{method}: {j.get('description')}")
    return j["result"]


async def main():
    st = load()
    client = TelegramClient(StringSession(os.environ["TG_SESSION"]), int(os.environ["TG_API_ID"]), os.environ["TG_API_HASH"])
    await client.connect()
    if not await client.is_user_authorized():
        sys.exit("الجلسة مش صالحة: عاود login.py وحدّث TG_SESSION")
    budget = PER_RUN
    for src in sources():
        if budget <= 0:
            break
        try:
            msgs = await client.get_messages(src, limit=30)
        except Exception as e:  # قناة اتمسحت ولا تبدّل اسمها
            print(src, "error:", e)
            continue
        if not msgs:
            continue
        last = st["last"].get(src)
        if last is None:  # أول مرة: نبدوا من توا، بدون القديم
            st["last"][src] = msgs[0].id
            print(src, "start at", msgs[0].id)
            continue
        new = sorted((m for m in msgs if m.id > last), key=lambda m: m.id)
        # كلام الألبوم (مجموعة ملفات) يكون على وحدة منهم بس
        group_text = {}
        for m in new:
            if m.grouped_id and m.message:
                group_text.setdefault(m.grouped_id, m.message)
        for m in new:
            info = file_info(m)
            if info:
                key = f"{info['name'].lower()}|{info['size']}"
                if key in st["seen"]:
                    print(src, m.id, "مكرر:", info["name"])
                else:
                    if budget <= 0:
                        break  # نكمّلوا من هني في الدورة الجاية
                    text = m.message or (group_text.get(m.grouped_id, "") if m.grouped_id else "")
                    cap = caption_for(text, src)
                    print(src, m.id, "→", info["name"], f"{info['size'] // 1024}KB")
                    if not DRY:
                        data = await client.download_media(m, file=bytes)
                        res = bot("sendDocument",
                                  {"chat_id": TARGET, "caption": cap, "parse_mode": "HTML", "disable_notification": "true"},
                                  {"document": (info["name"], data)})
                        try:
                            bot("setMessageReaction", {"chat_id": TARGET, "message_id": res["message_id"],
                                                       "reaction": json.dumps([{"type": "emoji", "emoji": "❤"}])})
                        except Exception:
                            pass
                        time.sleep(3)
                    st["seen"].append(key)
                    budget -= 1
            st["last"][src] = m.id
    await client.disconnect()
    if not DRY:
        save(st)


if __name__ == "__main__":
    asyncio.run(main())
