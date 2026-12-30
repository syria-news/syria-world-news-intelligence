const { arabicFields } = require('./arabic-translation');
const directory = require('../../data/sources.json');
const DAY = 86400000, WINDOW = 3 * DAY, MAX_PER_SOURCE = 5;

function pageTarget(platform) {
  // A Facebook URL is queried only after the source is explicitly verified as a Page.
  // Personal profiles are never treated as Page endpoints.
  if (platform.facebookType !== 'page') return null;
  const pageId = String(platform.facebookPageId || '').trim();
  if (pageId) return { value: pageId, isId: true };
  try {
    const url = new URL(platform.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const username = parts[0] === 'pages' ? parts[1] : parts[0];
    if (!username || ['share', 'watch', 'groups', 'events'].includes(username.toLowerCase())) return null;
    return { value: username, isId: false };
  } catch {
    return null;
  }
}

async function graphGet(path, token, version) {
  const url = new URL('https://graph.facebook.com/' + version + '/' + path);
  url.searchParams.set('access_token', token);
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) {
    const error = new Error('Facebook Graph API error ' + (body.error?.code || response.status));
    error.code = body.error?.code || response.status;
    error.message = body.error?.message || error.message;
    throw error;
  }
  return body;
}

async function collectFacebook() {
  const facebookPlatforms = directory.sources.flatMap(source =>
    (source.platforms || []).filter(p => p.name === 'Facebook').map(platform => ({ source, platform }))
  );
  const token = process.env.FACEBOOK_ACCESS_TOKEN;
  const version = (process.env.FACEBOOK_GRAPH_API_VERSION || 'v27.0').replace(/^v?/, 'v');
  const eligible = facebookPlatforms.map(item => ({ ...item, target: pageTarget(item.platform) }));
  const configured = eligible.filter(item => item.target);
  const sourceStats = eligible.map(item => ({
    sourceId: item.source.id,
    sourceName: item.source.name,
    status: item.platform.facebookType === 'profile' ? 'personal-profile-not-supported' :
      item.platform.facebookType === 'page' ? (item.target ? (token ? 'ready-to-check' : 'missing-token') : 'page-identifier-unresolved') :
      'needs-page-type-confirmation',
    latestAt: null,
    count: 0
  }));

  if (!token || !configured.length) {
    return {
      posts: [], checked: facebookPlatforms.length, configured: configured.length,
      failed: 0, sourceStats,
      status: !token ? 'missing-token' : 'no-page-config',
      message: !token
        ? 'يلزم رمز وصول من تطبيق Meta مع صلاحية قراءة الصفحات العامة المعتمدة.'
        : 'لا توجد صفحات Facebook مؤكدة ومهيأة بعد. الحسابات الشخصية تحتاج تفويض أصحابها ولا تُقرأ كصفحات عامة.'
    };
  }

  const results = await Promise.allSettled(configured.map(async target => {
    // Page usernames are resolved automatically; the operator does not need to look up Page IDs.
    const page = target.target.isId
      ? { id: target.target.value }
      : await graphGet(encodeURIComponent(target.target.value) + '?fields=id,name', token, version);
    if (!page.id) throw new Error('تعذر تحديد معرّف صفحة Facebook');
    const body = await graphGet(encodeURIComponent(page.id) + '/posts?fields=id,message,created_time,permalink_url,full_picture,attachments{media_type,media,url}&limit=25', token, version);
    const cutoff = Date.now() - WINDOW;
    const posts = [];
    for (const item of body.data || []) {
      const published = new Date(item.created_time || '').getTime();
      if (!Number.isFinite(published) || published < cutoff || published > Date.now() + 300000) continue;
      const description = String(item.message || '').trim().slice(0, 1400);
      const title = (description.split(/\\n+/)[0] || 'منشور جديد من ' + target.source.name).slice(0, 180);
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
    return { sourceId: target.source.id, posts: posts.sort((a,b) => new Date(b.publishedAt) - new Date(a.publishedAt)).slice(0, MAX_PER_SOURCE) };
  }));

  const posts = [];
  let failed = 0;
  for (let i = 0; i < results.length; i++) {
    const result = results[i], target = configured[i];
    const stat = sourceStats.find(s => s.sourceId === target.source.id);
    if (result.status === 'rejected') {
      failed++;
      if (stat) {
        stat.status = result.reason?.code === 200 ? 'permission-denied' :
          result.reason?.code === 190 ? 'invalid-token' : 'request-failed';
        stat.error = String(result.reason?.message || result.reason?.code || 'unknown').slice(0, 220);
      }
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
    message: 'يُجمع محتوى صفحات Facebook المؤكدة عبر Graph API؛ الحسابات الشخصية لا تُقرأ دون تفويض أصحابها.'
  };
}

module.exports = { collectFacebook };
