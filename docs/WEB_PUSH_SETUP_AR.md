# إعداد إشعارات Web Push لمنصة العين

هذه الميزة لا تُفعّل تلقائياً بمجرد نشر الكود. يلزم إعداد خدمة تخزين ومفاتيح إرسال آمنة قبل أن يبدأ إرسال الإشعارات.

## 1) إعداد قاعدة التخزين
أنشئ قاعدة Redis مجانية/مناسبة عبر Upstash، ثم خذ:
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`

يمكن استخدام أسماء متغيرات Vercel البديلة `KV_REST_API_URL` و`KV_REST_API_TOKEN` إذا كانت متوفرة من تكامل Vercel KV.

## 2) إنشاء مفاتيح VAPID
من بيئة موثوقة شغّل:
```bash
npx web-push generate-vapid-keys
```
احتفظ بالمفتاح الخاص سراً ولا تضعه في GitHub أو في ملفات المشروع. ستحتاج المفتاحين:
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`

واضبط `VAPID_SUBJECT` إلى عنوان تواصل تملكه بصيغة `mailto:you@example.com`.

## 3) متغيرات Vercel
أضف المتغيرات التالية إلى مشروع `al-ain-public` في بيئة Preview للفرع `feature/web-push-alerts`:
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY` (Encrypted/Sensitive)
- `VAPID_SUBJECT`
- `CRON_SECRET` (قيمة عشوائية طويلة، Encrypted/Sensitive)
- `AL_AIN_BASE_URL` (رابط معاينة الفرع)

لا ترسل أي قيمة سرية في المحادثة أو تضعها في ملفات المستودع.

## 4) سر GitHub Actions
في المستودع افتح Settings → Secrets and variables → Actions → New repository secret، وأنشئ سراً اسمه `CRON_SECRET` بالقيمة نفسها تماماً التي وضعتها في Vercel.

يعمل ملف `.github/workflows/background-push-alerts.yml` كل خمس دقائق، ويمكن تشغيله يدوياً للاختبار.

## 5) الاختبار
1. انشر معاينة الفرع بعد ضبط متغيرات Vercel.
2. افتح قسم «التنبيهات» واسمح بإشعارات المتصفح.
3. تحقق من أن الاشتراك تم تسجيله عبر `GET /api/push-subscribe` (يعرض حالة التهيئة فقط ولا يعرض الأسرار).
4. شغّل GitHub Actions يدوياً، وتحقق من نتيجة الإرسال.
5. أغلق تبويب العين وانتظر تنبيهاً اختبارياً مناسباً قبل اعتبار الميزة جاهزة.

## ملاحظات
- الإرسال يعتمد على دورة فحص كل خمس دقائق وقد يتأخر تشغيل GitHub Actions قليلاً.
- لا يُرسل النظام المواد الأقدم من 45 دقيقة، ويمنع تكرار الخبر لكل جهاز.
- كلمات المتابعة تُحفظ لكل اشتراك جهاز في Redis.
- لا ترسل المنصة إشعاراً عن كل خبر عادي؛ القواعد الحالية للعاجل، والتطور المهم في سوريا، والكلمات التي يحددها المستخدم.
- إعدادات الأجهزة والاشتراكات خاصة بكل متصفح/جهاز، ويلزم تفعيلها مرة واحدة على كل جهاز.
