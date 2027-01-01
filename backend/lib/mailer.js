import nodemailer from "nodemailer";

let transporter;
// Created on first use, after .env has been read
const smtp = () =>
  (transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true", // true for 465, false for others
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  }));

// Domains nobody can own (RFC 2606): the sample accounts. Mail to them only comes back as a bounce.
const RESERVED_DOMAIN = /[@.](example\.(com|net|org)|example|test|invalid|localhost)$/i;

export const sendEmail = async ({ to, subject, html }) => {
  if (RESERVED_DOMAIN.test(to)) return;
  await smtp().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER || "no-reply@example.com",
    to,
    subject,
    html,
  });
};

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Order mail to a buyer: plain text lines and a link into the site. Never throws. */
export const emailBuyer = async ({ user, subject, lines, path }) => {
  if (!process.env.SMTP_HOST || !user?.email) return;
  const url = `${process.env.FRONTEND_URL || "http://localhost:5173"}${path}`;
  const body = [`Hello ${user.name || "there"},`, ...lines]
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
  try {
    await sendEmail({
      to: user.email,
      subject,
      html: `${body}<p><a href="${escapeHtml(url)}">View your order</a></p>`,
    });
  } catch (err) {
    console.error(`[mail] "${subject}" was not sent:`, err?.message || err);
  }
};
