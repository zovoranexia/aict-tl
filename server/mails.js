'use strict';
/** Transactional e-mail for the public website (event registration confirmation), in the registrant's language. */
const { sendMail, configured } = require('./mailer');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const T = {
  tet: { hi: (n) => `Bondia ${n},`, sign: 'Ho respeitu, AICT-TL', subject: (e) => `Rejistu konfirmadu — ${e}`,
    intro: (e) => `Ami simu ona ita-nia rejistu ba "${e}". Ita-nia fatin rezerva ona.`, when: 'Data no oras', where: 'Fatin', tz: 'oras Díli', button: 'Hamoos rejistu',
    cancel: "Karik la bele partisipa, favór hamoos ita-nia rejistu atu fatin ne'e bele uza ba ema seluk:", ignore: "Karik ita-boot la halo rejistu ida-ne'e, favór haluha mensajen ne'e." },
  pt: { hi: (n) => `Olá ${n},`, sign: 'Com os melhores cumprimentos, AICT-TL', subject: (e) => `Inscrição confirmada — ${e}`,
    intro: (e) => `Recebemos a sua inscrição em "${e}". O seu lugar está reservado.`, when: 'Data e hora', where: 'Local', tz: 'hora de Díli', button: 'Cancelar inscrição',
    cancel: 'Se não puder participar, cancele a inscrição para libertar o lugar:', ignore: 'Se não fez esta inscrição, ignore esta mensagem.' },
  en: { hi: (n) => `Hello ${n},`, sign: 'Kind regards, AICT-TL', subject: (e) => `Registration confirmed — ${e}`,
    intro: (e) => `We have received your registration for "${e}". Your place is reserved.`, when: 'Date and time', where: 'Venue', tz: 'Dili time', button: 'Cancel registration',
    cancel: 'If you cannot attend, please cancel your registration so the place can go to someone else:', ignore: 'If you did not make this registration, you can ignore this message.' },
  id: { hi: (n) => `Halo ${n},`, sign: 'Hormat kami, AICT-TL', subject: (e) => `Pendaftaran dikonfirmasi — ${e}`,
    intro: (e) => `Kami telah menerima pendaftaran Anda untuk "${e}". Tempat Anda sudah dipesan.`, when: 'Tanggal dan waktu', where: 'Tempat', tz: 'waktu Dili', button: 'Batalkan pendaftaran',
    cancel: 'Jika tidak dapat hadir, mohon batalkan pendaftaran agar tempat dapat dipakai orang lain:', ignore: 'Jika Anda tidak melakukan pendaftaran ini, abaikan pesan ini.' },
};

function render({ lang, name, eventTitle, when, where, cancelUrl }) {
  const t = T[lang] || T.tet;
  const rows = [[t.when, `${when} (${t.tz})`], ...(where ? [[t.where, where]] : [])];
  const html = `<!doctype html><html><body style="margin:0;background:#FBF3EA;font-family:Segoe UI,Arial,sans-serif;color:#17181F">
<div style="max-width:560px;margin:0 auto;padding:24px 16px"><div style="height:6px;background:linear-gradient(90deg,#A3182F,#E52421,#F5921E,#FFD21F);border-radius:6px 6px 0 0"></div>
<div style="background:#fff;padding:24px;border-radius:0 0 16px 16px"><h2 style="margin:0 0 12px;font-size:20px">${esc(t.hi(String(name).split(/\s+/)[0]))}</h2>
<p style="line-height:1.55">${esc(t.intro(eventTitle))}</p>
<table style="border-collapse:collapse;margin:8px 0">${rows.map(([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#5C606C">${esc(k)}</td><td style="padding:4px 0;font-weight:700">${esc(v)}</td></tr>`).join('')}</table>
<p style="color:#5C606C;font-size:13px;line-height:1.5">${esc(t.cancel)}</p>
<p><a href="${esc(cancelUrl)}" style="display:inline-block;background:#E52421;color:#fff;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:999px">${esc(t.button)}</a></p>
<p style="color:#5C606C;font-size:12px;word-break:break-all">${esc(cancelUrl)}</p>
<p style="color:#5C606C;font-size:13px;line-height:1.5">${esc(t.ignore)}</p><p style="color:#5C606C;font-size:13px">${esc(t.sign)}</p>
</div></div></body></html>`;
  const text = [t.intro(eventTitle), rows.map(([k, v]) => `${k}: ${v}`).join('\n'), `${t.cancel}\n${cancelUrl}`, t.ignore, t.sign].join('\n\n');
  return { subject: t.subject(eventTitle), html, text };
}

/** Never throws; resolves { ok } or { ok:false, error }. Does nothing (ok:false) when Brevo is not configured. */
async function sendEventConfirmation(d) {
  if (!configured()) return { ok: false, error: 'E-mail is not configured' };
  return sendMail({ to: d.to, toName: d.name, ...render(d), tags: ['event-registration'] });
}

module.exports = { sendEventConfirmation, render };
