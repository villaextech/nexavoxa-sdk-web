/** The widget's own words, per language. `{when}` is filled in as "in 5 minutes". */

export type Language = "en" | "es" | "ur" | "ar";

const en = {
  button: "Talk to us",
  title: "Talk to us",
  greeting: "You'll talk with an AI voice assistant. Start the call, then just speak.",
  micHint: "Your browser will ask to use your microphone.",
  start: "Start call",
  again: "Call again",
  retry: "Try again",
  cancel: "Cancel",
  end: "End call",
  mute: "Mute",
  unmute: "Unmute",
  close: "Close",
  hide: "Hide. The call goes on.",
  openCall: "Call in progress. Open it.",
  sound: "Turn on the sound",
  you: "You",
  agent: "Assistant",
  transcript: "What was said",

  preparing: "Getting ready…",
  checking: "Checking that you're a person…",
  connecting: "Connecting…",
  connected: "Connected",
  listening: "Listening",
  thinking: "Thinking…",
  speaking: "Speaking",
  muted: "Your microphone is off",
  ended: "Call ended",

  micDenied:
    "Your microphone is blocked. Allow it for this website in your browser's settings, then try again.",
  micMissing: "We couldn't find a microphone. Connect one, then try again.",
  micInUse: "Your microphone is being used by another app. Close it, then try again.",
  micInsecure: "Calls only work on a secure (https) page.",
  micFailed: "Your microphone couldn't be used. Check it, then try again.",
  notAllowed: "Calls aren't available on this website right now.",
  switchedOff: "Calls are switched off right now.",
  unavailable: "Calls aren't available right now. Please try again later.",
  busy: "All lines are busy. Please try again {when}.",
  tooMany: "There have been too many calls. Please try again {when}.",
  captcha: "We couldn't check that you're a person. Please try again.",
  offline: "You seem to be offline. Check your connection, then try again.",
  loadFailed: "The call couldn't load. Check your connection, then try again.",
  failed: "The call couldn't start. Please try again.",
  lost: "The connection was lost. Check your connection, then call again.",
  expired: "It took too long to connect. Please try again.",
  dropped: "The call was cut off. Please call again.",
  otherCall: "You're already in another call on this page. End it first.",
};

export type Labels = typeof en;

const es: Labels = {
  button: "Habla con nosotros",
  title: "Habla con nosotros",
  greeting: "Hablarás con un asistente de voz con IA. Inicia la llamada y habla con normalidad.",
  micHint: "El navegador te pedirá permiso para usar el micrófono.",
  start: "Iniciar llamada",
  again: "Llamar de nuevo",
  retry: "Reintentar",
  cancel: "Cancelar",
  end: "Finalizar llamada",
  mute: "Silenciar",
  unmute: "Activar micrófono",
  close: "Cerrar",
  hide: "Ocultar. La llamada continúa.",
  openCall: "Llamada en curso. Abrir.",
  sound: "Activar el sonido",
  you: "Tú",
  agent: "Asistente",
  transcript: "Lo que se ha dicho",

  preparing: "Preparando…",
  checking: "Comprobando que eres una persona…",
  connecting: "Conectando…",
  connected: "Conectado",
  listening: "Escuchando",
  thinking: "Pensando…",
  speaking: "Hablando",
  muted: "Tu micrófono está apagado",
  ended: "Llamada finalizada",

  micDenied:
    "El micrófono está bloqueado. Permítelo para este sitio en los ajustes del navegador e inténtalo de nuevo.",
  micMissing: "No encontramos ningún micrófono. Conecta uno e inténtalo de nuevo.",
  micInUse: "Otra aplicación está usando el micrófono. Ciérrala e inténtalo de nuevo.",
  micInsecure: "Las llamadas solo funcionan en una página segura (https).",
  micFailed: "No se pudo usar el micrófono. Compruébalo e inténtalo de nuevo.",
  notAllowed: "Las llamadas no están disponibles en este sitio ahora mismo.",
  switchedOff: "Las llamadas están desactivadas ahora mismo.",
  unavailable: "Las llamadas no están disponibles ahora mismo. Inténtalo más tarde.",
  busy: "Todas las líneas están ocupadas. Inténtalo de nuevo {when}.",
  tooMany: "Ha habido demasiadas llamadas. Inténtalo de nuevo {when}.",
  captcha: "No pudimos comprobar que eres una persona. Inténtalo de nuevo.",
  offline: "Parece que no tienes conexión. Compruébala e inténtalo de nuevo.",
  loadFailed: "No se pudo cargar la llamada. Comprueba la conexión e inténtalo de nuevo.",
  failed: "No se pudo iniciar la llamada. Inténtalo de nuevo.",
  lost: "Se perdió la conexión. Compruébala y vuelve a llamar.",
  expired: "La conexión tardó demasiado. Inténtalo de nuevo.",
  dropped: "La llamada se cortó. Vuelve a llamar.",
  otherCall: "Ya tienes otra llamada en esta página. Finalízala primero.",
};

const ur: Labels = {
  button: "ہم سے بات کریں",
  title: "ہم سے بات کریں",
  greeting: "آپ ایک AI وائس اسسٹنٹ سے بات کریں گے۔ کال شروع کریں اور بولیں۔",
  micHint: "آپ کا براؤزر مائیکروفون استعمال کرنے کی اجازت مانگے گا۔",
  start: "کال شروع کریں",
  again: "دوبارہ کال کریں",
  retry: "دوبارہ کوشش کریں",
  cancel: "منسوخ کریں",
  end: "کال ختم کریں",
  mute: "مائیک بند کریں",
  unmute: "مائیک کھولیں",
  close: "بند کریں",
  hide: "چھپائیں۔ کال جاری رہے گی۔",
  openCall: "کال جاری ہے۔ کھولیں۔",
  sound: "آواز چلائیں",
  you: "آپ",
  agent: "اسسٹنٹ",
  transcript: "گفتگو",

  preparing: "تیاری ہو رہی ہے…",
  checking: "تصدیق ہو رہی ہے کہ آپ انسان ہیں…",
  connecting: "رابطہ ہو رہا ہے…",
  connected: "رابطہ ہو گیا",
  listening: "سن رہا ہے",
  thinking: "سوچ رہا ہے…",
  speaking: "بول رہا ہے",
  muted: "آپ کا مائیک بند ہے",
  ended: "کال ختم ہو گئی",

  micDenied:
    "آپ کا مائیکروفون بلاک ہے۔ براؤزر کی سیٹنگز میں اس ویب سائٹ کو اجازت دیں، پھر دوبارہ کوشش کریں۔",
  micMissing: "کوئی مائیکروفون نہیں ملا۔ مائیکروفون لگائیں، پھر دوبارہ کوشش کریں۔",
  micInUse: "آپ کا مائیکروفون کوئی اور ایپ استعمال کر رہی ہے۔ اسے بند کریں، پھر دوبارہ کوشش کریں۔",
  micInsecure: "کال صرف محفوظ (https) صفحے پر ہو سکتی ہے۔",
  micFailed: "آپ کا مائیکروفون استعمال نہیں ہو سکا۔ اسے چیک کریں، پھر دوبارہ کوشش کریں۔",
  notAllowed: "اس ویب سائٹ پر اس وقت کال دستیاب نہیں ہے۔",
  switchedOff: "اس وقت کال کی سہولت بند ہے۔",
  unavailable: "اس وقت کال دستیاب نہیں ہے۔ براہ کرم بعد میں کوشش کریں۔",
  busy: "تمام لائنیں مصروف ہیں۔ براہ کرم {when} دوبارہ کوشش کریں۔",
  tooMany: "بہت زیادہ کالیں ہو چکی ہیں۔ براہ کرم {when} دوبارہ کوشش کریں۔",
  captcha: "ہم تصدیق نہیں کر سکے کہ آپ انسان ہیں۔ براہ کرم دوبارہ کوشش کریں۔",
  offline: "لگتا ہے آپ کا انٹرنیٹ بند ہے۔ کنکشن چیک کریں، پھر دوبارہ کوشش کریں۔",
  loadFailed: "کال لوڈ نہیں ہو سکی۔ کنکشن چیک کریں، پھر دوبارہ کوشش کریں۔",
  failed: "کال شروع نہیں ہو سکی۔ براہ کرم دوبارہ کوشش کریں۔",
  lost: "رابطہ ٹوٹ گیا۔ کنکشن چیک کریں، پھر دوبارہ کال کریں۔",
  expired: "رابطہ ہونے میں بہت دیر لگی۔ براہ کرم دوبارہ کوشش کریں۔",
  dropped: "کال کٹ گئی۔ براہ کرم دوبارہ کال کریں۔",
  otherCall: "اس صفحے پر آپ کی ایک اور کال جاری ہے۔ پہلے اسے ختم کریں۔",
};

const ar: Labels = {
  button: "تحدّث إلينا",
  title: "تحدّث إلينا",
  greeting: "ستتحدّث مع مساعد صوتي بالذكاء الاصطناعي. ابدأ المكالمة ثم تكلّم.",
  micHint: "سيطلب المتصفح الإذن باستخدام الميكروفون.",
  start: "بدء المكالمة",
  again: "الاتصال مرة أخرى",
  retry: "حاول مرة أخرى",
  cancel: "إلغاء",
  end: "إنهاء المكالمة",
  mute: "كتم الميكروفون",
  unmute: "تشغيل الميكروفون",
  close: "إغلاق",
  hide: "إخفاء. ستستمر المكالمة.",
  openCall: "المكالمة جارية. افتحها.",
  sound: "تشغيل الصوت",
  you: "أنت",
  agent: "المساعد",
  transcript: "ما قيل في المكالمة",

  preparing: "جارٍ التحضير…",
  checking: "جارٍ التحقق من أنك إنسان…",
  connecting: "جارٍ الاتصال…",
  connected: "تم الاتصال",
  listening: "يستمع",
  thinking: "يفكّر…",
  speaking: "يتحدّث",
  muted: "الميكروفون مغلق",
  ended: "انتهت المكالمة",

  micDenied: "الميكروفون محظور. اسمح به لهذا الموقع من إعدادات المتصفح، ثم حاول مرة أخرى.",
  micMissing: "لم نجد ميكروفونًا. وصّل واحدًا، ثم حاول مرة أخرى.",
  micInUse: "تطبيق آخر يستخدم الميكروفون. أغلقه، ثم حاول مرة أخرى.",
  micInsecure: "تعمل المكالمات على الصفحات الآمنة (https) فقط.",
  micFailed: "تعذّر استخدام الميكروفون. تحقق منه، ثم حاول مرة أخرى.",
  notAllowed: "المكالمات غير متاحة على هذا الموقع حاليًا.",
  switchedOff: "المكالمات متوقفة حاليًا.",
  unavailable: "المكالمات غير متاحة حاليًا. يُرجى المحاولة لاحقًا.",
  busy: "جميع الخطوط مشغولة. يُرجى المحاولة مرة أخرى {when}.",
  tooMany: "عدد المكالمات كبير جدًا. يُرجى المحاولة مرة أخرى {when}.",
  captcha: "تعذّر التحقق من أنك إنسان. يُرجى المحاولة مرة أخرى.",
  offline: "يبدو أنك غير متصل بالإنترنت. تحقق من اتصالك، ثم حاول مرة أخرى.",
  loadFailed: "تعذّر تحميل المكالمة. تحقق من اتصالك، ثم حاول مرة أخرى.",
  failed: "تعذّر بدء المكالمة. يُرجى المحاولة مرة أخرى.",
  lost: "انقطع الاتصال. تحقق من اتصالك، ثم اتصل مرة أخرى.",
  expired: "استغرق الاتصال وقتًا طويلاً. يُرجى المحاولة مرة أخرى.",
  dropped: "انقطعت المكالمة. يُرجى الاتصال مرة أخرى.",
  otherCall: "لديك مكالمة أخرى في هذه الصفحة. أنهِها أولاً.",
};

export const LABELS: Record<Language, Labels> = { en, es, ur, ar };

/** The supported language a tag such as `es-MX` means, or null. */
export function languageFor(tag: string | null | undefined): Language | null {
  const base = (tag ?? "").trim().toLowerCase().split(/[-_]/)[0] as string;
  return Object.hasOwn(LABELS, base) ? (base as Language) : null;
}

export function isRightToLeft(lang: Language): boolean {
  return lang === "ur" || lang === "ar";
}

/** "in 5 minutes", in the widget's language. Rounded up: too early is another refusal. */
export function whenText(lang: Language, seconds: number | null): string {
  const s = Math.max(seconds ?? 60, 1);
  const format = new Intl.RelativeTimeFormat(lang, { numeric: "always" });
  if (s <= 55 * 60) return format.format(Math.ceil(s / 60), "minute");
  return format.format(Math.ceil(s / 3600), "hour");
}
