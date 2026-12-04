const webpush = require('web-push');
const crypto = require('crypto');
const { redisCommand } = require('./_lib/push-store');

function json(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(body);
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Method not allowed' });
  }

  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!origin || !host) return json(res, 403, { error: 'مصدر الطلب غير موثوق' });
  try {
    const originUrl = new URL(origin);
    const allowedHost = String(host).split(',')[0].trim().split(':')[0].toLowerCase();
    if (originUrl.protocol !== 'https:' || originUrl.hostname.toLowerCase() !== allowedHost) {
      return json(res, 403, { error: 'يُسمح بالاختبار من منصة العين فقط' });
    }
  } catch (_) {
    return json(res, 403, { error: 'مصدر الطلب غير صالح' });
  }

  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    return json(res, 503, { error: 'إعدادات إرسال الإشعارات غير مكتملة' });
  }

  const subscription = req.body && req.body.subscription;
  if (!subscription || typeof subscription.endpoint !== 'string' ||
      !subscription.endpoint.startsWith('https://') ||
      !subscription.keys || !subscription.keys.p256dh || !subscription.keys.auth) {
    return json(res, 400, { error: 'لم نعثر على اشتراك متصفح صالح. فعّل الإشعارات أولاً.' });
  }

  try {
    const id = crypto.createHash('sha256').update(subscription.endpoint).digest('hex');
    const rateKey = 'alain:webpush:test:' + id;
    const claimed = await redisCommand('SET', rateKey, '1', 'NX', 'EX', '60');
    if (claimed !== 'OK') return json(res, 429, { error: 'أُرسل اختبار قبل قليل. انتظر دقيقة ثم أعد المحاولة.' });

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    await webpush.sendNotification(subscription, JSON.stringify({
      title: 'العين الراصدة · إشعار تجريبي',
      body: 'ممتاز! وصل إشعار الاختبار إلى جهازك بنجاح.',
      url: '/',
      tag: 'al-ain-push-test'
    }), { TTL: 300, urgency: 'normal' });
    return json(res, 200, { ok: true, message: 'تم إرسال الإشعار التجريبي إلى متصفحك.' });
  } catch (error) {
    if (error.statusCode === 404 || error.statusCode === 410) {
      return json(res, 410, { error: 'اشتراك هذا المتصفح منتهي. أعد تفعيل الإشعارات.' });
    }
    return json(res, 502, { error: 'تعذر إرسال الإشعار التجريبي', details: error.message });
  }
};
