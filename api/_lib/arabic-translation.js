const CACHE = new Map();
const IN_FLIGHT = new Map();
function needsArabic(value = '') { return /[A-Za-z]{3,}/.test(String(value || '')); }
function splitText(value, limit = 420) {
  const words = String(value || '').trim().split(/\s+/), chunks = [];
  let current = '';
  for (const word of words) {
    if (current && (current + ' ' + word).length > limit) { chunks.push(current); current = word; }
    else current = current ? current + ' ' + word : word;
  }
  if (current) chunks.push(current);
  return chunks;
}
function cleanTranslation(value) {
  return String(value || '').replace(/&#39;|&#x27;/gi, "'").replace(/&quot;/gi, '"').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').trim();
}
async function googleTranslate(chunk) {
  const hosts = ['https://translate.googleapis.com', 'https://translate.google.com'];
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const host of hosts) {
      try {
        const url = host + '/translate_a/single?' + new URLSearchParams({client:'gtx',sl:'auto',tl:'ar',dt:'t',q:chunk}).toString();
        const response = await fetch(url, {headers:{'Accept':'application/json','User-Agent':'Mozilla/5.0 AlAynNewsMonitor/1.0'},signal:AbortSignal.timeout(7000)});
        if (!response.ok) continue;
        const payload = await response.json();
        const translated = (payload[0] || []).map(part => part[0] || '').join('').trim();
        if (translated && /[\u0600-\u06FF]/.test(translated)) return translated;
      } catch {}
    }
    if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 350));
  }
  return null;
}
async function memoryTranslate(chunk) {
  try {
    const url = 'https://api.mymemory.translated.net/get?' + new URLSearchParams({q:chunk.slice(0,480),langpair:'en|ar'}).toString();
    const response = await fetch(url,{headers:{'Accept':'application/json','User-Agent':'AlAynNewsMonitor/1.0'},signal:AbortSignal.timeout(7000)});
    if (!response.ok) return null;
    const payload = await response.json();
    const translated = cleanTranslation(payload?.responseData?.translatedText);
    if (translated && /[\u0600-\u06FF]/.test(translated) && !/QUERY LENGTH LIMIT|MYMEMORY WARNING/i.test(translated)) return translated;
  } catch {}
  return null;
}
async function translateChunk(chunk) { return (await googleTranslate(chunk)) || (await memoryTranslate(chunk)); }
async function translateToArabic(value = '') {
  const input = String(value || '').trim();
  if (!input || !needsArabic(input)) return input;
  if (CACHE.has(input)) return CACHE.get(input);
  if (IN_FLIGHT.has(input)) return IN_FLIGHT.get(input);
  const task = (async () => {
    const translatedChunks = [];
    for (const chunk of splitText(input)) {
      const translated = await translateChunk(chunk);
      if (!translated) return null;
      translatedChunks.push(translated);
    }
    const translated = translatedChunks.join(' ').trim();
    if (!translated || !/[\u0600-\u06FF]/.test(translated)) return null;
    CACHE.set(input, translated);
    return translated;
  })();
  IN_FLIGHT.set(input, task);
  try { return await task; } finally { IN_FLIGHT.delete(input); }
}
async function arabicFields(title, description, source = '') {
  const originalTitle = String(title || '').trim(), originalDescription = String(description || '').trim();
  const [translatedTitle, translatedDescription] = await Promise.all([translateToArabic(originalTitle),translateToArabic(originalDescription)]);
  const titleFailed = needsArabic(originalTitle) && !translatedTitle, descriptionFailed = needsArabic(originalDescription) && !translatedDescription;
  return {
    title: translatedTitle || (titleFailed ? 'تعذرت ترجمة عنوان الخبر؛ افتح المصدر للاطلاع على العنوان الأصلي.' : originalTitle),
    description: translatedDescription || (descriptionFailed ? 'تعذرت ترجمة تفاصيل الخبر حالياً؛ يمكنك الرجوع إلى المصدر الأصلي.' : originalDescription),
    translationFailed: titleFailed || descriptionFailed
  };
}
module.exports = {needsArabic,translateToArabic,arabicFields};
