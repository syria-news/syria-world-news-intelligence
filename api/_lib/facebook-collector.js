const { arabicFields } = require('./arabic-translation');
const directory = require('../../data/sources.json');
const DAY = 86400000;

function pageTarget(source, platform) {
  // Only explicitly classified Pages are queried. Personal profiles are never
  // treated as Page endpoints just because a Facebook URL exists.
  if (platform.facebookType !== 'page') return null;
  const pageId = String(platform.facebookPageId || '').trim();
  if (!pageId) return null;
  return pageId;
}

async function collectFacebook() {
  const facebookPlatforms = directory.sources.flatMap(source =>
    (source.platforms || []).filter(p => p.name === 'Facebook').map(platform => ({ source, platform }))
  );
  const token = process.env.FACEBOOK_ACCESS_TOKEN;
  const version = (process.env.FACEBOOK_GRAPH_API_VERSION || 'v27.0').replace(/^v?/, 'v');
  const eligible = facebookPlatforms.map(item => ({ ...item, pageId: pageTarget(item.source, item.platform) }));
  const configured = eligible.filter(item => item.pageId);
  const sourceStats = eligible.map(item => ({
    sourceId: item.source.id,
    sourceName: item.source.name,
    status: item.pageId ? (token ? 'ready-to-check' : 'missing-token') : 'link-only',
    latestAt: null,
    count: 0
  }));

  if (!token || !configured.length) {
    return {
      posts: [], checked: facebookPlatforms.length, configured: configured.length,
      failed: 0, sourceStats,
      status: !token ? 'missing-token' : 'no-page-config',
      message: !token
        ? 'يلزم ضبط FACEBOOK_ACCESS_TOKEN في إعدادات Vercel.'
        : 'لا توجد صفحات Facebook مصنفة ومهيأة بمعرّف صفحة بعد.'
    };
  }

  const results = await Promise.allSettled(configured.map(async target => {
    const url = new URL('https://graph.facebook.com/' + version + '/' + encodeURIComponent(target.pageId) + '/posts');
    url.searchParams.set('fields', 'id,message,created_time,permalink_url,full_picture,attachments{media_type,media,url}');
    url.searchParams.set('limit', '25');
    url.searchParams.set('access_token', token);
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.error) {
      const error = new Error('Facebook Graph API error ' + (body.error?.code || response.status));
      error.code = body.error?.code || response.status;
      throw error;
    }
    const cutoff = Date.now() - 7 * DAY;
    const posts = [];
    for (const item of body.data || []) {
      const published = new Date(item.created_time || '').getTime();
      if (!Number.isFinite(published) || published < cutoff || published > Date.now() + 300000) continue;
      const description = String(item.message || '').trim().slice(0, 1400);
      const title = (description.split(/\n+/)[0] || 'منشور جديد من ' + target.source.name).slice(0, 180);
      const arabic = await arabicFields(title, description, target.source.name);
      const attachment = item.attachments?.data?.[0];
      const mediaUrl = attachment?.media?.image?.src || item.full_picture || null;
      const mediaType = attachment?.media_type === 'video' ? 'video' : mediaUrl ? 'image' : 'text';
      posts.push({
        sourceId: target.source.id, sourceName: target.source.name, platform: 'Facebook',
        title: arabic.title, description: arabic.description,
        media: mediaUrl ? [{ type: mediaType, url: mediaUrl }] : [],
        mediaType, publishedAt: item.created_time, url: item.permalink_url || target.platform.url,
        observedAt: new Date().toISOString(), translationFailed: arabic.translationFailed,
        collectionMethod: 'facebook-graph-api'
      });
    }
    return { sourceId: target.source.id, posts };
  }));

  const posts = [];
  let failed = 0;
  for (let i = 0; i < results.length; i++) {
    const result = results[i], target = configured[i];
    const stat = sourceStats.find(s => s.sourceId === target.source.id);
    if (result.status === 'rejected') {
      failed++;
      if (stat) stat.status = result.reason?.code === 200 ? 'permission-denied' : 'request-failed';
      continue;
    }
    posts.push(...result.value.posts);
    if (stat) {
      stat.count = result.value.posts.length;
      stat.latestAt = result.value.posts[0]?.publishedAt || null;
      stat.status = stat.count ? 'active' : 'no-recent-items';
    }
  }
  return {
    posts: posts.sort((a,b) => new Date(b.publishedAt) - new Date(a.publishedAt)),
    checked: facebookPlatforms.length, configured: configured.length, failed, sourceStats,
    status: failed ? 'partial' : 'active',
    message: 'يُجمع محتوى الصفحات المصنفة فقط عبر Facebook Graph API؛ الحسابات الشخصية تبقى روابط فقط.'
  };
}

module.exports = { collectFacebook };
