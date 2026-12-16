/** Storefront dictionary — English & Arabic (pure; shared by server and client components). */

import { dedupeSingletonSections } from "./sections";

export type Lang = "en" | "ar";

export const DICT: Record<string, { en: string; ar: string }> = {
  "nav.home": { en: "Home", ar: "الرئيسية" },
  "nav.plansBuilder": { en: "Plans & Builder", ar: "الباقات والمنشئ" },
  "nav.network": { en: "Network", ar: "الشبكة" },
  "nav.plans": { en: "Plans", ar: "الباقات" },
  "nav.custom": { en: "Custom server", ar: "سيرفر مخصص" },
  "nav.order": { en: "Order", ar: "اطلب الآن" },
  "nav.status": { en: "Status", ar: "الحالة" },
  "nav.servers": { en: "Servers", ar: "السيرفرات" },
  "nav.discord": { en: "Discord", ar: "ديسكورد" },
  "nav.signin": { en: "Sign in", ar: "تسجيل الدخول" },
  "nav.start": { en: "Get started", ar: "ابدأ الآن" },
  "nav.dashboard": { en: "Dashboard", ar: "لوحة التحكم" },
  "nav.admin": { en: "Admin", ar: "الإدارة" },
  "footer.text": { en: "Hosted in Qatar 🇶🇦 · Prices in {currency} · Wallet billing", ar: "استضافة في قطر 🇶🇦 · الأسعار بـ{currency} · الدفع من المحفظة" },
  "cap.open": { en: "{open} / {max} Hosting Spots Open", ar: "{open} من {max} أماكن استضافة متاحة" },
  "cap.open1": { en: "{open} / {max} Hosting Spot Open", ar: "{open} من {max} مكان استضافة متاح" },
  "cap.full": { en: "0 Hosting Spots Available. Currently Full ({used}/{max} Occupied)", ar: "لا توجد أماكن متاحة، ممتلئ حالياً ({used}/{max} مشغول)" },
  "cap.out": { en: "Out of Stock. Waitlist open", ar: "نفدت الأماكن، قائمة الانتظار مفتوحة" },
  "cap.ram": { en: "{gb} GB RAM Available", ar: "{gb} جيجابايت رام متاحة" },
  "waitlist.title": { en: "Every hosting spot is taken right now, so ordering is paused. Join the waitlist and we'll email you the moment a spot opens, first come, first served.", ar: "جميع أماكن الاستضافة محجوزة حالياً لذلك الطلبات متوقفة مؤقتاً. انضم لقائمة الانتظار وسنراسلك فور توفر مكان، الأولوية للأسبق." },
  "waitlist.name": { en: "Your name (optional)", ar: "اسمك (اختياري)" },
  "waitlist.notify": { en: "Notify me", ar: "نبهني" },
  "waitlist.join": { en: "Join the waitlist", ar: "انضم لقائمة الانتظار" },
  "promo.use": { en: "Use code", ar: "استخدم الكود" },
  "promo.left": { en: "{n} left", ar: "متبقي {n}" },
  "status.allOk": { en: "All systems operational", ar: "جميع الأنظمة تعمل بشكل طبيعي" },
  "status.partial": { en: "Some nodes are under maintenance", ar: "بعض الخوادم تحت الصيانة" },
  "status.running": { en: "{running} of {total} customer servers are online right now.", ar: "{running} من أصل {total} سيرفرات العملاء تعمل الآن." },
  "status.spots": { en: "Hosting availability", ar: "توفر الاستضافة" },
  "status.spotsOpen": { en: "{open} of {max} hosting spots open", ar: "{open} من {max} أماكن متاحة" },
  "status.spotsFull": { en: "{used}/{max} Spot Occupied. Join Waitlist", ar: "{used}/{max} محجوز، انضم لقائمة الانتظار" },
  "status.uptime": { en: "Uptime, last 30 days (Doha time)", ar: "نسبة التشغيل، آخر 30 يوماً (بتوقيت الدوحة)" },
  "status.last30": { en: "uptime (30 days)", ar: "تشغيل (30 يوماً)" },
  "status.30ago": { en: "30 days ago", ar: "قبل 30 يوماً" },
  "status.today": { en: "Today", ar: "اليوم" },
  "node.ONLINE": { en: "Operational", ar: "يعمل" },
  "node.MAINTENANCE": { en: "Maintenance", ar: "صيانة" },
  "node.OFFLINE": { en: "Offline", ar: "متوقف" },
  "ping.title": { en: "Test your ping to Doha", ar: "اختبر سرعة الاتصال بالدوحة" },
  "ping.run": { en: "Run ping test", ar: "ابدأ الاختبار" },
  "ping.again": { en: "Test again", ar: "أعد الاختبار" },
  "ping.median": { en: "Typical ping (median)", ar: "البنق المعتاد" },
  "ping.best": { en: "Best ping", ar: "أفضل بنق" },
  "ping.chip": { en: "Your ping to Doha:", ar: "البنق إلى الدوحة:" },
  "ping.ms": { en: "ms", ar: "مللي ثانية" },
  "ping.note": { en: "Measured from your browser to our Doha panel. In-game ping is usually the same or a little lower.", ar: "يُقاس من متصفحك إلى لوحتنا في الدوحة. البنق داخل اللعبة عادةً مماثل أو أقل قليلاً." },
  "dir.title": { en: "Server directory", ar: "دليل السيرفرات" },
  "dir.subtitle": { en: "Public servers hosted with us, copy the address and jump in.", ar: "سيرفرات عامة مستضافة لدينا، انسخ العنوان وابدأ اللعب." },
  "dir.empty": { en: "No servers are listed yet. Owners can opt in from their server settings.", ar: "لا توجد سيرفرات مدرجة بعد. يمكن لأصحاب السيرفرات الإدراج من إعدادات السيرفر." },
  "dir.online": { en: "{n} online", ar: "{n} متصل" },
  "dir.offline": { en: "Offline", ar: "غير متصل" },
  "cap.spots": { en: "Hosting spots", ar: "أماكن الاستضافة" },
  "cap.ramPool": { en: "RAM pool", ar: "مخزون الرام" },
  "cap.free": { en: "{n}{unit} free", ar: "{n}{unit} متاح" },
  "cap.inUse": { en: "{used}{unit} of {max}{unit} in use", ar: "{used}{unit} من {max}{unit} مستخدم" },
  "preset.addons": { en: "{n} add-ons", ar: "{n} إضافات" },
  "discord.join": { en: "Join Discord", ar: "انضم إلى ديسكورد" },
  "promo.copied": { en: "Copied!", ar: "تم النسخ!" },
  "promo.endsIn": { en: "Ends in", ar: "ينتهي خلال" },
  "order.title": { en: "Deploy a new server", ar: "شغّل سيرفراً جديداً" },
  "net.playersOnline": { en: "{n} Players Online", ar: "{n} لاعب متصل" },
  "net.online": { en: "Online", ar: "متصل" },
  "net.maintenance": { en: "Maintenance", ar: "صيانة" },
  "net.copyIp": { en: "Copy IP", ar: "نسخ الآي بي" },
  "net.copied": { en: "Copied!", ar: "تم النسخ!" },
  "net.players": { en: "Players", ar: "اللاعبون" },
  "net.versions": { en: "Versions", ar: "الإصدارات" },
  "net.featured": { en: "Featured", ar: "مميز" },
  "net.empty": { en: "Network modes are being set up, check back soon.", ar: "يتم تجهيز أنماط الشبكة، عد قريباً." },
  "cfg.players": { en: "Max players", ar: "أقصى عدد لاعبين" },
  "cfg.pkgStep": { en: "Choose a package", ar: "اختر باقة" },
  "cfg.customRam": { en: "Custom RAM", ar: "رام مخصص" },
  "cfg.customRamHint": { en: "Prefer something different? Build your own with the slider.", ar: "تريد شيئاً مختلفاً؟ ابنِ باقتك بنفسك بالمنزلق." },
  "cfg.pkgSelected": { en: "Selected", ar: "محددة" },
  "cfg.pkgSoldOut": { en: "Sold out right now", ar: "نفدت حالياً" },
  "cfg.pkgPlayers": { en: "{n} players", ar: "{n} لاعب" },
  "cfg.pkgPackage": { en: "Package: {name}", ar: "الباقة: {name}" },
  "cfg.waitTitle": { en: "We're full right now", ar: "السعة ممتلئة حالياً" },
  "cfg.step1": { en: "Choose your RAM", ar: "اختر حجم الرام" },
  "cfg.step2": { en: "Choose your software", ar: "اختر البرنامج" },
  "cfg.step3": { en: "Name & address", ar: "الاسم والعنوان" },
  "cfg.step4": { en: "Deploy", ar: "التشغيل" },
  "cfg.ram": { en: "RAM", ar: "الرام" },
  "cfg.vcpu": { en: "vCPU (auto)", ar: "المعالج (تلقائي)" },
  "cfg.nvme": { en: "NVMe storage", ar: "تخزين NVMe" },
  "cfg.backups": { en: "Backups included", ar: "نسخ احتياطية مشمولة" },
  "cfg.summary": { en: "Order summary", ar: "ملخص الطلب" },
  "cfg.perMonth": { en: "/ month", ar: "/ شهرياً" },
  "cfg.minus": { en: "Decrease RAM", ar: "تقليل الرام" },
  "cfg.plus": { en: "Increase RAM", ar: "زيادة الرام" },
  "cfg.quick": { en: "Quick start", ar: "بداية سريعة" },
  "cfg.recommended": { en: "Recommended", ar: "موصى به" },
  "cfg.version": { en: "Version", ar: "الإصدار" },
  "cfg.poolLeft": { en: "{gb} GB of RAM is free right now.", ar: "المتاح الآن {gb} جيجابايت رام." },
  "cfg.continue": { en: "Continue to checkout", ar: "المتابعة للدفع" },
  "cfg.noCapacity": { en: "Not enough free capacity right now, join the waitlist.", ar: "لا توجد سعة كافية حالياً، انضم لقائمة الانتظار." },
  "cfg.name": { en: "Server name", ar: "اسم السيرفر" },
  "cfg.subdomainLabel": { en: "Subdomain", ar: "النطاق الفرعي" },
  "cfg.orderLimit": { en: "Orders are limited to {max}, pick less RAM or contact support.", ar: "الحد الأقصى للطلب {max}, اختر رامًا أقل أو تواصل مع الدعم." },
  "cfg.namePermanent": { en: "The name is permanent, it can't be changed after checkout. You can still edit the MOTD any time.", ar: "الاسم دائم ولا يمكن تغييره بعد الشراء. يمكنك تعديل رسالة MOTD في أي وقت." },
  "cfg.namePh": { en: "My PvP Server", ar: "سيرفر الـ PvP الخاص بي" },
  "cfg.addrShared": { en: "Numeric IP:port, always free", ar: "آي بي رقمي:منفذ، مجاني دائماً" },
  "cfg.addrSub": { en: "Custom subdomain", ar: "نطاق فرعي مخصص" },
  "cfg.subFree": { en: "Free", ar: "مجاني" },
  "cfg.subFee": { en: "{price} / month", ar: "{price} / شهرياً" },
  "cfg.numericNote": { en: "Your numeric IP:port address is always free, a subdomain is optional.", ar: "عنوان الآي بي:المنفذ الرقمي مجاني دائماً، النطاق الفرعي اختياري." },
  "cfg.available": { en: "Available", ar: "متاح" },
  "cfg.taken": { en: "Taken", ar: "محجوز" },
  "cfg.checking": { en: "Checking…", ar: "جارٍ الفحص…" },
  "cfg.promo": { en: "Promo code", ar: "كود الخصم" },
  "cfg.apply": { en: "Apply", ar: "تطبيق" },
  "cfg.wallet": { en: "Wallet balance", ar: "رصيد المحفظة" },
  "cfg.dueToday": { en: "Due today", ar: "المستحق اليوم" },
  "cfg.renews": { en: "Renews monthly at {price} from your wallet (auto-renew can be turned off).", ar: "يتجدد شهرياً بمبلغ {price} من محفظتك (يمكن إيقاف التجديد التلقائي)." },
  "cfg.signIn": { en: "Sign in to deploy", ar: "سجّل الدخول للتشغيل" },
  "cfg.deploy": { en: "Pay {price} & deploy", ar: "ادفع {price} وشغّل" },
  "cfg.addFunds": { en: "Add {price} to your wallet to deploy", ar: "أضف {price} إلى محفظتك للتشغيل" },
  "cfg.walletOnly": { en: "Payment is taken from your account wallet only. No cards are accepted.", ar: "الدفع من رصيد محفظتك فقط. لا نقبل البطاقات." },
  "cfg.fixName": { en: "Give your server a name (3+ characters).", ar: "اختر اسماً للسيرفر (3 أحرف على الأقل)." },
  "cfg.fixSub": { en: "Choose an available subdomain.", ar: "اختر نطاقاً فرعياً متاحاً." },
  "cfg.line.ram": { en: "{gb} GB RAM", ar: "{gb} جيجابايت رام" },
  "cfg.line.sub": { en: "Custom subdomain", ar: "نطاق فرعي مخصص" },
  "cfg.preset": { en: "Start from (optional)", ar: "ابدأ من (اختياري)" },
  "cfg.sizeShortcut": { en: "Sets RAM to {gb} GB", ar: "يضبط الذاكرة على {gb} جيجابايت" },
  "cfg.presetBlank": { en: "Blank server", ar: "سيرفر فارغ" },
  "cfg.tierMeta": { en: "{gb} GB, up to {n} players", ar: "{gb} جيجابايت، حتى {n} لاعب" },
  "cfg.javaAuto": { en: "Java {n} picked automatically", ar: "يتم اختيار Java {n} تلقائياً" },
  "cfg.deployShort": { en: "Deploy", ar: "شغّل" },
  "cfg.addFundsShort": { en: "Add funds", ar: "أضف رصيداً" },
  "net.serversOnline": { en: "{n} of {total} servers online", ar: "{n} من {total} سيرفرات متصلة" },
  "net.statusDown": { en: "Network under maintenance", ar: "الشبكة تحت الصيانة" },
  "sw.PAPER": { en: "Paper", ar: "Paper" },
  "sw.PAPER.d": { en: "Fast & plugin-ready, best for PvP and SMP", ar: "سريع ويدعم الإضافات، الأفضل للـ PvP والـ SMP" },
  "sw.PURPUR": { en: "Purpur", ar: "Purpur" },
  "sw.PURPUR.d": { en: "Paper fork with extra gameplay options", ar: "نسخة من Paper بخيارات لعب إضافية" },
  "sw.VANILLA": { en: "Vanilla", ar: "Vanilla" },
  "sw.VANILLA.d": { en: "The official Mojang server", ar: "السيرفر الرسمي من Mojang" },
  "sw.FABRIC": { en: "Fabric", ar: "Fabric" },
  "sw.FABRIC.d": { en: "Lightweight mod loader", ar: "محمّل مودات خفيف" },
  "sw.FORGE": { en: "Forge", ar: "Forge" },
  "sw.FORGE.d": { en: "Classic mod loader for big modpacks", ar: "محمّل المودات الكلاسيكي للمودباكات الكبيرة" },
  "sw.BEDROCK_GEYSER": { en: "Bedrock / Geyser crossplay", ar: "Bedrock / Geyser لعب مشترك" },
  "sw.BEDROCK": { en: "Bedrock edition", ar: "نسخة Bedrock" },
  "sw.BEDROCK.d": { en: "Native Bedrock server for phones, consoles and Windows 10/11", ar: "خادم Bedrock أصلي للجوال والكونسول وويندوز 10/11" },
  "sw.BEDROCK_GEYSER.d": { en: "Paper + Geyser & Floodgate, phones and consoles can join", ar: "Paper مع Geyser وFloodgate, يدخل أصحاب الجوال والكونسول" },
};

export function translate(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  const entry = DICT[key];
  let text = entry ? entry[lang] ?? entry.en : key;
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

/** Arabic copy for the default homepage sections (used until the admin writes their own in the page builder). */
export const DEFAULT_SECTION_AR: Record<string, Record<string, unknown>> = {
  HeroBanner: {
    title: "استضافة ماينكرافت بدون لاق، مصممة للـ PvP.",
    subtitle: "تخزين NVMe، تشغيل خلال ثوانٍ، باقات جاهزة بنقرة واحدة ولوحة تحكم كاملة. اشحن محفظتك أونلاين وابدأ.",
    ctaText: "عرض الباقات",
    secondaryText: "سيرفر مخصص",
  },
  AnnouncementBar: { text: "يتم تجهيز السيرفر فور الطلب. ادفع من محفظتك." },
  NetworkShowcase: { title: "شبكة DriftPVP النشطة" },
  PlatformFeatures: { title: "كل ما تحتاجه لإدارة سيرفرك", subtitle: "كل الأدوات مدمجة في اللوحة لتبقى إدارة سيرفر ماينكرافت بسيطة." },
  CustomRamBuilder: { title: "صمّم سيرفرك الخاص", subtitle: "اختر الرام والباقي يتحدد معه." },
  LiveCapacityBanner: { title: "السعة المباشرة" },
  GamePresetsShowcase: { title: "إعدادات جاهزة بنقرة" },
  FaqAccordion: {
    title: "الأسئلة الشائعة",
    items: [
      { q: "كيف أدفع؟", a: "شحن المحفظة يتم أونلاين وبشكل تلقائي عبر Apple Pay أو Google Pay أو NAPS أو البطاقة، ويتحدث رصيدك خلال ثوانٍ. إذا خُصم المبلغ من حسابك أو بطاقتك ولم يتغير رصيد DriftPVP، افتح تذكرة دعم وأرسل: 1) رقم المرجع أو العملية، 2) المبلغ بالريال القطري وتاريخ ووقت الدفع، 3) طريقة الدفع (Apple Pay أو Google Pay أو NAPS أو البطاقة)، 4) لقطة شاشة لخصم البنك أو إيصال الدفع، 5) البريد الإلكتروني لحساب DriftPVP." },
      { q: "هل يمكنني رفع إضافاتي وعوالمي؟", a: "نعم. اسحب ملفات ‎.jar والعوالم ‎.zip إلى مدير الملفات." },
      { q: "هل تدعمون السيرفرات المكركة؟", a: "يمكنك تفعيل أو إيقاف online-mode من محرر الإعدادات في أي وقت." },
    ],
  },
  DiscordCommunityCta: { title: "انضم لمجتمعنا على ديسكورد", subtitle: "الدعم والأخبار وأصحاب السيرفرات الآخرين.", buttonText: "انضم إلى ديسكورد" },
};

/** Text-only section fields that get an Arabic version in the page builder. */
export const LOCALIZED_FIELDS = ["title", "subtitle", "ctaText", "secondaryText", "text", "buttonText", "items"] as const;

/** Arabic visitors see admin-written Arabic copy, else our default Arabic copy, else the English text. */
export function localizeSections<T extends { id: string; type: string; props: Record<string, unknown> }>(sections: T[], ar: Record<string, Record<string, unknown>> | null | undefined, lang: Lang): T[] {
  sections = dedupeSingletonSections(sections);
  if (lang !== "ar") return sections;
  return sections.map((s) => {
    const custom = ar?.[s.id] ?? {};
    const fallback = DEFAULT_SECTION_AR[s.type] ?? {};
    const props = { ...s.props };
    for (const k of LOCALIZED_FIELDS) {
      const v = custom[k];
      const has = Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.trim() !== "";
      if (has) props[k] = v;
      else if (fallback[k] !== undefined && s.props[k] !== undefined) props[k] = fallback[k];
    }
    return { ...s, props };
  });
}
