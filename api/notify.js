// Receives a form submission. Three things happen, and none waits for another:
//   1. it is saved in the private "direxlab-leads" store (shown at www.direxlab.com/leads)
//   2. it goes to the owner's phone through ntfy.sh (topic name: NTFY_TOPIC on Vercel)
//   3. it is added to the owner's Google Sheet, which also emails it (SHEET_URL on Vercel)
// The visitor is told it arrived when at least one of them worked. The sheet takes a
// few seconds, so it finishes in the background instead of keeping the visitor waiting.
const { randomBytes } = require('node:crypto');
const { put } = require('@vercel/blob');
const { waitUntil } = require('@vercel/functions');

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

async function addToSheet(lead) {
  try {
    const r = await fetch(process.env.SHEET_URL, {
      method: 'POST',
      body: JSON.stringify(lead),
      signal: AbortSignal.timeout(25000),
    });
    // Google answers 200 even when the script fails, so check what it said.
    if ((await r.text()) !== '{"ok":true}') throw new Error(`sheet ${r.status}`);
    return true;
  } catch (err) {
    console.error('sheet failed:', err.message);
    return false;
  }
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

  const sheet = addToSheet(lead);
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

  // Mark what was missed, so the leads page can point it out.
  waitUntil(sheet.then((inSheet) => {
    if (saved && !(notified && inSheet)) return save(path, { ...lead, notified, inSheet }).catch(() => {});
  }));

  const ok = saved || notified || (await sheet);
  return res.status(ok ? 200 : 502).json({ ok });
};
