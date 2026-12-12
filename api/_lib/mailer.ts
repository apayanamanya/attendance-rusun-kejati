import nodemailer from 'nodemailer';

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  fromName?: string;
  replyTo?: string;
}

export interface SendEmailResult {
  ok: boolean;
  provider?: 'gmail_smtp' | 'resend';
  messageId?: string;
  recipients?: string[];
  code?: 'MAILER_NOT_CONFIGURED' | 'INVALID_INPUT' | 'MAILER_SEND_FAILED';
  error?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeAppPassword(raw: string | undefined): string {
  return String(raw || '').replace(/\s+/g, '').trim();
}

export function sanitizeHeaderText(raw: string | undefined, maxLen = 160): string {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .trim()
    .slice(0, maxLen);
}

export function normalizeRecipientList(to: string | string[] | undefined): string[] {
  const rawList = Array.isArray(to)
    ? to
    : typeof to === 'string'
    ? to.split(/[,;\n]+/)
    : [];

  const dedup = new Set<string>();
  for (const item of rawList) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean && clean.length <= 254 && EMAIL_PATTERN.test(clean)) {
      dedup.add(clean);
    }
  }
  return Array.from(dedup).slice(0, 50);
}

export function getMailerConfigStatus(): {
  configured: boolean;
  provider: 'gmail_smtp' | 'resend' | null;
  senderEmail: string | null;
} {
  const gmailUser = String(process.env.GMAIL_USER || '').trim().toLowerCase();
  const gmailPass = normalizeAppPassword(process.env.GMAIL_APP_PASSWORD);
  if (gmailUser && EMAIL_PATTERN.test(gmailUser) && gmailPass.length >= 8) {
    return { configured: true, provider: 'gmail_smtp', senderEmail: gmailUser };
  }

  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  const resendFrom = String(process.env.RESEND_FROM || '').trim();
  if (resendKey && resendFrom) {
    return { configured: true, provider: 'resend', senderEmail: resendFrom };
  }

  return { configured: false, provider: null, senderEmail: null };
}

export async function sendAutomatedEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const recipients = normalizeRecipientList(input.to);
  if (recipients.length === 0) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Alamat email penerima tidak valid.',
    };
  }

  const subject = sanitizeHeaderText(input.subject, 200);
  if (!subject) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Subjek email wajib diisi.',
    };
  }

  const text = typeof input.text === 'string' ? input.text.slice(0, 100_000) : '';
  const html = typeof input.html === 'string' ? input.html.slice(0, 200_000) : '';
  if (!text && !html) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Isi pesan email tidak boleh kosong.',
    };
  }

  const senderDisplay = sanitizeHeaderText(input.fromName || 'Sistem Presensi QR', 100);
  const replyToList = input.replyTo ? normalizeRecipientList(input.replyTo) : [];
  const replyTo = replyToList[0];

  const status = getMailerConfigStatus();
  if (!status.configured || !status.provider || !status.senderEmail) {
    return {
      ok: false,
      code: 'MAILER_NOT_CONFIGURED',
      error:
        'Pengiriman email otomatis belum aktif di server. Tambahkan variabel GMAIL_USER dan GMAIL_APP_PASSWORD di Environment Variables Vercel lalu redeploy.',
    };
  }

  if (status.provider === 'gmail_smtp') {
    const gmailUser = status.senderEmail;
    const gmailPass = normalizeAppPassword(process.env.GMAIL_APP_PASSWORD);
    try {
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: {
          user: gmailUser,
          pass: gmailPass,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });

      const info = await transporter.sendMail({
        from: `"${senderDisplay}" <${gmailUser}>`,
        to: recipients.join(', '),
        ...(replyTo ? { replyTo } : {}),
        subject,
        text: text || undefined,
        html: html || undefined,
      });

      return {
        ok: true,
        provider: 'gmail_smtp',
        messageId: info.messageId,
        recipients,
      };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isAuthErr = /535|Username and Password not accepted|Invalid login|EAUTH/i.test(rawMsg);
      return {
        ok: false,
        code: 'MAILER_SEND_FAILED',
        error: isAuthErr
          ? 'Login Gmail SMTP ditolak. Pastikan GMAIL_USER benar dan GMAIL_APP_PASSWORD menggunakan Sandi Aplikasi 16 digit dari Akun Google (bukan password biasa).'
          : `Gagal mengirim email via Gmail SMTP: ${rawMsg}`,
      };
    }
  }

  // Optional Resend API fallback
  try {
    const resendKey = String(process.env.RESEND_API_KEY || '').trim();
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: status.senderEmail.includes('<')
          ? status.senderEmail
          : `${senderDisplay} <${status.senderEmail}>`,
        to: recipients,
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        ...(html ? { html } : {}),
        ...(text ? { text } : {}),
      }),
    });

    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      return {
        ok: false,
        code: 'MAILER_SEND_FAILED',
        error: data.message || `Gagal mengirim email via Resend (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      provider: 'resend',
      messageId: data.id,
      recipients,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'MAILER_SEND_FAILED',
      error: err instanceof Error ? err.message : 'Gagal menghubungi layanan pengiriman email.',
    };
  }
}
