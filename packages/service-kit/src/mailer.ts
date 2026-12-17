import nodemailer from 'nodemailer';

/**
 * IEmailGW: the university email service. In the demo it points at Mailpit, which
 * catches every message so it can be opened at http://localhost:8025.
 */
export type Mailer = { send: (to: string, subject: string, text: string, html?: string) => Promise<void> };

export function createMailer(env: Record<string, string | undefined> = process.env): Mailer {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST ?? '127.0.0.1',
    port: Number(env.SMTP_PORT ?? 1025),
    secure: env.SMTP_SECURE === 'true',
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  const from = env.MAIL_FROM ?? 'Modaragna <no-reply@modaragna.local>';
  return {
    async send(to, subject, text, html) {
      await transport.sendMail({ from, to, subject, text, html });
    },
  };
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** A plain, branded email layout shared by every message. */
export function emailLayout(title: string, bodyHtml: string, action?: { label: string; url: string }): string {
  const button = action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="background:#13294B;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(action.label)}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#F2F4F7;font-family:Segoe UI,Arial,sans-serif;color:#1B2433">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;border:1px solid #DDE2EA">
<tr><td style="padding:20px 28px;border-bottom:1px solid #DDE2EA;font-weight:700;color:#13294B">Modaragna · مدرجنا</td></tr>
<tr><td style="padding:24px 28px"><h1 style="font-size:18px;margin:0 0 12px">${escapeHtml(title)}</h1>${bodyHtml}${button}</td></tr>
</table></td></tr></table></body></html>`;
}
