const Parser = require('rss-parser');
const directory = require('../data/sources.json');
const { arabicFields } = require('./_lib/arabic-translation');
const parser = new Parser({ timeout: 7000, headers: { 'User-Agent': 'Mozilla/5.0 AlAynMonitor/1.0' } });
const DAY = 86400000, MAX_AGE_DAYS = 7;
function clean(v = '') { return String(v).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim(); }
function normalize(v = '') { return String(v).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ''); }
function hostOf(source) {
  for (const p of source.platforms || []) {
    if (['Telegram', 'X', 'Facebook', 'Instagram', 'YouTube', 'TikTok', 'WhatsApp', 'ملف العضو'].includes(p.name)) continue;
    try { return new URL(p.url).hostname.replace(/^www\./, ''); } catch {}
  }
  return '';
}
function publisherFromTitle(title) { const parts = String(title || '').split(' - '); return parts.length > 1 ? parts.pop().trim() : ''; }
const ALIASES = {
  'sana':['سانا','وكالة سانا','sana'], 'central-bank':['مصرف سورية المركزي','مصرف سوريا المركزي','مصرف سورية','central bank of syria'],
  'spc':['الشركة السورية للبترول','الشركة السورية للنفط','spc'], 'syrian-tv':['قناة السورية','syrian tv'],
  'alikhbariah-syria':['الإخبارية السورية','alikhbariah syria'], 'syria-tv':['تلفزيون سوريا','syria tv'],
  'enab-baladi':['عنب بلدي','enab baladi'], 'ultra-syria':['ألترا سوريا','ultra syria'],
  'reuters':['رويترز','reuters'], 'ap':['أسوشيتد برس','associated press','ap news'], 'afp':['فرانس برس','وكالة فرانس برس','afp'],
  'guardian':['الغارديان','the guardian'], 'bbc':['بي بي سي','bbc news'], 'dw':['دويتشه فيله','deutsche welle'],
  'france24':['فرانس 24','france 24'], 'aljazeera-arabic':['الجزيرة','al jazeera'], 'alarabiya':['العربية','alarabiya'],
  'alhadath':['الحدث','al hadath'], 'almashhad':['المشهد','almashhad'], 'skynewsarabia':['سكاي نيوز عربية','sky news arabia'],
  'aawsat':['الشرق الأوسط','asharq al-awsat'], 'almodon':['المدن','almodon'], 'alaraby-newspaper':['العربي الجديد','alaraby aljadeed']
};
function matches(source, item) {
  const publisher = normalize(item.source?.name || item.creator || publisherFromTitle(item.title));
  const aliases = (ALIASES[source.id] || [source.name]).map(normalize);
  if (publisher && aliases.some(alias => alias && (publisher === alias || publisher.includes(alias)))) return true;
  const host = hostOf(source);
  if (host) { try { const h = new URL(item.link || '').hostname.replace(/^www\./, ''); if (h !== 'news.google.com' && (h === host || h.endsWith('.' + host))) return true; } catch {} }
  return false;
}
function validRecent(item) {
  const value = item.isoDate || item.pubDate;
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp <= Date.now() + 300000 && Date.now() - timestamp <= MAX_AGE_DAYS * DAY;
}
function stripPublisherSuffix(title, publisher) {
  const text = String(title || '').trim(), i = text.lastIndexOf(' - ');
  return i >= 0 && (!publisher || normalize(text.slice(i + 3)) === normalize(publisher)) ? text.slice(0, i).trim() : text;
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const groups = [...new Set(directory.sources.map(s => s.group))];
  const searchJobs = groups.map(async group => {
    const names = directory.sources.filter(s => s.group === group).map(s => '"' + s.name.replace(/["\\]/g, '') + '"');
    const q = '(' + names.join(' OR ') + ')';
    const url = 'https://news.google.com/rss/search?' + new URLSearchParams({ q, hl: 'ar', gl: 'TR', ceid: 'TR:ar' }).toString();
    const feed = await parser.parseURL(url);
    return { group, items: feed.items || [] };
  });

  const directTargets = directory.sources.flatMap(source => (source.platforms || [])
    .filter(p => /rss|feed/i.test(p.name || '') || /\/feed(?:\/|$)|\.rss(?:\?|$)/i.test(p.url || ''))
    .map(platform => ({ source, platform })));
  const directResults = await Promise.allSettled(directTargets.map(async target => ({
    sourceId: target.source.id,
    platformName: target.platform.name,
    items: (await parser.parseURL(target.platform.url)).items || []
  })));
  const directBySource = new Map();
  for (const result of directResults) {
    if (result.status !== 'fulfilled') continue;
    const key = result.value.sourceId;
    directBySource.set(key, [...(directBySource.get(key) || []), ...result.value.items]);
  }

  const searchResults = await Promise.allSettled(searchJobs);
  const feeds = searchResults.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  const posts = [], sourceStats = [];
  for (const source of directory.sources) {
    const found = [];
    for (const feed of feeds) {
      if (feed.group !== source.group) continue;
      for (const item of feed.items) {
        if (validRecent(item) && matches(source, item) && !/^author:/i.test(clean(item.title || '')))
          found.push({ ...item, _collectionMethod: 'publisher-search' });
      }
    }
    for (const item of directBySource.get(source.id) || []) {
      if (validRecent(item) && !/^author:/i.test(clean(item.title || '')))
        found.push({ ...item, _collectionMethod: 'direct-rss' });
    }
    const unique = new Map();
    for (const item of found) {
      const key = item.link || clean(item.title || '');
      if (!unique.has(key)) unique.set(key, item);
    }
    const merged = [...unique.values()].sort((a, b) => new Date(b.isoDate || b.pubDate) - new Date(a.isoDate || a.pubDate));
    const chosen = merged.slice(0, 5);
    const directCount = chosen.filter(item => item._collectionMethod === 'direct-rss').length;
    const latest = chosen[0]?.isoDate || chosen[0]?.pubDate || null;
    sourceStats.push({
      sourceId: source.id, sourceName: source.name, count: chosen.length, directCount,
      searchCount: chosen.length - directCount, latestAt: latest,
      status: chosen.length ? 'active' : 'no-recent-items'
    });
    for (const item of chosen) {
      const publisher = item.source?.name || item.creator || publisherFromTitle(item.title) || source.name;
      const title = stripPublisherSuffix(clean(item.title || ''), publisher);
      const description = stripPublisherSuffix(clean(item.contentSnippet || item.content || ''), publisher).slice(0, 700);
      const arabic = await arabicFields(title, description, source.name);
      posts.push({
        sourceId: source.id, sourceName: source.name, platform: 'News',
        collectionMethod: item._collectionMethod || 'publisher-search',
        title: arabic.title, description: arabic.description,
        publishedAt: item.isoDate || item.pubDate || null, url: item.link || '',
        observedAt: new Date().toISOString(), window: '7d',
        translationFailed: arabic.translationFailed
      });
    }
  }
  // Track public news coverage mentioning individual parliament members, separately from publisher matching.
  const memberSources = directory.sources.filter(source => String(source.id || '').startsWith('parliament-member-'));
  const memberMentionSearch = { checked: memberSources.length, matched: 0, failed: false, count: 0 };
  if (memberSources.length) {
    try {
      const q = memberSources.map(source => '"' + source.name.replace(/["\\\\]/g, '') + '"').join(' OR ');
      const url = 'https://news.google.com/rss/search?' + new URLSearchParams({ q, hl: 'ar', gl: 'TR', ceid: 'TR:ar' }).toString();
      const feed = await parser.parseURL(url);
      for (const source of memberSources) {
        const needle = normalize(source.name);
        const mentioned = (feed.items || []).filter(item => {
          if (!validRecent(item)) return false;
          const searchable = normalize(clean((item.title || '') + ' ' + (item.contentSnippet || item.content || '')));
          return needle && searchable.includes(needle);
        });
        const unique = new Map();
        for (const item of mentioned) if (!unique.has(item.link || clean(item.title || ''))) unique.set(item.link || clean(item.title || ''), item);
        const chosen = [...unique.values()].sort((a,b) => new Date(b.isoDate || b.pubDate) - new Date(a.isoDate || a.pubDate)).slice(0, 5);
        if (chosen.length) memberMentionSearch.matched++;
        memberMentionSearch.count += chosen.length;
        const stat = sourceStats.find(item => item.sourceId === source.id);
        if (stat) {
          stat.count += chosen.length;
          stat.searchCount += chosen.length;
          stat.mentionCount = chosen.length;
          if (chosen[0]) stat.latestAt = !stat.latestAt || new Date(chosen[0].isoDate || chosen[0].pubDate) > new Date(stat.latestAt) ? (chosen[0].isoDate || chosen[0].pubDate) : stat.latestAt;
          if (stat.count) stat.status = 'active';
        }
        for (const item of chosen) {
          const publisher = item.source?.name || item.creator || publisherFromTitle(item.title) || 'مصدر إخباري';
          const title = stripPublisherSuffix(clean(item.title || ''), publisher);
          const description = stripPublisherSuffix(clean(item.contentSnippet || item.content || ''), publisher).slice(0, 700);
          const arabic = await arabicFields(title, description, source.name);
          posts.push({
            sourceId: source.id, sourceName: source.name, platform: 'News',
            collectionMethod: 'member-name-mention',
            title: arabic.title, description: arabic.description,
            publishedAt: item.isoDate || item.pubDate || null, url: item.link || '',
            observedAt: new Date().toISOString(), window: '7d',
            translationFailed: arabic.translationFailed
          });
        }
      }
    } catch (error) {
      memberMentionSearch.failed = true;
      memberMentionSearch.error = String(error.message || error).slice(0, 180);
    }
  }
  const failedGroups = searchResults.map((result, i) => result.status === 'rejected' ? groups[i] : null).filter(Boolean);
  const failedDirectFeeds = directResults.filter(result => result.status === 'rejected').length;
  return res.status(200).json({
    posts, checked: directory.sources.length, available: posts.length,
    matchedSources: sourceStats.filter(source => source.count).length, sourceStats,
    groupsChecked: feeds.length, directFeedsChecked: directTargets.length,
    directFeedsFailed: failedDirectFeeds, failed: failedGroups.length + failedDirectFeeds,
    failedGroups, updatedAt: new Date().toISOString(),
    policy: 'آخر 5 مواد فعلية من المصدر خلال آخر 7 أيام فقط؛ الجمع المباشر عبر RSS مميز عن نتائج البحث، ولا تُعرض مواد قديمة'
  });
};
