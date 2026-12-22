// Receives a form submission. Two things happen, and neither waits for the other:
//   1. it is saved in the private "direxlab-leads" store (shown at www.direxlab.com/leads)
//   2. it goes to the owner's phone through ntfy.sh (topic name: NTFY_TOPIC on Vercel)
// The visitor is told it arrived when at least one of them worked.
const { randomBytes } = require('node:crypto');
const { put } = require('@vercel/blob');

const TYPE = 'application';

const save = (path, lead) => put(path, JSON.stringify(lead), {
  access: 'private',
  contentType: 'application/json',
  allowOverwrite: true,
  abortSignal: AbortSignal.timeout(6000),
});

async function twice(what, run) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try { await run(); return true; } catch (err) { console.error(`${what} failed (try ${attempt}):`, err.message); }
  }
  return false;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });

  let sameSite = false;
  try { sameSite = new URL(req.headers.origin).host === req.headers.host; } catch (e) {}
  if (!sameSite) return res.status(403).json({ ok: false });

  const { title, message } = req.body || {};
  if (typeof title !== 'string' || typeof message !== 'string' || !message.trim() || message.length > 20000) {
    return res.status(400).json({ ok: false });
  }

  const now = Date.now();
  const lead = { at: now, type: TYPE, title: title.slice(0, 200), message, notified: true };
  // Counting down from a far date makes the newest submission sort first.
  const path = `leads/${9999999999999 - now}-${randomBytes(6).toString('hex')}.json`;
  const query = new URLSearchParams({ title: lead.title, priority: 'high', tags: 'tada' });

  const [saved, notified] = await Promise.all([
    twice('save', () => save(path, lead)),
    twice('notify', async () => {
      const r = await fetch(`https://ntfy.sh/${process.env.NTFY_TOPIC}?${query}`, {
        method: 'POST',
        body: message,
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) throw new Error(`ntfy ${r.status}`);
    }),
  ]);

  // Mark it, so the leads page points out the ones that never reached the phone.
  if (saved && !notified) await save(path, { ...lead, notified: false }).catch(() => {});

  const ok = saved || notified;
  return res.status(ok ? 200 : 502).json({ ok });
};
