// Sends a form submission to the owner's phone through ntfy.sh.
// It runs on the server because ntfy.sh stopped accepting messages sent straight
// from web pages (Dec 2026). The topic name lives in the NTFY_TOPIC setting on Vercel.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });

  let sameSite = false;
  try { sameSite = new URL(req.headers.origin).host === req.headers.host; } catch (e) {}
  if (!sameSite) return res.status(403).json({ ok: false });

  const { title, message } = req.body || {};
  if (typeof title !== 'string' || typeof message !== 'string' || !message.trim() || message.length > 20000) {
    return res.status(400).json({ ok: false });
  }

  const query = new URLSearchParams({ title: title.slice(0, 200), priority: 'high', tags: 'tada' });
  // Two tries, so one hiccup at ntfy.sh doesn't lose the notification.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetch(`https://ntfy.sh/${process.env.NTFY_TOPIC}?${query}`, {
        method: 'POST',
        body: message,
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) throw new Error(`ntfy ${r.status} ${(await r.text()).slice(0, 200)}`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error(`notify failed (try ${attempt}):`, err.message);
    }
  }
  return res.status(502).json({ ok: false });
};
