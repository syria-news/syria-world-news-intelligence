const CACHE = new Map();

function needsArabic(value = '') {
  return /[A-Za-z]{3,}/.test(String(value || ''));
}

async function translateToArabic(value = '') {
  const input = String(value || '').trim();
  if (!input || !needsArabic(input)) return input;
  if (CACHE.has(input)) return CACHE.get(input);
  try {
    const url = 'https://translate.googleapis.com/translate_a/single?' + new URLSearchParams({
      client: 'gtx', sl: 'auto', tl: 'ar', dt: 't', q: input.slice(0, 1400)
    }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Translation service unavailable');
    const payload = await response.json();
    const translated = (payload[0] || []).map(part => part[0] || '').join('').trim();
    if (!translated || !/[\u0600-\u06FF]/.test(translated)) throw new Error('Incomplete Arabic translation');
    CACHE.set(input, translated);
    return translated;
  } catch {
    return null;
  }
}

async function arabicFields(title, description, source = '') {
  const originalTitle = String(title || '').trim();
  const originalDescription = String(description || '').trim();
  const [translatedTitle, translatedDescription] = await Promise.all([
    translateToArabic(originalTitle),
    translateToArabic(originalDescription)
  ]);
  const failed = (needsArabic(originalTitle) && !translatedTitle) ||
    (needsArabic(originalDescription) && !translatedDescription);
  return {
    title: translatedTitle || (needsArabic(originalTitle) ? 'تعذرت ترجمة عنوان الخبر' : originalTitle),
    description: translatedDescription || (needsArabic(originalDescription) ? 'تعذرت ترجمة تفاصيل الخبر تلقائياً؛ يمكن فتح المصدر الأصلي للاطلاع عليها.' : originalDescription),
    translationFailed: failed
  };
}

module.exports = { needsArabic, translateToArabic, arabicFields };
