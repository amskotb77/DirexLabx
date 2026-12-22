// Private page: every saved form submission, newest first. Opens with LEADS_KEY (set on Vercel).
const { createHmac, timingSafeEqual } = require('node:crypto');
const { list, get } = require('@vercel/blob');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const same = (a, b) => {
  const h = (v) => createHmac('sha256', 'compare').update(String(v)).digest();
  return timingSafeEqual(h(a), h(b));
};

const shell = (body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>الطلبات — Direx Lab</title><link rel="icon" href="/favicon.ico"><style>
*{box-sizing:border-box;margin:0}body{background:#0A0A0A;color:#fff;font:16px/1.7 system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:32px 18px 60px}h1{font-size:26px;margin-bottom:22px}
article{background:#101013;border:1px solid #232329;border-radius:16px;padding:18px 20px;margin-bottom:14px}
.top{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;color:#9A9AA4;font-size:14px;margin-bottom:12px}
.tag{background:#2563EB;color:#fff;border-radius:99px;padding:1px 12px}.tag.consultation{background:#FACC15;color:#111}
.warn{color:#FCA5A5}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;direction:ltr;text-align:left;unicode-bidi:plaintext}
.btn{display:inline-flex;align-items:center;min-height:44px;padding:0 22px;border:0;border-radius:99px;background:#2563EB;color:#fff;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.wa{background:#25D366;color:#06210F;margin-top:14px}input{width:100%;min-height:48px;margin:8px 0 14px;padding:0 16px;border-radius:12px;border:1px solid #33333b;background:#101013;color:#fff;font:inherit;direction:ltr}
.muted{color:#9A9AA4}:focus-visible{outline:2px solid #3B82F6;outline-offset:3px}</style></head><body><main>${body}</main></body></html>`;

function whatsapp(message) {
  const m = /^(?:WhatsApp|Phone): *(.+)$/m.exec(message);
  let n = m ? m[1].replace(/\D/g, '').replace(/^00/, '') : '';
  if (/^01\d{9}$/.test(n)) n = '2' + n;
  return n.length >= 10 && n.length <= 15 ? n : '';
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const key = process.env.LEADS_KEY;
  if (!key) return res.status(500).send(shell('<h1>الصفحة مش متظبطة</h1>'));
  const pass = createHmac('sha256', key).update('leads-session').digest('hex');

  let wrong = false;
  if (req.method === 'POST') {
    if (same((req.body && req.body.key) || '', key)) {
      res.setHeader('Set-Cookie', `leads=${pass}; Path=/; Max-Age=7776000; HttpOnly; Secure; SameSite=Strict`);
      res.setHeader('Location', '/leads');
      return res.status(303).end();
    }
    wrong = true;
  }
  if (!same((req.cookies && req.cookies.leads) || '', pass)) {
    return res.status(401).send(shell(`<h1>طلبات Direx Lab</h1><form method="post" action="/leads">
<label for="key">كلمة السر</label><input id="key" name="key" type="password" autocomplete="current-password" required autofocus>
${wrong ? '<p class="warn" role="alert">كلمة السر غلط.</p>' : ''}<button class="btn">دخول</button></form>`));
  }

  try {
    const cursor = typeof req.query.after === 'string' ? req.query.after : undefined;
    const page = await list({ prefix: 'leads/', limit: 40, cursor });
    const leads = await Promise.all(page.blobs.map(async (b) => {
      try {
        const file = await get(b.pathname, { access: 'private' });
        return JSON.parse(await new Response(file.stream).text());
      } catch (err) {
        console.error('read failed:', b.pathname, err.message);
        return { at: Date.parse(b.uploadedAt), type: '', message: 'الطلب ده محفوظ بس ما فتحش. اعمل تحديث للصفحة.', notified: true };
      }
    }));
    const when = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });
    const cards = leads.map((l) => {
      const n = whatsapp(l.message);
      return `<article><div class="top"><span class="tag ${l.type === 'consultation' ? 'consultation' : ''}">${l.type === 'consultation' ? 'استشارة' : 'طلب شغل'}</span><time>${esc(when.format(l.at))}</time>${l.notified ? '' : '<span class="warn">الإشعار ما وصلش لموبايلك</span>'}${l.inSheet === false ? '<span class="warn">ما نزلش في الشيت</span>' : ''}</div><pre>${esc(l.message)}</pre>${n ? `<a class="btn wa" href="https://wa.me/${n}" target="_blank" rel="noreferrer">كلمه واتساب</a>` : ''}</article>`;
    }).join('');
    return res.status(200).send(shell(`<h1>الطلبات</h1>${cards || '<p class="muted">لسه مفيش طلبات. أي طلب جديد هيظهر هنا.</p>'}${page.hasMore ? `<a class="btn" href="/leads?after=${encodeURIComponent(page.cursor)}">الطلبات الأقدم</a>` : ''}`));
  } catch (err) {
    console.error('leads page failed:', err.message);
    return res.status(502).send(shell('<h1>الطلبات ما فتحتش</h1><p class="muted">الطلبات محفوظة. جرب تاني بعد دقيقة.</p>'));
  }
};
