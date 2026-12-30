const directory = require('../../data/sources.json');
const { arabicFields } = require('./arabic-translation');
const DAY = 86400000, WINDOW = 3 * DAY, MAX_PER_SOURCE = 5;

function handleFromUrl(value = '') {
  try {
    const url = new URL(value);
    if (!/(^|\.)x\.com$/i.test(url.hostname)) return '';
    return url.pathname.split('/').filter(Boolean)[0] || '';
  } catch { return ''; }
}

async function collectX() {
  const token = process.env.X_BEARER_TOKEN || process.env.X_API_BEARER_TOKEN;
  const targets = directory.sources
    .filter(source => ['ناشطون وصحفيون سوريون', 'أعضاء مجلس الشعب'].includes(source.group))
    .flatMap(source => (source.platforms || [])
      .filter(platform => platform.name === 'X')
      .map(platform => ({ source, platform, username: platform.xUsername || handleFromUrl(platform.url) })))
    .filter(item => item.username);
  const sourceStats = targets.map(item => ({
    sourceId: item.source.id, sourceName: item.source.name, username: item.username,
    status: token ? 'ready-to-check' : 'missing-token', count: 0, latestAt: null
  }));
  if (!token || !targets.length) return {
    posts: [], checked: targets.length, configured: 0, failed: 0, sourceStats,
    status: !token ? 'missing-token' : 'no-targets',
    message: !token ? 'يلزم X_BEARER_TOKEN لتشغيل الرصد الآلي لحسابات X.' : 'لا توجد حسابات X مهيأة.'
  };

  // One recent-search request covers the monitored accounts, limiting API calls and cost.
  const handles = [...new Set(targets.map(item => item.username.toLowerCase()))];
  const query = '(' + handles.map(handle => 'from:' + handle).join(' OR ') + ') -is:retweet';
  const url = new URL('https://api.x.com/2/tweets/search/recent');
  url.searchParams.set('query', query);
  url.searchParams.set('max_results', '100');
  url.searchParams.set('tweet.fields', 'created_at,author_id,attachments,lang');
  url.searchParams.set('expansions', 'author_id,attachments.media_keys');
  url.searchParams.set('user.fields', 'id,name,username');
  url.searchParams.set('media.fields', 'media_key,type,url,preview_image_url');
  try {
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'AlAynNewsMonitor/1.0' },
      signal: AbortSignal.timeout(12000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.errors?.length && !body.data?.length) {
      const error = new Error(body.detail || body.title || body.errors?.[0]?.message || 'X API request failed (' + response.status + ')');
      error.code = response.status;
      throw error;
    }
    const userById = new Map((body.includes?.users || []).map(user => [user.id, user]));
    const mediaByKey = new Map((body.includes?.media || []).map(media => [media.media_key, media]));
    const targetByHandle = new Map(targets.map(item => [item.username.toLowerCase(), item]));
    const posts = [];
    const now = Date.now(), cutoff = now - WINDOW;
    for (const item of body.data || []) {
      const user = userById.get(item.author_id);
      const username = String(user?.username || '').toLowerCase();
      const target = targetByHandle.get(username);
      const published = new Date(item.created_at || '').getTime();
      if (!target || !Number.isFinite(published) || published < cutoff || published > now + 300000) continue;
      const description = String(item.text || '').trim().slice(0, 1400);
      if (!description) continue;
      const title = (description.split(/\n+/)[0] || 'منشور جديد من ' + target.source.name).slice(0, 180);
      const arabic = await arabicFields(title, description, target.source.name);
      const media = (item.attachments?.media_keys || []).map(key => mediaByKey.get(key)).filter(Boolean).map(asset => ({
        type: asset.type === 'video' || asset.type === 'animated_gif' ? 'video' : 'image',
        url: asset.url || asset.preview_image_url || null,
        thumbnail: asset.preview_image_url || null
      })).filter(asset => asset.url || asset.thumbnail);
      const postUrl = 'https://x.com/' + username + '/status/' + item.id;
      posts.push({
        sourceId: target.source.id, sourceName: target.source.name, platform: 'X',
        title: arabic.title, description: arabic.description, media,
        mediaType: media.some(asset => asset.type === 'video') ? 'video' : media.length ? 'image' : 'text',
        publishedAt: item.created_at, url: postUrl, observedAt: new Date().toISOString(),
        translationFailed: arabic.translationFailed, authorUsername: username,
        collectionMethod: 'x-api-recent-search'
      });
      const stat = sourceStats.find(entry => entry.sourceId === target.source.id);
      if (stat) { stat.count++; stat.latestAt = !stat.latestAt || published > new Date(stat.latestAt).getTime() ? item.created_at : stat.latestAt; stat.status = 'active'; }
    }
    const limitedPosts = [];
    const perSource = new Map();
    for (const post of posts.sort((a,b) => new Date(b.publishedAt) - new Date(a.publishedAt))) {
      const count = perSource.get(post.sourceId) || 0;
      if (count >= MAX_PER_SOURCE) continue;
      perSource.set(post.sourceId, count + 1);
      limitedPosts.push(post);
    }
    for (const stat of sourceStats) {
      const own = limitedPosts.filter(post => post.sourceId === stat.sourceId);
      stat.count = own.length;
      stat.latestAt = own[0]?.publishedAt || null;
      stat.status = own.length ? 'active' : 'no-recent-items';
    }
    return {
      posts: limitedPosts,
      checked: targets.length, configured: targets.length, failed: 0, sourceStats,
      status: 'active', message: 'تم فحص الحسابات وجمع حتى 5 منشورات لكل حساب خلال آخر 72 ساعة عبر X API.'
    };
  } catch (error) {
    for (const stat of sourceStats) { stat.status = error.code === 401 || error.code === 403 ? 'permission-denied' : 'request-failed'; stat.error = String(error.message || error).slice(0, 220); }
    return {
      posts: [], checked: targets.length, configured: targets.length, failed: 1, sourceStats,
      status: 'error', message: String(error.message || error).slice(0, 220)
    };
  }
}

module.exports = { collectX };
