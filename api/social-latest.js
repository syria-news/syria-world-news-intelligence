const sources = require('../data/sources.json');
const { arabicFields } = require('./_lib/arabic-translation');
const { collectFacebook } = require('./_lib/facebook-collector');
const { collectX } = require('./_lib/x-collector');

function decodeHtml(value = '') {
  return String(value)
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'").replace(/&#x27;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
function plainText(value = '') {
  return decodeHtml(String(value).replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim().slice(0, 1400);
}
async function latestFromChannel(source, platform) {
  const match = platform.url.match(/t\.me\/([A-Za-z0-9_]+)/);
  if (!match) return null;
  const channel = match[1];
  const response = await fetch('https://t.me/s/' + channel, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AlAynNewsMonitor/1.0)', 'Accept-Language': 'ar,en;q=0.8' },
    signal: AbortSignal.timeout(7500)
  });
  if (!response.ok) throw new Error('Telegram HTTP ' + response.status);
  const html = await response.text();
  const candidates = [...html.matchAll(/<div class="tgme_widget_message_wrap[^"]*"[^>]*>[\s\S]*?(?=<div class="tgme_widget_message_wrap|$)/g)];
  return Promise.all(candidates.slice(-8).map(async match => {
    const block = match[0];
    const postId = (block.match(/data-post="([^"]+)"/) || [])[1];
    const date = (block.match(/<time[^>]*datetime="([^"]+)"/) || [])[1];
    const publishedTime = date ? new Date(date).getTime() : NaN;
    const now = Date.now();
    const freshnessCutoff = now - 7 * 24 * 60 * 60 * 1000;
    // Never treat an undated or old Telegram post as newly observed content.
    if (!Number.isFinite(publishedTime) || publishedTime < freshnessCutoff || publishedTime > now + 5 * 60 * 1000) return null;
    const messageMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const description = plainText(messageMatch ? messageMatch[1] : '');
    const imageMatch = block.match(/<img[^>]+src="([^"]+)"[^>]*class="tgme_widget_message_photo"/);
    const backgroundMatch = block.match(/background-image:\s*url\(['\"]?([^'\")]+)['\"]?\)/i);
    const videoMatch = /tgme_widget_message_video_thumb|tgme_widget_message_video/.test(block);
    const mediaUrl = (backgroundMatch && backgroundMatch[1]) || (imageMatch && imageMatch[1]) || null;
    const photoPresent = /tgme_widget_message_photo_wrap|tgme_widget_message_photo/.test(block);
    const mediaType = videoMatch ? 'video' : (photoPresent && mediaUrl) ? 'image' : 'text';
    const media = videoMatch ? [{type:'video',thumbnail:mediaUrl,url:postId ? 'https://t.me/' + postId : platform.url}] : mediaType === 'image' ? [{type:'image',url:mediaUrl}] : [];
    if (!postId && !date && !description) return null;
    const originalTitle = description ? description.split('\n')[0].slice(0, 180) : 'منشور من قناة ' + source.name;
    const arabic = await arabicFields(originalTitle, description, source.name);
    return { sourceId:source.id, sourceName:source.name, platform:'Telegram', title:arabic.title, description:arabic.description, media, mediaType,
      publishedAt:date || null, url:postId ? 'https://t.me/' + postId : platform.url, observedAt:new Date().toISOString(), translationFailed:arabic.translationFailed };
  })).then(items => items.filter(Boolean));
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=300');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const targets = sources.sources.flatMap(source => (source.platforms || [])
    .filter(platform => platform.name === 'Telegram')
    .map(platform => ({ source, platform })));
  const results = await Promise.allSettled(targets.map(({ source, platform }) => latestFromChannel(source, platform)));
  const telegramPosts = results.flatMap(result => result.status === 'fulfilled' && result.value ? result.value : []);
  let facebook = { posts: [], checked: 0, configured: 0, failed: 0, sourceStats: [], status: 'unavailable' };
  try { facebook = await collectFacebook(); }
  catch (error) { facebook = { posts: [], checked: 0, configured: 0, failed: 1, sourceStats: [], status: 'error', message: error.message }; }
  let x = { posts: [], checked: 0, configured: 0, failed: 0, sourceStats: [], status: 'unavailable', message: 'رصد X غير مهيأ.' };
  try { x = await collectX(); }
  catch (error) { x = { posts: [], checked: 0, configured: 0, failed: 1, sourceStats: [], status: 'error', message: error.message }; }
  const posts = [...telegramPosts, ...(facebook.posts || []), ...(x.posts || [])].sort((a,b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
  return res.status(200).json({
    posts, checked: targets.length + (facebook.checked || 0) + (x.checked || 0), available: posts.length,
    failed: results.filter(result => result.status === 'rejected').length + (facebook.failed || 0) + (x.failed || 0),
    platforms: {
      Telegram: { checked: targets.length, posts: telegramPosts.length, status: 'active' },
      Facebook: { checked: facebook.checked || 0, configured: facebook.configured || 0, posts: (facebook.posts || []).length, failed: facebook.failed || 0, status: facebook.status, message: facebook.message || '', sources: facebook.sourceStats || [] },
      X: { checked: x.checked || 0, configured: x.configured || 0, posts: (x.posts || []).length, failed: x.failed || 0, status: x.status, message: x.message || '', sources: x.sourceStats || [] }
    },
    updatedAt: new Date().toISOString()
  });
};