import nodemailer from "nodemailer";

if (typeof window !== "undefined") {
  throw new Error(
    "Email service must only be imported and executed on the server."
  );
}

export interface EmailSendResult {
  sent: boolean;
  provider: "gmail" | "unconfigured";
  message: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getGmailTransporter() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.trim();
  if (!user || !pass) {
    return null;
  }
  return {
    user,
    transporter: nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    }),
  };
}

/**
 * Sends a transactional notification email via Gmail SMTP + Nodemailer.
 * Never fakes email delivery when credentials are absent.
 */
export async function sendNotificationEmail(params: {
  to: string;
  subject: string;
  title: string;
  body: string;
}): Promise<EmailSendResult> {
  const gmail = getGmailTransporter();
  if (!gmail) {
    return {
      sent: false,
      provider: "unconfigured",
      message:
        "In-app notification saved. Configure GMAIL_USER and GMAIL_APP_PASSWORD in .env.local to enable Gmail SMTP email delivery.",
    };
  }

  try {
    await gmail.transporter.sendMail({
      from: `Unlost <${gmail.user}>`,
      to: params.to,
      subject: params.subject,
      html: `
        <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0F172A; background: #ffffff; border: 1px solid #E2E8F0; border-radius: 8px;">
          <p style="font-size: 12px; font-weight: 700; color: #2457F5; text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 8px;">Unlost</p>
          <h2 style="font-size: 18px; margin: 0 0 12px; color: #0F172A;">${escapeHtml(params.title)}</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 20px;">${escapeHtml(params.body)}</p>
          <p style="font-size: 12px; color: #94A3B8; margin: 0;">Lost doesn't mean gone.</p>
        </div>
      `,
    });

    return {
      sent: true,
      provider: "gmail",
      message: `Notification email delivered to ${params.to}.`,
    };
  } catch (err) {
    return {
      sent: false,
      provider: "gmail",
      message:
        err instanceof Error ? err.message : "Failed to send email via Gmail SMTP.",
    };
  }
}

/**
 * Sends a 6-digit OTP verification email via Gmail SMTP + Nodemailer.
 * Never fakes email delivery when credentials are absent.
 */
export async function sendOtpEmail(params: {
  to: string;
  otp: string;
  purpose: "register" | "forgot_password";
  fullName?: string;
}): Promise<EmailSendResult> {
  const gmail = getGmailTransporter();
  if (!gmail) {
    return {
      sent: false,
      provider: "unconfigured",
      message:
        "Email delivery is not configured on the server (missing GMAIL_USER or GMAIL_APP_PASSWORD in .env.local).",
    };
  }

  const isRegister = params.purpose === "register";
  const subject = isRegister
    ? "Your Unlost Account Verification Code"
    : "Your Unlost Password Reset Code";
  const heading = isRegister
    ? "Verify your email to finish creating your Unlost account"
    : "Reset your Unlost password";
  const greeting = params.fullName
    ? `Hi ${escapeHtml(params.fullName)},`
    : "Hello,";
  const instruction = isRegister
    ? "Enter this 6-digit verification code on the registration screen. It expires in 10 minutes."
    : "Enter this 6-digit code to verify your identity and set a new password. It expires in 10 minutes.";

  try {
    await gmail.transporter.sendMail({
      from: `Unlost <${gmail.user}>`,
      to: params.to,
      subject,
      html: `
        <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0F172A; background: #ffffff; border: 1px solid #E2E8F0; border-radius: 10px;">
          <p style="font-size: 12px; font-weight: 700; color: #2457F5; text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 8px;">Unlost</p>
          <h2 style="font-size: 18px; margin: 0 0 12px; color: #0F172A;">${heading}</h2>
          <p style="font-size: 14px; line-height: 1.5; color: #475569; margin: 0 0 12px;">${greeting}</p>
          <p style="font-size: 14px; line-height: 1.5; color: #475569; margin: 0 0 20px;">${instruction}</p>
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; text-align: center; margin: 0 0 20px;">
            <span style="font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 0.28em; color: #0F172A;">${escapeHtml(params.otp)}</span>
          </div>
          <p style="font-size: 12px; color: #94A3B8; margin: 0;">Unlost — Lost doesn't mean gone.</p>
        </div>
      `,
    });

    return {
      sent: true,
      provider: "gmail",
      message: `6-digit OTP sent to ${params.to}.`,
    };
  } catch (err) {
    return {
      sent: false,
      provider: "gmail",
      message:
        err instanceof Error ? err.message : "Failed to send OTP via Gmail SMTP.",
    };
  }
}
