"""Texts and deterministic message classification (English and Arabic)."""

import re
import unicodedata

FOOTER = {
    "en": "— Claude, Jassem's AI assistant. Reply 'AI stop' to pause or 'AI never' to turn off.",
    "ar": "— كلود، المساعد الذكي لجاسم. أرسل 'توقف' للإيقاف المؤقت أو 'لا ترد أبداً' للإيقاف الدائم.",
}
GREETING = {
    "en": "Hi{name}! This is Claude Duet AI, Jassem's assistant. I can pass a message on to him, "
          "just write it here.\nللعربية أرسل: عربي",
    "ar": "مرحباً{name}! أنا Claude Duet AI، مساعد جاسم. يمكنني إيصال رسالتك إليه، "
          "فقط اكتبها هنا.\nFor English, reply: English",
}
ACK = {
    ("meet", "en"): "Jassem says yes. He will arrange the time and place with you himself.",
    ("meet", "ar"): "جاسم موافق. سيرتب معك الوقت والمكان بنفسه.",
    ("relay", "en"): "Jassem got your message and will get back to you.",
    ("relay", "ar"): "وصلت رسالتك إلى جاسم وسيرد عليك.",
}


def with_footer(text, lang):
    return f"{text}\n\n{FOOTER[lang]}"


def language(text):
    return "ar" if re.search(r"[\u0621-\u064a\u0671-\u06d3]", text) else "en"


def normalize(text):
    """Lower case, no Arabic diacritics or kashida, one spelling for hamza forms."""
    text = unicodedata.normalize("NFKD", text).lower().replace("’", "'").replace("\u0640", "")
    # NFKD splits hamza carriers into letter + combining mark, which is dropped here.
    text = "".join(c for c in text if unicodedata.category(c) not in ("Mn", "Cf"))
    text = text.translate(str.maketrans({"ٱ": "ا", "ى": "ي", "ة": "ه"}))
    return " ".join(text.split())


def _whole(text):
    """The message without surrounding punctuation, quotes or emoji."""
    return re.sub(r"^[\W_]+|[\W_]+$", "", normalize(text))


_MUTE = {normalize(word): action for word, action in (
    ("AI stop", "stop"), ("توقف", "stop"),
    ("AI never", "never"), ("لا ترد أبداً", "never"),
    ("AI come back", "resume"), ("ارجع", "resume"),
)}
_SWITCH = {normalize(word): lang for word, lang in (
    ("English", "en"), ("انجليزي", "en"), ("Arabic", "ar"), ("عربي", "ar"), ("العربية", "ar"),
)}


MAX_COMMAND_CHARS = 100  # longer is no command, and trimming long text is slow


def mute_command(text):
    """'stop', 'never' or 'resume' only when that is the whole message."""
    return _MUTE.get(_whole(text)) if len(text) <= MAX_COMMAND_CHARS else None


def switch_command(text):
    return _SWITCH.get(_whole(text)) if len(text) <= MAX_COMMAND_CHARS else None


def _any(*patterns):
    return re.compile("|".join(f"(?:{p})" for p in patterns))


# Phrases that look like requests but are not; removed before matching.
_NOT_MEET = _any(
    r"\b(nice|good|great|pleased|glad|lovely|happy) (to meet|meeting|to have met) (you|u)\b",
    r"\bmeet(ing)? (the|a|our|my|this|your|their) (deadline|requirement|target|goal|expectation|budget)s?",
    r"(تشرفت|تشرفنا|سعدت|سعدنا|فرصه سعيده)[^.!؟]{0,12}(بمقابلت|بلقا|بمعرفت)\w*",
    r"(اشوفك|نشوفك|نلتقي|القاك|نتقابل) (علي|ع) خير",
)
_ASK_EN = (r"(can|could|shall|should|may) (we|i|you)( please)?|let'?s|wanna|want to|would (like|love) to|"
           r"i'?d (like|love) to|need to|hope to|looking to|when (can|could|shall) (we|i)")
_MEET = _any(
    rf"\b({_ASK_EN}) (meet|meet up|catch up|hang out|see (you|jassem|him)|visit (you|jassem|him)|"
    r"come (over|by|to (your|his|jassem'?s|the) (office|place|house|home|shop))|"
    r"(drop|stop|swing|pass) by)\b",
    r"\b((are )?(you|u)|is (jassem|he)) (free|available|around) "
    r"(today|tonight|tomorrow|this (week|weekend|morning|afternoon|evening)|next week|on \w+day|at \d)",
    r"\b(are|will) we (still )?(be )?(meeting|catching up)\b",
    r"\b(coffee|lunch|dinner|breakfast|drinks) "
    r"(today|tonight|tomorrow|on \w+day|this weekend|next week) ?[?؟]",
    r"(?<!\w)(تعال|تعالي|يلا|خلنا|خلينا) (نشرب|نتقهوي|نتغدي|نتعشي)",
    r"(?<!\w)(بدي|ابغي|ابي|ودي|عايز|عاوز|حابب|اريد) (شوفك|اشوفك|قابلك|اقابلك)",
    rf"\b({_ASK_EN}) (grab|get|have|do) (a )?(coffee|lunch|dinner|drink)\b",
    r"\bmeet(ing)? ?up\b",
    r"\bmeet (with )?(you|jassem|him)\b",
    r"\bmeet (today|tonight|tomorrow|this week|this weekend|next week|on \w+day|at \d)",
    r"\b(free|available) (to meet|for (a )?(coffee|lunch|dinner|meeting))\b",
    r"\b(coffee|lunch|dinner) (with (you|jassem|him)|together)\b",
    r"\b(schedule|arrange|set ?up|book) (a )?meeting\b",
    # Arabic (matched against the normalised spelling)
    r"(?<!\w)[وف]?[سبحه]?(نتقابل|اتقابل|تقابلني|اقابلك|نقابلك|اقابل جاسم|نقابل جاسم|اقابله|"
    r"نلتقي|التقي (بك|معك|فيك|بجاسم|مع جاسم)|نتلاقي|القاك|نلقاك|اشوفك|نشوفك|نشوف بعض|نتشاوف|"
    r"اشوف جاسم|ازورك|نزورك|نجتمع|اجتمع (معك|بك|مع جاسم|بجاسم))",
    r"(?<!\w)(اريد|ابغي|ابي|ودي|عايز|بدي|ممكن|اطلب|حابب|احب)( \w+)? (مقابله|لقاء|اجتماع|موعد)(?!\w)",
    r"(?<!\w)(مقابله|لقاء|اجتماع|موعد) (مع جاسم|مع حضرتك|معك)(?!\w)",
    r"(?<!\w)(نشرب|نتقهوي|نتغدي|نتعشي) ?(قهوه)?( (سوا|سوي|مع بعض))",
    r"(?<!\w)نطلع (سوا|سوي|مع بعض)",
)
_NOT_RELAY = _any(
    r"\b(i'?ll|i will|i'?m going to|gonna|i can) (tell|let|ask) (jassem|him)\b",
    # Only when nothing follows: "don't tell him anything except ..." still counts.
    r"\b(don'?t|do not|no need to) (tell|inform) (jassem|him)( (about (this|it|that)|anything))?"
    r"(?=\s*([.!]|$))",
)
_TITLE = re.compile(r"\b(mr|mrs|dr|sir|brother|bro)\.? (?=jassem)|"
                    r"(?<!\w)(الاستاذ|استاذ|السيد|الاخ|اخي) (?=ل?جاسم)")
_RELAY = _any(
    r"\b(tell|inform|notify|remind) (jassem|him)\b",
    r"\blet (jassem|him) know\b",
    r"\bask (jassem|him) (to|if|whether|about|when|for)\b",
    r"\b(have|get) (jassem|him) (to )?(call|text|message|ring|contact)\b",
    r"\b(can|could) (jassem|he) (call|text|ring|message|contact) me\b",
    r"\bpass (this|that|it) (on|along)\b",
    r"\b(pass|forward|relay|send) (this|that|it) (on |along )?to (jassem|him)\b",
    r"\b(pass|give|send|relay|forward|leave)( \w+){0,2} (message|note|msg)( (on|along))? ((to|for) )?"
    r"(jassem|him)\b",
    r"\b(pass|leave|take) (on )?a message\b",
    r"\b(give|send|leave) (jassem|him) (a )?(message|note|msg)\b",
    r"\bmessage for (jassem|him)\b",
    # Arabic
    r"(?<!\w)[وف]?(قل|قول|تقول|قولي|قولوا|خبر|خبري|اخبر|بلغ|ابلغ|بلغي|ذكر) (ل|لي )?(جاسم|له)(?!\w)",
    r"(?<!\w)[وف]?(قله|قوله|قولو له|خبره|اخبره|بلغه|بلغيه|ذكره)(?!\w)",
    r"(?<!\w)[وف]?(وصل|وصلي|اوصل|توصل)\w* (له|لجاسم|رسالتي|هالرساله|هذه الرساله)",
    r"(?<!\w)(رساله|خبر) (ل|الي )جاسم",
    r"(?<!\w)(سلم|سلملي|سلم لي) (علي |ع )?(جاسم|ه)",
    r"(?<!\w)(خليه|خله|خلي جاسم) (يتصل|يكلمني|يراسلني|يرد)",
)


def meet_request(text):
    return bool(_MEET.search(_NOT_MEET.sub(" ", normalize(text))))


def relay_request(text):
    return bool(_RELAY.search(_NOT_RELAY.sub(" ", _TITLE.sub("", normalize(text)))))


def clean_line(text, limit):
    """Untrusted text as one harmless line: no line breaks, hidden characters,
    mentions or command prefixes."""
    text = "".join(" " if unicodedata.category(c)[0] in "CZ" else c for c in str(text))
    text = text.translate(str.maketrans({"!": "！", "@": "＠", '"': "'", "`": "'"}))
    return " ".join(text.split())[:limit]
