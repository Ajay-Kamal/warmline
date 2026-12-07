// Sending. SAFETY FIRST: in test mode (the default) every email goes to YOUR test inbox,
// never to the founder. The founder's address only appears in the subject tag for context.
const nodemailer = require('nodemailer');

let transporterPromise = null;

function getTransporter() {
  if (transporterPromise) return transporterPromise;
  transporterPromise = (async () => {
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      return {
        kind: 'smtp',
        t: nodemailer.createTransport({
          host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 465), secure: (process.env.SMTP_PORT || '465') === '465',
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        })
      };
    }
    // No credentials? Use Ethereal: a free fake SMTP inbox. Nothing is delivered; you get a preview link.
    const acct = await nodemailer.createTestAccount();
    return { kind: 'ethereal', t: nodemailer.createTransport({ host: acct.smtp.host, port: acct.smtp.port, secure: acct.smtp.secure, auth: { user: acct.user, pass: acct.pass } }) };
  })();
  transporterPromise.catch(() => { transporterPromise = null; });
  return transporterPromise;
}

function mode() { return process.env.SEND_MODE === 'live' ? 'live' : 'test'; }

async function send({ founderEmail, founderName, subject, body, fromName }) {
  const { kind, t } = await getTransporter();
  const testInbox = process.env.TEST_RECIPIENT || process.env.SMTP_USER || 'test@ethereal.email';
  const live = mode() === 'live';
  const to = live ? founderEmail : testInbox;
  const info = await t.sendMail({
    from: `"${fromName || 'Cold Email Tool'}" <${process.env.SMTP_USER || 'tool@ethereal.email'}>`,
    to,
    subject: live ? subject : `[TEST → ${founderName} <${founderEmail || 'no email'}>] ${subject}`,
    text: body
  });
  return { deliveredTo: to, mode: mode(), transport: kind, messageId: info.messageId, previewUrl: nodemailer.getTestMessageUrl(info) || null };
}

module.exports = { send, mode };
