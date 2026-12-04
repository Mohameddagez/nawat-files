# تسجيل الدخول مرة وحدة: يطلب منك API ID و API HASH والرقم والكود، ويطلّع «مفتاح الجلسة»
# اللي تحطه في GitHub (سر TG_SESSION). المفتاح هذا = حسابك: ما تبعتهولي ولا لحد.
from telethon.sync import TelegramClient
from telethon.sessions import StringSession

api_id = int(input("API ID: ").strip())
api_hash = input("API HASH: ").strip()
with TelegramClient(StringSession(), api_id, api_hash) as client:
    me = client.get_me()
    print("\nتمام، دخلت باسم:", me.first_name)
    print("\nانسخ السطر اللي تحت كامل وحطه في GitHub باسم TG_SESSION (ولا تبعته لحد):\n")
    print(client.session.save())
