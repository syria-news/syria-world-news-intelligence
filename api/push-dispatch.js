const webpush = require('web-push');
const crypto = require('crypto');
const { redisCommand } = require('./_lib/push-store');

function json(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(body);
}

function authorized(req) {
  const expected = process.env.CRON_SECRET;
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function matches(article, watchWords) {
  const text = [article.title, article.description, article.source].join(' ').toLocaleLowerCase('ar');
  if (article.importance === 'عاجل') return 'خبر عاجل';
  if (article.importance === 'مهم' && article.country === 'syria') return 'تطور مهم في سوريا';
  const word = watchWords.find(value => text.includes(value.toLocaleLowerCase('ar')));
  return word ? 'كلمة تتابعها: ' + word : '';
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  if (!authorized(req)) return json(res, 401, { error: 'Unauthorized' });

  const required = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
  if (required.some(key => !process.env[key])) return json(res, 503, { error: 'VAPID configuration is incomplete' });

  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const baseUrl = process.env.AL_AIN_BASE_URL || (protocol + '://' + host);
    const newsResponse = await fetch(baseUrl + '/api/news', { headers: { 'User-Agent': 'Al-Ain-Push-Dispatcher/1.0' } });
    if (!newsResponse.ok) throw new Error('News feed request failed: ' + newsResponse.status);
    const news = await newsResponse.json();
    const articles = Array.isArray(news.articles) ? news.articles : [];
    const flat = await redisCommand('HGETALL', 'alain:webpush:subscriptions');
    const subscriptions = [];
    if (Array.isArray(flat)) {
      for (let i = 0; i < flat.length; i += 2) {
        try { subscriptions.push({ id: flat[i], record: JSON.parse(flat[i + 1]) }); } catch (_) {}
      }
    }

    let sent = 0, removed = 0, failed = 0;
    const now = Date.now();
    for (const entry of subscriptions) {
      const sub = entry.record.subscription;
      const words = Array.isArray(entry.record.watchWords) ? entry.record.watchWords : [];
      const candidates = articles.filter(article => {
        const published = new Date(article.publishedAt || '').getTime();
        return Number.isFinite(published) && published <= now + 5 * 60 * 1000 && now - published <= 45 * 60 * 1000 && matches(article, words);
      }).sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt)).slice(0, 3);

      for (const article of candidates) {
        const articleId = article.id || article.url || article.title;
        const dedupe = 'alain:webpush:sent:' + entry.id + ':' + crypto.createHash('sha256').update(String(articleId)).digest('hex');
        const claimed = await redisCommand('SET', dedupe, '1', 'NX', 'EX', '172800');
        if (claimed !== 'OK') continue;
        const reason = matches(article, words);
        const payload = JSON.stringify({
          title: 'العين الراصدة · ' + reason,
          body: article.title || 'تطور إخباري جديد',
          url: article.url || '/',
          tag: String(articleId).slice(0, 120)
        });
        try {
          await webpush.sendNotification(sub, payload, { TTL: 3600, urgency: article.importance === 'عاجل' ? 'high' : 'normal' });
          sent++;
        } catch (error) {
          failed++;
          await redisCommand('DEL', dedupe);
          if (error.statusCode === 404 || error.statusCode === 410) {
            await redisCommand('HDEL', 'alain:webpush:subscriptions', entry.id);
            removed++;
            break;
          }
        }
      }
    }
    return json(res, 200, { ok: true, subscriptions: subscriptions.length, sent, removed, failed, checkedArticles: articles.length, checkedAt: new Date().toISOString() });
  } catch (error) {
    return json(res, 502, { error: 'Push dispatch failed', details: error.message });
  }
};