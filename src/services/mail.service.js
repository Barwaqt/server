import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { ApiError, assert } from "../utils/error.js";
import {
  accountCreated,
  contactMessage,
  jobApplication,
  passwordChanged,
  resetPassword,
  verifyEmail,
  welcome,
  vendorOnboarding,
  productApproved,
} from "../emails/templates.js";

export const mailReady = () => Boolean(env.SMTP_HOST && env.SMTP_FROM);

function transport() {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER
      ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
      : undefined,
    connectionTimeout: 10000,
    socketTimeout: 15000,
  });
}

/**
 * Sends one transactional email. Every template ships an HTML body and a plain-text
 * alternative, so clients that block HTML still show a usable message.
 */
async function deliver(to, message) {
  assert(mailReady(), 503, "Email is not configured. Contact support.");
  const mailer = transport();
  try {
    await mailer.sendMail({
      from: env.SMTP_FROM,
      to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      // Contact-form mail is answered by replying to it, so keep the sender.
      replyTo: message.replyTo || undefined,
      // A careers application carries the CV, so pass the file through.
      attachments: message.attachments || undefined,
      headers: {
        "X-Entity-Ref-ID": message.entityId || undefined,
        "Auto-Submitted": "auto-generated",
      },
    });
  } catch (error) {
    // Signup is rolled back when the mail server is unreachable, so the caller needs a
    // retryable answer naming the cause instead of an opaque internal server error.
    throw new ApiError(
      502,
      `We could not send the email (${error.code || "SMTP error"}). Check the mail server settings and try again.`,
    );
  } finally {
    mailer.close();
  }
}

/* `to` is the support inbox: the configured support address, or the sender
   address when support has not been configured yet. */
export async function sendContactEmail(to, message) {
  assert(
    mailReady(),
    503,
    "The contact form is not available right now. Please email us directly.",
  );
  await deliver(to, {
    ...contactMessage(message),
    replyTo: message.email || undefined,
    entityId: `contact:${message.email}:${Date.now()}`,
  });
}

/* Sends a careers-page application to the hiring inbox with the CV attached. */
export async function sendApplicationEmail(to, application, file) {
  assert(
    mailReady(),
    503,
    "The careers form is not available right now. Please email us directly.",
  );
  await deliver(to, {
    ...jobApplication(application),
    replyTo: application.email || undefined,
    attachments: [{ ...file, contentDisposition: "attachment" }],
    entityId: `job-application:${application.email}:${Date.now()}`,
  });
}

export async function sendResetEmail(email, url, { name = "" } = {}) {
  assert(
    mailReady(),
    503,
    "Password-reset email is not configured. Contact support.",
  );
  await deliver(email, {
    ...resetPassword({ name, url }),
    entityId: `password-reset:${email}`,
  });
}

export async function sendVerificationEmail(
  email,
  { url, code, minutes },
  { name = "" } = {},
) {
  await deliver(email, {
    ...verifyEmail({ name, url, code, expiresMinutes: minutes }),
    entityId: `email-verification:${email}`,
  });
}

export async function sendPasswordChangedEmail(
  email,
  { name = "", when = new Date() } = {},
) {
  await deliver(email, passwordChanged({ name, email, when }));
}

export async function sendWelcomeEmail(email, url, { name = "", role } = {}) {
  await deliver(email, {
    ...welcome({ name, url, role }),
    entityId: `welcome:${email}`,
  });
}

export async function sendAccountCreatedEmail(
  email,
  { name = "", temporaryPassword = "", url = "", role } = {},
) {
  await deliver(email, {
    ...accountCreated({ name, email, temporaryPassword, url, role }),
    entityId: `account-created:${email}`,
  });
}

export async function sendVendorOnboardingEmail(
  email,
  {
    name = "",
    password = "",
    shopName = "",
    businessType = "",
    categories = [],
    city = "",
    zone = "",
    url = "",
  } = {},
) {
  await deliver(email, {
    ...vendorOnboarding({
      name,
      email,
      password,
      shopName,
      businessType,
      categories,
      city,
      zone,
      url,
    }),
    entityId: `vendor-onboarding:${email}`,
  });
}

export async function sendProductApprovedEmail(
  email,
  {
    vendorName = "",
    productName = "",
    productDescription = "",
    productPrice = "",
    productCategory = "",
    productStock,
    url = "",
  } = {},
) {
  await deliver(email, {
    ...productApproved({
      vendorName,
      productName,
      productDescription,
      productPrice,
      productCategory,
      productStock,
      url,
    }),
    entityId: `product-approved:${email}`,
  });
}
