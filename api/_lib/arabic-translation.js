const CACHE = new Map();
const IN_FLIGHT = new Map();

function needsArabic(value = '') {
  return /[A-Za-z]{3,}/.test(String(value || ''));
}

function splitText(value, limit = 420) {
  const words = String(value || '').trim().split(/\s+/);
  const chunks = [];
  let current = '';
  for (const word of words) {
    if (current && (current + ' ' + word).length > limit) {
      chunks.push(current);
      current = word;
    } else current = current ? current + ' ' + word : word;
  }
  if (current) chunks.push(current);
  return chunks;
}

async function translateChunk(chunk) {
  const hosts = ['https://translate.googleapis.com', 'https://translate.google.com'];
  for (const host of hosts) {
    try {
      const url = host + '/translate_a/single?' + new URLSearchParams({
        client: 'gtx', sl: 'auto', tl: 'ar', dt: 't', q: chunk
      }).toString();
      const response = await fetch(url, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 AlAynNewsMonitor/1.0' },
        signal: AbortSignal.timeout(6500)
      });
      if (!response.ok) continue;
      const payload = await response.json();
      const translated = (payload[0] || []).map(part => part[0] || '').join('').trim();
      if (translated && /[\u0600-\u06FF]/.test(translated)) return translated;
    } catch {
      // Try the alternate Google translation endpoint before declaring failure.
    }
  }
  return null;
}

async function translateToArabic(value = '') {
  const input = String(value || '').trim();
  if (!input || !needsArabic(input)) return input;
  if (CACHE.has(input)) return CACHE.get(input);
  if (IN_FLIGHT.has(input)) return IN_FLIGHT.get(input);

  const task = (async () => {
    const chunks = splitText(input);
    const translatedChunks = await Promise.all(chunks.map(translateChunk));
    if (translatedChunks.some(part => !part)) return null;
    const translated = translatedChunks.join(' ').trim();
    if (!translated || !/[\u0600-\u06FF]/.test(translated)) return null;
    CACHE.set(input, translated);
    return translated;
  })();

  IN_FLIGHT.set(input, task);
  try {
    return await task;
  } finally {
    IN_FLIGHT.delete(input);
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
    title: translatedTitle || (needsArabic(originalTitle) ? 'تعذر توفير عنوان عربي لهذا المنشور حالياً' : originalTitle),
    // Never expose an untranslated foreign-language description when translation is unavailable.
    description: translatedDescription || (needsArabic(originalDescription) ? 'لم تتوفر تفاصيل عربية لهذا المنشور حالياً؛ يمكنك الرجوع إلى المصدر الأصلي.' : originalDescription),
    translationFailed: failed
  };
}

module.exports = { needsArabic, translateToArabic, arabicFields };
