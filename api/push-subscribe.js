const crypto = require('crypto');
const { redisCommand } = require('./_lib/push-store');

function json(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(body);
}

module.exports = async (req, res) => {
  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  const enabled = Boolean(publicKey && process.env.VAPID_PRIVATE_KEY && (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) && (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN));

  if (req.method === 'GET') return json(res, 200, { enabled, publicKey: enabled ? publicKey : null });

  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return json(res, 405, { error: 'Method not allowed' });
  }
  if (!enabled) return json(res, 503, { error: 'خدمة الإشعارات الخلفية غير مهيأة بعد' });

  try {
    const body = req.body || {};
    const endpoint = body.subscription?.endpoint || body.endpoint;
    if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return json(res, 400, { error: 'اشتراك الإشعارات غير صالح' });
    const id = crypto.createHash('sha256').update(endpoint).digest('hex');

    if (req.method === 'DELETE') {
      await redisCommand('HDEL', 'alain:webpush:subscriptions', id);
      return json(res, 200, { ok: true });
    }

    const keys = body.subscription?.keys || {};
    if (!keys.p256dh || !keys.auth) return json(res, 400, { error: 'مفاتيح اشتراك الإشعارات ناقصة' });
    const watchWords = [...new Set((Array.isArray(body.watchWords) ? body.watchWords : [])
      .filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean))].slice(0, 30);
    const record = { subscription: body.subscription, watchWords, updatedAt: new Date().toISOString() };
    await redisCommand('HSET', 'alain:webpush:subscriptions', id, JSON.stringify(record));
    return json(res, 200, { ok: true });
  } catch (error) {
    return json(res, 503, { error: 'تعذر حفظ اشتراك الإشعارات', details: error.message });
  }
};