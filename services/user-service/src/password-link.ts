import { createMailer, emailLayout, escapeHtml, type ServiceContext } from '@modaragna/service-kit';
import { newOpaqueToken, sha256 } from './tokens.js';
import type { UserConfig } from './config.js';

type Kind = 'reset' | 'welcome';
const HOURS: Record<Kind, number> = { reset: 0.5, welcome: 72 };

let mailer: ReturnType<typeof createMailer> | null = null;

/**
 * Emails a one-time link to /reset-password. "reset" is the forgotten-password flow (30 minutes);
 * "welcome" is sent to a new account so IT never sees or sets a password (72 hours).
 */
export async function sendPasswordLink(
  ctx: ServiceContext<UserConfig>,
  user: { id: string; email: string; locale?: string | null },
  kind: Kind,
): Promise<void> {
  mailer ??= createMailer();
  const token = newOpaqueToken();
  await ctx.sql`insert into password_resets (token_hash, user_id, expires_at)
    values (${sha256(token)}, ${user.id}, now() + ${`${HOURS[kind] * 60} minutes`}::interval)`;
  const url = `${ctx.config.PUBLIC_APP_URL}/reset-password?token=${token}`;
  const ar = user.locale === 'ar';
  const copy = {
    reset: {
      subject: ar ? 'إعادة تعيين كلمة المرور في مدرجنا' : 'Reset your Modaragna password',
      text: ar
        ? `لإعادة تعيين كلمة المرور افتح هذا الرابط خلال 30 دقيقة: ${url}`
        : `Open this link within 30 minutes to choose a new password: ${url}\n\nIf you did not ask for this, ignore this email.`,
      body: ar ? 'استخدم الزر أدناه خلال 30 دقيقة لاختيار كلمة مرور جديدة.' : 'Use the button below within 30 minutes to choose a new password. If you did not ask for this, you can ignore this email.',
      button: ar ? 'اختيار كلمة مرور جديدة' : 'Choose a new password',
    },
    welcome: {
      subject: ar ? 'تم إنشاء حسابك في مدرجنا' : 'Your Modaragna account is ready',
      text: ar
        ? `أُنشئ لك حساب في مدرجنا. اختر كلمة المرور من هذا الرابط خلال 3 أيام: ${url}`
        : `An account was created for you on Modaragna. Choose your password within 3 days: ${url}`,
      body: ar ? 'أُنشئ لك حساب في مدرجنا. استخدم الزر أدناه خلال 3 أيام لاختيار كلمة المرور.' : 'An account was created for you on Modaragna. Use the button below within 3 days to choose your password.',
      button: ar ? 'اختيار كلمة المرور' : 'Choose your password',
    },
  }[kind];
  const html = emailLayout(copy.subject, `<p>${escapeHtml(copy.body)}</p>`, { label: copy.button, url });
  mailer.send(user.email, copy.subject, copy.text, html).catch((err) => ctx.app.log.error({ err }, `${kind} email failed`));
}
