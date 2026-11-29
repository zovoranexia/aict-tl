(() => {
  'use strict';
  const VERSION = '2026-12'; // keep in step with PRIVACY_VERSION in server/db.js
  // [heading, [paragraph | { ul: [...] }]]
  const D = {
    tet: { title: 'Polítika Privasidade', ver: 'Versaun', pageTitle: 'Polítika Privasidade · AICT-TL', back: 'Fila ba website', sections: [
      ['Se mak ami', ["Asosiasaun Informasaun Komunikasaun no Teknolojia Timor-Leste (AICT-TL) — asosiasaun la-hetan lukru ho sede iha Aldeia Manu-mata, Suku Bidau Santana, Díli. Ami mak responsavel ba dadus pesoál ne'ebé ita-boot fó iha website ida-ne'e."]],
      ["Dadus saida mak ami rai", [{ ul: ["Mensajen kontaktu: naran, email, asuntu no mensajen.", "Rejistu ba akontesimentu: naran, email, telefone (opsionál), organizasaun (opsionál) no data konsentimentu.", "Rejistu seguransa: enderesu IP bainhira ema halo submisaun (atu prevene abuzu).", "Website la uza cookie rastreiu. Ami de'it rai preferénsia lian no tema iha ita-nia browser."]}]],
      ['Tanba sá ami uza', [{ ul: ["Atu hatán ita-nia mensajen.", "Atu jere rejistu ba akontesimentu, haruka email konfirmasaun no kontrola númeru partisipante.", "Atu proteje website husi abuzu."]}, "Baze: ita-nia konsentimentu. Ami la fa'an ka fahe dadus ba publisidade."]],
      ['Se mak bele haree', [{ ul: ["Ekipa AICT-TL ne'ebé autoriza (tuir knaar).", "Brevo (serviu haruka email) hetan ita-nia email no naran atu haruka email konfirmasaun rejistu.", "Google Fonts fornese letra website nian; ho ida-ne'e Google bele simu ita-nia enderesu IP bainhira pájina loke."]}]],
      ["Ba tempu hira ami rai", ["Mensajen rai to'o ami hatán no sai la presiza tan. Dadus rejistu akontesimentu rai de'it tempu ne'ebé presiza ba organizasaun akontesimentu no ba rejistu AICT-TL, depois ekipa hamoos."]],
      ['Ita-nia direitu', [{ ul: ["Hamoos rejistu ba akontesimentu rasik ho liga iha email konfirmasaun.", "Husu ba ekipa atu haree, hadi'a ka hamoos ita-nia dadus (kontaktu iha kraik).", "Hasai konsentimentu bainhira de'it."]}]],
      ['Kontaktu no mudansa', ["Pergunta kona-ba privasidade: kontaktu sede AICT-TL (Aldeia Manu-mata, Bidau Santana, Díli · +670 7725 2675 · ict.org.tl). Se polítika ne'e muda, ami sei husu ita-nia konsentimentu fali."]],
    ] },
    pt: { title: 'Política de Privacidade', ver: 'Versão', pageTitle: 'Política de Privacidade · AICT-TL', back: 'Voltar ao website', sections: [
      ['Quem somos', ['A Associação Informação Comunicação e Tecnologia de Timor-Leste (AICT-TL) é uma associação sem fins lucrativos com sede na Aldeia Manu-mata, Suco de Bidau Santana, Díli. Somos responsáveis pelos dados pessoais que fornece neste website.']],
      ['Que dados guardamos', [{ ul: ['Mensagens de contacto: nome, email, assunto e mensagem.', 'Inscrições em eventos: nome, email, telefone (opcional), organização (opcional) e data do consentimento.', 'Registos de segurança: endereço IP no momento do envio (para prevenir abusos).', 'O website não usa cookies de rastreio. Apenas guarda no seu navegador a preferência de idioma e de tema.']}]],
      ['Para que usamos', [{ ul: ['Responder à sua mensagem.', 'Gerir as inscrições em eventos, enviar o email de confirmação e controlar o número de participantes.', 'Proteger o website contra abusos.']}, 'Fundamento: o seu consentimento. Não vendemos nem partilhamos dados para publicidade.']],
      ['Quem pode ver', [{ ul: ['Equipa autorizada da AICT-TL (conforme a função).', 'A Brevo (serviço de envio de email) recebe o seu email e nome para enviar o email de confirmação da inscrição.', 'O Google Fonts fornece o tipo de letra do website; por isso a Google pode receber o seu endereço IP quando a página abre.']}]],
      ['Durante quanto tempo', ['As mensagens são guardadas até serem respondidas e deixarem de ser necessárias. Os dados de inscrição são guardados apenas o tempo necessário à organização do evento e aos registos da AICT-TL, sendo depois eliminados pela equipa.']],
      ['Os seus direitos', [{ ul: ['Cancelar a sua inscrição com a ligação do email de confirmação.', 'Pedir à equipa para consultar, corrigir ou eliminar os seus dados (contacto abaixo).', 'Retirar o consentimento a qualquer momento.']}]],
      ['Contacto e alterações', ['Questões de privacidade: contacte a sede da AICT-TL (Aldeia Manu-mata, Bidau Santana, Díli · +670 7725 2675 · ict.org.tl). Se esta política mudar, pediremos novamente o seu consentimento.']],
    ] },
    en: { title: 'Privacy Policy', ver: 'Version', pageTitle: 'Privacy Policy · AICT-TL', back: 'Back to the website', sections: [
      ['Who we are', ['The Timor-Leste Information, Communication & Technology Association (AICT-TL) is a non-profit association based at Aldeia Manu-mata, Suco Bidau Santana, Dili. We are responsible for the personal data you provide on this website.']],
      ['What we keep', [{ ul: ['Contact messages: name, e-mail, subject and message.', 'Event registrations: name, e-mail, phone (optional), organization (optional) and the date of your consent.', 'Security records: IP address when a form is submitted (to prevent abuse).', 'The website uses no tracking cookies. It only keeps your language and theme preference in your browser.']}]],
      ['Why we use it', [{ ul: ['To answer your message.', 'To manage event registrations, send the confirmation e-mail and keep track of the number of participants.', 'To protect the website from abuse.']}, 'Basis: your consent. We do not sell or share data for advertising.']],
      ['Who can see it', [{ ul: ['Authorised AICT-TL staff (by role).', 'Brevo (our e-mail delivery service) receives your e-mail and name to send the registration confirmation.', 'Google Fonts supplies the website typeface, so Google may receive your IP address when a page opens.']}]],
      ['How long we keep it', ['Messages are kept until they are answered and no longer needed. Registration data is kept only as long as needed to run the event and for AICT-TL records, and is then deleted by staff.']],
      ['Your rights', [{ ul: ['Cancel your own event registration with the link in the confirmation e-mail.', 'Ask the team to show, correct or delete your data (contact below).', 'Withdraw consent at any time.']}]],
      ['Contact and changes', ['Privacy questions: contact the AICT-TL office (Aldeia Manu-mata, Bidau Santana, Dili · +670 7725 2675 · ict.org.tl). If this policy changes, we will ask for your consent again.']],
    ] },
    id: { title: 'Kebijakan Privasi', ver: 'Versi', pageTitle: 'Kebijakan Privasi · AICT-TL', back: 'Kembali ke website', sections: [
      ['Siapa kami', ['Asosiasi Informasi, Komunikasi dan Teknologi Timor-Leste (AICT-TL) adalah asosiasi nirlaba yang berkedudukan di Aldeia Manu-mata, Suco Bidau Santana, Dili. Kami bertanggung jawab atas data pribadi yang Anda berikan di website ini.']],
      ['Data yang kami simpan', [{ ul: ['Pesan kontak: nama, email, subjek, dan pesan.', 'Pendaftaran acara: nama, email, telepon (opsional), organisasi (opsional), dan tanggal persetujuan.', 'Catatan keamanan: alamat IP saat formulir dikirim (untuk mencegah penyalahgunaan).', 'Website tidak memakai cookie pelacak. Website hanya menyimpan preferensi bahasa dan tema di browser Anda.']}]],
      ['Untuk apa kami gunakan', [{ ul: ['Menjawab pesan Anda.', 'Mengelola pendaftaran acara, mengirim email konfirmasi, dan memantau jumlah peserta.', 'Melindungi website dari penyalahgunaan.']}, 'Dasar: persetujuan Anda. Kami tidak menjual atau membagikan data untuk iklan.']],
      ['Siapa yang dapat melihat', [{ ul: ['Staf AICT-TL yang berwenang (menurut peran).', 'Brevo (layanan pengiriman email) menerima email dan nama Anda untuk mengirim konfirmasi pendaftaran.', 'Google Fonts menyediakan huruf website, sehingga Google dapat menerima alamat IP Anda saat halaman dibuka.']}]],
      ['Berapa lama disimpan', ['Pesan disimpan sampai dijawab dan tidak lagi diperlukan. Data pendaftaran disimpan hanya selama diperlukan untuk penyelenggaraan acara dan catatan AICT-TL, lalu dihapus oleh staf.']],
      ['Hak Anda', [{ ul: ['Membatalkan pendaftaran acara sendiri dengan tautan di email konfirmasi.', 'Meminta tim untuk menampilkan, memperbaiki, atau menghapus data Anda (kontak di bawah).', 'Menarik persetujuan kapan saja.']}]],
      ['Kontak dan perubahan', ['Pertanyaan privasi: hubungi kantor AICT-TL (Aldeia Manu-mata, Bidau Santana, Dili · +670 7725 2675 · ict.org.tl). Jika kebijakan ini berubah, kami akan meminta persetujuan Anda kembali.']],
    ] },
  };
  document.documentElement.classList.remove('loading'); // boot.js locks scrolling for the home-page loader; this page has none
  let lang = 'tet';
  try { const s = localStorage.getItem('lang'); if (D[s]) lang = s; } catch { /* ignore */ }
  const q = new URLSearchParams(location.search).get('lang'); if (D[q]) lang = q;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function draw() {
    const t = D[lang], doc = document.getElementById('doc');
    document.documentElement.lang = lang; document.title = t.pageTitle;
    document.querySelectorAll('#lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    document.getElementById('back').textContent = `← ${t.back}`;
    const kids = [el('h1', '', t.title), el('p', 'ver', `${t.ver} ${VERSION}`)];
    for (const [h, paras] of t.sections) {
      kids.push(el('h2', '', h));
      for (const p of paras) {
        if (typeof p === 'string') kids.push(el('p', '', p));
        else { const ul = el('ul'); for (const li of p.ul) ul.append(el('li', '', li)); kids.push(ul); }
      }
    }
    doc.replaceChildren(...kids);
  }
  document.getElementById('lang').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-lang]'); if (!b) return;
    lang = b.dataset.lang; try { localStorage.setItem('lang', lang); } catch { /* ignore */ }
    draw();
  });
  document.getElementById('yr').textContent = new Date().getFullYear();
  draw();
})();
