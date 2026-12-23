import nodemailer from 'nodemailer';
import { env, isSmtpConfigured } from '../config/env.js';

let transporter = null;

function getTransporter() {
  if (!isSmtpConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.pass,
      },
    });
  }
  return transporter;
}

export async function sendTransactionalEmail({ to, subject, text, html }) {
  const tx = getTransporter();
  if (!tx) {
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }
  try {
    const info = await tx.sendMail({
      from: env.smtp.from,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    console.error('[Email] Send failed:', err.message);
    return { sent: false, reason: err.message };
  }
}
