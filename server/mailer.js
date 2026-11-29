'use strict';
/**
 * Brevo transactional e-mail (https://developers.brevo.com/reference/sendtransacemail).
 * Configuration comes ONLY from environment variables — the API key is never stored in the database
 * and never shown in the UI:
 *   BREVO_API_KEY        API key from Brevo → SMTP & API → API keys
 *   BREVO_SENDER_EMAIL   a sender (or domain) you have verified in Brevo
 *   BREVO_SENDER_NAME    display name (default "AICT-TL")
 *   BREVO_API_URL        override, used by the tests (default: Brevo's endpoint)
 */
const configured = () => !!(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL);
const sender = () => ({ name: process.env.BREVO_SENDER_NAME || 'AICT-TL', email: process.env.BREVO_SENDER_EMAIL || '' });

/** Never throws. Resolves { ok, id } or { ok:false, error } — callers log the outcome. */
async function sendMail({ to, toName, subject, html, text, tags = [], attachments }) {
  if (!configured()) return { ok: false, error: 'Brevo is not configured (set BREVO_API_KEY and BREVO_SENDER_EMAIL)' };
  try {
    const res = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: sender(), to: [{ email: to, name: toName || undefined }], subject, htmlContent: html, textContent: text, tags,
        ...(attachments?.length ? { attachment: attachments.map((a) => ({ name: a.name, content: Buffer.from(a.content).toString('base64') })) } : {}) }),
      signal: AbortSignal.timeout(12000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, id: body.messageId || '' };
    return { ok: false, error: `Brevo ${res.status}: ${body.message || body.code || 'error'}`.slice(0, 200) };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' ? 'Brevo timed out' : `Network error: ${e.message}`.slice(0, 200) };
  }
}

module.exports = { configured, sender, sendMail };
