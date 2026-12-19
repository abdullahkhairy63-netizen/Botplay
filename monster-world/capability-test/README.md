# اختبار قدرات المنصة (Phase 2) — Cloudflare Workers + D1

الهدف: نثبت بالتجربة إن المنصة تقدر تعمل اللي اللعبة محتاجاه قبل ما نكتب أي كود لعب.
الاختبار بيمسّ جداول test_* بس، ومالوش علاقة بأي مشروع تاني.

## الخطوات (من Termux أو أي جهاز فيه Node)
1. `npm i -g wrangler` ثم `wrangler login`
2. `wrangler d1 create monster-world-test` ← انسخ الـ database_id وحطه في wrangler.toml
3. `wrangler d1 execute monster-world-test --remote --file=schema_test.sql`
4. `wrangler secret put BOT_TOKEN`   (توكن البوت — يتحفظ كـ secret ومش بيظهر في الكود)
5. `wrangler secret put TEST_KEY`    (أي كلمة سر طويلة من عندك)
6. `wrangler deploy`

## تشغيل الاختبارات (استبدل الرابط والمفتاح)
```
H="x-test-key: YOUR_TEST_KEY"; U="https://monster-world-captest.YOURNAME.workers.dev"
curl -H "$H" $U/auth-selftest     # لازم PASS: true
curl -H "$H" $U/race              # لازم race.PASS و idempotency.PASS = true
curl -H "$H" $U/latency           # ابعتلي الأرقام
# استنى دقيقتين ثم:
curl -H "$H" $U/cron-status       # لازم PASS: true
```
ابعتلي ناتج كل أمر وأنا أحلّله وأقرر B1 ولا نغير المنصة. ممنوع تنشر TEST_KEY أو BOT_TOKEN.

## اللي بيثبته كل اختبار
- auth-selftest: التحقق من initData بالـ HMAC (صحيح/معدّل/قديم)
- race: 50 عملية صرف متوازية من رصيد 100 → لازم 10 تنجح بالظبط والرصيد 0 ومفيش رصيد سالب
- idempotency: نفس المفتاح 20 مرة → خصم واحد بس
- latency: زمن عملية كتابة واحدة (batch)
- cron: إن المهام المجدولة شغالة
