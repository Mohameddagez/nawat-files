# جالب الملفات: حساب تيليجرام يقرا القنوات، ولما ينزل ملف (PDF/PowerPoint/Word/ZIP/صور كملف/فويس/صوتيات دراسية)
# يحمّله، والبوت @med2006bot ينشره في @nawat_altib بنفس شكل الناقل.
# يخدم على GitHub Actions كل 10 دقايق. الحالة (آخر رسالة شفناها + الملفات اللي نزلت) في state.json
import asyncio, html, json, os, random, re, sys, time
import requests
from telethon import TelegramClient
from telethon.sessions import StringSession

TARGET = "@nawat_altib"
SITE = "https://nawat-altib.pages.dev"
DOC_EXTS = {".pdf", ".ppt", ".pptx", ".doc", ".docx", ".xls", ".xlsx", ".html", ".htm", ".txt"}
ZIP_EXTS = {".zip", ".rar", ".7z"}
IMG_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".heic"}   # صور مبعوثة كملف (الصور العادية ينقلها الناقل)
AUD_EXTS = {".mp3", ".m4a", ".ogg", ".oga", ".opus", ".wav", ".aac"}
# الملفات الصوتية (مش الفويس): بس لو اسمها ولا كلامها دراسي، باش ما يدخلش أناشيد بموسيقى ولا أغاني
STUDY = re.compile(r"محاضر|شرح|درس|مراجع|ملخص|سؤال|اسئل|أسئل|مادة|lec|lecture|chapter|ch\s?\d|anat|physio|histo|bio|embryo|chem|lab|عملي|نظري|امتحان|سكشن|section", re.I)
# ملفات مش طبية (سور/أذكار/أدعية…): ما ننقلوهاش، والكلام الديني/الدعاء ما نديروهش وصف لملف
NONMED = re.compile(r"سور[ةه]|أذكار|اذكار|ادعية|أدعية|دعاء|رقي[ةه]|قرآن|قران|مصحف|حصن المسلم|تلاوة|quran|surah|adhkar|azkar", re.I)
PIOUS = re.compile(r"﴿|قال تعالى|قال الله|صلى الله عليه|ﷺ|اللهم|ادعو|ادعيل|دعواتكم|سبحان|استغفر|لا إله إلا|الحمد لله رب")
GENERIC = re.compile(r"^(file|document|doc|voice|audio|img|image|photo|scan|new|untitled)[\s_\-\d]*$", re.I)
KINDS = {  # النوع: (العنوان، الهاشتاق)
    "doc": ("📚 <b>مصادر</b>", "مصادر"),
    "zip": ("🗂 <b>ملفات مضغوطة</b>", "مصادر"),
    "img": ("🖼 <b>صور</b>", "مصادر"),
    "voice": ("🎙 <b>شرح صوتي</b>", "صوتيات"),
    "audio": ("🎧 <b>صوتيات</b>", "صوتيات"),
}
MAX_BYTES = 45 * 1024 * 1024      # حد البوت 50MB
PER_RUN = 6                       # ملفات في كل دورة (باش ما نزحموش القناة مرة وحدة)
SEEN_MAX = 900
STATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "state.json")
DRY = "--dry" in sys.argv         # يطبع شن كان بينزل بدون نشر

def footer(tag):
    # نفس تذييل الناقل: خط بالنواة فوق وشريط غليظ تحت يقفل المنشور
    return (f"━━━━━━ 🧬 ━━━━━━\n#نواة_الطب #{tag}\n📲 تابعنا: @nawat_altib\n"
            f'🌐 الموقع: <a href="{SITE}">nawat-altib.pages.dev</a>\n▰▰▰▰▰▰▰▰▰▰▰▰▰▰\n⠀')
EMOJI_START = re.compile(r"^[\U0001F300-\U0001FAFF☀-➿]")


def sources():
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sources.txt")
    with open(p, encoding="utf-8") as f:
        return [l.strip() for l in f if l.strip() and not l.startswith("#")]


def load():
    try:
        with open(STATE, encoding="utf-8") as f:
            st = json.load(f)
        # مفاتيح الأسماء للملفات القديمة (قبل ما نزيدوها)
        for k in list(st["seen"]):
            if "|" in k and not k.startswith("n:"):
                nk = name_key(k.rsplit("|", 1)[0])
                if nk and nk not in st["seen"]:
                    st["seen"].append(nk)
        return st
    except FileNotFoundError:
        return {"last": {}, "seen": []}


def save(st):
    st["seen"] = st["seen"][-SEEN_MAX:]
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=1)


# شرح من قناة تانية (كتابة ولا صوت) ما ننزلوهش (قرار المستخدم 2026-12-06)؛ الشيتات والملخصات والسلايدات والأسئلة تقعد
EXPLAIN_NAME = re.compile(r"شرح|تفريغ|ريكورد|record|explain", re.I)
TRANSCRIPT = re.compile(r"تفريغ|ريكورد|record", re.I)  # تفريغ/تسجيل شرح: ما ينزلش حتى لو فيه «محاضرة»
SOURCE_NAME = re.compile(r"شيت|ملخص|سلايد|محاضر|lecture|slide|summary|sheet|note|اسئل|أسئل|بنك|امتحان|past|mcq|كتاب|book|مرجع|جدول|lab|عملي", re.I)
EXPLAIN_TEXT = re.compile(r"(^|\s)(شرح|نشرح|بشرح|يعني|بمعنى|المقصود|الفكرة|نلاحظ|خلينا|نفهم|ببساطة|مثلا|مثال|نستنتج|تعريف)(?=\s|$)")


def explains(text):
    t = text or ""
    return len(EXPLAIN_TEXT.findall(t)) >= 2 or len(re.findall(r"[A-Za-z]{4,}", t)) >= 8 and len(t) > 400 or len(t) > 1500


def file_info(m, text=""):
    d = m.document
    if not d or not d.size or d.size > MAX_BYTES:
        return None
    name = getattr(m.file, "name", None) or ""
    ext = (os.path.splitext(name)[1] or m.file.ext or "").lower()
    # قرار المستخدم (2026-12-06): لا فويسات ولا صوتيات من القنوات الثانية، القناة عندها هويتها
    if getattr(m, "voice", None) or getattr(m, "audio", None) or ext in AUD_EXTS:
        return None
    elif getattr(m, "video_note", None) or getattr(m, "gif", None) or getattr(m, "sticker", None):
        return None
    elif ext in DOC_EXTS:
        kind = "doc"
    elif ext in ZIP_EXTS:
        kind = "zip"
    elif ext in IMG_EXTS:
        kind = "img"
    else:
        return None
    # ملف شرح (اسمه ولا كلامه شرح) ومش شيت/ملخص/سلايدات: ما ينزلش
    if TRANSCRIPT.search(name) or EXPLAIN_NAME.search(name) and not SOURCE_NAME.search(name):
        return None
    return {"name": name or f"file{ext}", "size": d.size, "ext": ext, "kind": kind}


# لمسة منّا: تعليق قصير تحت بعض الملفات
TOUCHES = {
    "doc": ["📥 احفظه عندك قبل ما يضيع", "📖 مذاكرة موفقة", "🔖 فاد زميلك وبعتهوله"],
    "zip": ["📥 فكّه وشوف المحتوى", "🗂 احفظه عندك"],
    "img": ["🔍 كبّر الصورة تبان التفاصيل", "📥 احفظها عندك"],
    "voice": ["🎧 اسمعه وانت مروّح", "📝 دوّن الملاحظات المهمة"],
    "audio": ["🎧 اسمعه وانت مروّح", "📝 دوّن الملاحظات المهمة"],
}
SEND = {"voice": ("sendVoice", "voice"), "audio": ("sendAudio", "audio")}  # الباقي sendDocument


def name_key(name):
    """مفتاح الاسم بلا امتداد ولا رموز: «AN131 Practical V2.pdf» بحجم ثاني = نفس الملف. الأسماء العامة (file/voice…) ما تحسبش."""
    base = re.sub(r"[\s_\-\.\(\)\[\]]+", " ", os.path.splitext(name)[0]).strip().lower()
    if len(base) < 6 or GENERIC.match(base):
        return None
    return "n:" + base


def neighbor_text(m, msgs, used):
    """ملف بلا كلام: ناخذوا كلام الرسالة اللي قبله (ولا بعده) لو قريبة («هذا هو الشيت يلي نتكلم عليه»).
    كل رسالة تنستعمل وصف لملف واحد بس (used)، باش ما يتكررش نفس الكلام على 5 ملفات."""
    if not m.document:
        return ""
    near = [x for x in msgs if x.id != m.id and abs(x.id - m.id) <= 6 and x.message and not x.document
            and not getattr(x, "photo", None) and abs((x.date - m.date).total_seconds()) <= 600]
    before = sorted((x for x in near if x.id < m.id), key=lambda x: -x.id)
    after = sorted((x for x in near if x.id > m.id), key=lambda x: x.id)
    for x in before[:1] + after[:1]:
        if x.id in used:
            return ""
        if len(x.message) <= 600 and not PIOUS.search(x.message):
            used.add(x.id)
            return x.message
    return ""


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


def caption_for(text, src, kind="doc", name=""):
    title, tag = KINDS[kind]
    foot = footer(tag)
    body = html.escape(clean_caption(text, src))
    if not body and name and kind not in ("voice",):  # بلا كلام: اسم الملف هو الوصف
        body = f"<b>{html.escape(os.path.splitext(name)[0])}</b>"
    head = "" if body and EMOJI_START.match(body) else title
    touch = f"<i>{random.choice(TOUCHES[kind])}</i>" if random.random() < 0.4 else ""
    room = 1024 - len(foot) - len(head) - len(touch) - 10
    if len(body) > room:
        body = body[: room - 1].rstrip() + "…"
    return "\n\n".join(x for x in (head, body, touch, foot) if x)


def bot(method, data=None, files=None):
    r = requests.post(f"https://api.telegram.org/bot{os.environ['BOT_TOKEN']}/{method}", data=data, files=files, timeout=300)
    j = r.json()
    if not j.get("ok"):
        raise RuntimeError(f"{method}: {j.get('description')}")
    return j["result"]


def sticker_id():
    # ستيكر القناة (يتسجّل في الناقل /sticker)؛ لو مش مسجّل ما نبعتوش شي
    try:
        return requests.get("https://nawat-relay.dagez2006.workers.dev/sticker?get=1", timeout=20).json().get("id", "")
    except Exception:
        return ""


def stick(sid):
    if sid and not DRY:
        try:
            bot("sendSticker", {"chat_id": TARGET, "sticker": sid, "disable_notification": "true"})
        except Exception as e:
            print("sticker:", e)


async def main():
    st = load()
    sid = sticker_id()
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
        group_text, group_used, used = {}, set(), set()
        sent_here = 0  # ملفات نزلت من هالقناة في الدورة هذي: ستيكر واحد بعدهم
        for m in new:
            if m.grouped_id and m.message:
                group_text.setdefault(m.grouped_id, m.message)
        for m in new:
            if m.message:
                text = m.message
            elif m.grouped_id and m.grouped_id in group_text:
                # كلام الألبوم على أول ملف بس، والباقي ياخذوا اسمهم
                text = "" if m.grouped_id in group_used else group_text[m.grouped_id]
                group_used.add(m.grouped_id)
            else:
                text = neighbor_text(m, msgs, used)
            expl = bool(text) and explains(text)
            if text and (PIOUS.search(text) or expl):
                text = ""
            info = file_info(m, text)
            if info and info["kind"] == "img" and expl:  # صورة شرح
                info = None
            if info and NONMED.search(info["name"] + " " + (m.message or "")):
                print(src, m.id, "مش طبي:", info["name"])
                info = None
            if info:
                key = f"{info['name'].lower()}|{info['size']}"
                nk = name_key(info["name"])
                if key in st["seen"] or (nk and nk in st["seen"]):
                    print(src, m.id, "مكرر:", info["name"])
                else:
                    if budget <= 0:
                        break  # نكمّلوا من هني في الدورة الجاية
                    cap = caption_for(text, src, info["kind"], info["name"])
                    print(src, m.id, "→", info["kind"], info["name"], f"{info['size'] // 1024}KB")
                    if not DRY:
                        data = await client.download_media(m, file=bytes)
                        method, field = SEND.get(info["kind"], ("sendDocument", "document"))
                        res = bot(method,
                                  {"chat_id": TARGET, "caption": cap, "parse_mode": "HTML", "disable_notification": "true"},
                                  {field: (info["name"], data)})
                        try:
                            bot("setMessageReaction", {"chat_id": TARGET, "message_id": res["message_id"],
                                                       "reaction": json.dumps([{"type": "emoji", "emoji": "❤"}])})
                        except Exception:
                            pass
                        time.sleep(3)
                    st["seen"].append(key)
                    if nk:
                        st["seen"].append(nk)
                    budget -= 1
                    sent_here += 1
            st["last"][src] = m.id
        if sent_here:
            stick(sid)
    await client.disconnect()
    if not DRY:
        save(st)


if __name__ == "__main__":
    asyncio.run(main())
