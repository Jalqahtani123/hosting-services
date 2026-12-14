/** Storefront dictionary — English & Arabic (pure; shared by server and client components). */

export type Lang = "en" | "ar";

export const DICT: Record<string, { en: string; ar: string }> = {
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
  "cap.full": { en: "0 Hosting Spots Available — Currently Full ({used}/{max} Occupied)", ar: "لا توجد أماكن متاحة — ممتلئ حالياً ({used}/{max} مشغول)" },
  "cap.out": { en: "Out of Stock — Waitlist open", ar: "نفدت الأماكن — قائمة الانتظار مفتوحة" },
  "cap.ram": { en: "{gb} GB RAM Available", ar: "{gb} جيجابايت رام متاحة" },
  "plan.order": { en: "Order now", ar: "اطلب الآن" },
  "plan.select": { en: "Select plan", ar: "اختر الباقة" },
  "plan.selected": { en: "Selected", ar: "تم الاختيار" },
  "plan.mo": { en: "/mo", ar: "/شهرياً" },
  "plan.ram": { en: "{gb} GB RAM", ar: "{gb} جيجابايت رام" },
  "plan.cpu": { en: "{n} vCPU", ar: "{n} معالج" },
  "plan.disk": { en: "{gb} GB NVMe", ar: "{gb} جيجابايت NVMe" },
  "plan.backups": { en: "{n} backups", ar: "{n} نسخ احتياطية" },
  "plan.full": { en: "Currently full", ar: "ممتلئ حالياً" },
  "plan.ramLeft": { en: "Only {gb} GB RAM left", ar: "متبقي {gb} جيجابايت رام فقط" },
  "conf.ram": { en: "RAM", ar: "الرام" },
  "conf.cpu": { en: "vCPU cores", ar: "أنوية المعالج" },
  "conf.disk": { en: "NVMe storage", ar: "مساحة NVMe" },
  "conf.db": { en: "MySQL databases", ar: "قواعد بيانات MySQL" },
  "conf.backups": { en: "Backup slots", ar: "النسخ الاحتياطية" },
  "conf.yours": { en: "Your server", ar: "سيرفرك" },
  "conf.perMonth": { en: "per month", ar: "شهرياً" },
  "conf.deploy": { en: "Configure & deploy", ar: "خصص وانطلق" },
  "conf.cap": { en: "RAM is capped at the {gb} GB currently free in the pool.", ar: "الحد الأقصى للرام هو {gb} جيجابايت المتاحة حالياً." },
  "waitlist.title": { en: "Every hosting spot is taken right now, so ordering is paused. Join the waitlist and we'll email you the moment a spot opens — first come, first served.", ar: "جميع أماكن الاستضافة محجوزة حالياً لذلك الطلبات متوقفة مؤقتاً. انضم لقائمة الانتظار وسنراسلك فور توفر مكان — الأولوية للأسبق." },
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
  "status.spotsFull": { en: "{used}/{max} Spot Occupied — Join Waitlist", ar: "{used}/{max} محجوز — انضم لقائمة الانتظار" },
  "status.uptime": { en: "Uptime — last 30 days (Doha time)", ar: "نسبة التشغيل — آخر 30 يوماً (بتوقيت الدوحة)" },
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
  "ping.note": { en: "Measured from your browser to our Doha panel. In-game ping is usually the same or a little lower.", ar: "يُقاس من متصفحك إلى لوحتنا في الدوحة. البنق داخل اللعبة عادةً مماثل أو أقل قليلاً." },
  "dir.title": { en: "Server directory", ar: "دليل السيرفرات" },
  "dir.subtitle": { en: "Public servers hosted with us — copy the address and jump in.", ar: "سيرفرات عامة مستضافة لدينا — انسخ العنوان وابدأ اللعب." },
  "dir.empty": { en: "No servers are listed yet. Owners can opt in from their server settings.", ar: "لا توجد سيرفرات مدرجة بعد. يمكن لأصحاب السيرفرات الإدراج من إعدادات السيرفر." },
  "dir.online": { en: "{n} online", ar: "{n} متصل" },
  "dir.offline": { en: "Offline", ar: "غير متصل" },
  "cap.spots": { en: "Hosting spots", ar: "أماكن الاستضافة" },
  "cap.ramPool": { en: "RAM pool", ar: "مخزون الرام" },
  "cap.free": { en: "{n}{unit} free", ar: "{n}{unit} متاح" },
  "cap.inUse": { en: "{used}{unit} of {max}{unit} in use", ar: "{used}{unit} من {max}{unit} مستخدم" },
  "plan.oos": { en: "Out of stock", ar: "نفدت الكمية" },
  "plan.none": { en: "No plans are available right now.", ar: "لا توجد باقات متاحة حالياً." },
  "conf.dbs": { en: "{n} databases", ar: "{n} قواعد بيانات" },
  "conf.full": { en: "Currently full — join the waitlist", ar: "ممتلئ حالياً — انضم لقائمة الانتظار" },
  "conf.oos": { en: "Out of Stock / Waitlist", ar: "نفدت الأماكن / قائمة الانتظار" },
  "preset.addons": { en: "{n} add-ons", ar: "{n} إضافات" },
  "discord.join": { en: "Join Discord", ar: "انضم إلى ديسكورد" },
  "lang.switch": { en: "عربي", ar: "English" },
  "promo.limited": { en: "Limited offer", ar: "عرض محدود" },
  "promo.copied": { en: "Copied!", ar: "تم النسخ!" },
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
    subtitle: "تخزين NVMe، تشغيل فوري، باقات جاهزة بنقرة واحدة ولوحة تحكم كاملة. ادفع من محفظتك — بدون بطاقات.",
    ctaText: "عرض الباقات",
    secondaryText: "صمّم سيرفرك",
  },
  AnnouncementBar: { text: "أسبوع الإطلاق: استخدم الكود LAUNCH20 لخصم 20% على أول شهر!" },
  LiveCapacityBanner: { title: "السعة المباشرة", subtitle: "عدد الأماكن محدود لكل خادم لضمان الأداء." },
  PlanCardsGrid: { title: "اختر باقتك", subtitle: "كل الباقات تشمل حماية DDoS وتخزين NVMe وصلاحية كاملة للملفات." },
  CustomSliderConfigurator: { title: "صمّم سيرفرك الخاص", subtitle: "اختر الرام والمعالج والمساحة التي تحتاجها بالضبط." },
  GamePresetsShowcase: { title: "إعدادات جاهزة بنقرة", subtitle: "شغّل سيرفراً جاهزاً للعب خلال ثوانٍ." },
  FaqAccordion: {
    title: "الأسئلة الشائعة",
    items: [
      { q: "كيف أدفع؟", a: "اشحن محفظتك عبر تذكرة شحن (فورن / QIB / تحويل بنكي)، ثم اطلب السيرفرات فوراً من رصيدك." },
      { q: "هل يمكنني رفع إضافاتي وعوالمي؟", a: "نعم — اسحب وأفلت ملفات ‎.jar والعوالم ‎.zip مباشرة في مدير الملفات." },
      { q: "هل تدعمون السيرفرات المكركة؟", a: "يمكنك تفعيل أو إيقاف online-mode من محرر الإعدادات في أي وقت." },
    ],
  },
  DiscordCommunityCta: { title: "انضم لمجتمعنا على ديسكورد", subtitle: "احصل على الدعم، اشحن محفظتك وتعرّف على أصحاب السيرفرات.", buttonText: "انضم إلى ديسكورد" },
};

/** Text-only section fields that get an Arabic version in the page builder. */
export const LOCALIZED_FIELDS = ["title", "subtitle", "ctaText", "secondaryText", "text", "buttonText", "items"] as const;

/** Arabic visitors see admin-written Arabic copy, else our default Arabic copy, else the English text. */
export function localizeSections<T extends { id: string; type: string; props: Record<string, unknown> }>(sections: T[], ar: Record<string, Record<string, unknown>> | null | undefined, lang: Lang): T[] {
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
