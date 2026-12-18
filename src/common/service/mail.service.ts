import { EMAIL_PASS, EMAIL_USER } from "../../config";
import { buildEmailHtml } from "../utils/mail.templates";

const APP_NAME = "Social Media";
const SMTP_HOST = "smtp.gmail.com";
const SMTP_PORT = 465;
const CODE_TTL_MINUTES = 10;

export interface SendMailParams {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendCodeMailParams {
  to: string;
  code: string;
  firstName: string;
}

export interface SendWelcomeMailParams {
  to: string;
  firstName: string;
}

interface MailTransport {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<unknown>;
}

interface NodemailerModule {
  createTransport(options: {
    host: string;
    port: number;
    secure: boolean;
    auth: { user: string; pass: string };
    pool: boolean;
  }): MailTransport;
}

let transporter: MailTransport | null = null;

const readMailCredentials = (): { user: string; pass: string } => {
  if (!EMAIL_USER || !EMAIL_PASS) {
    throw new Error("EMAIL_USER and EMAIL_PASS are missing from the environment");
  }

  return { user: EMAIL_USER, pass: EMAIL_PASS };
};

const getTransporter = (): MailTransport => {
  if (transporter) {
    return transporter;
  }

  const credentials = readMailCredentials();


  const nodemailer = require("nodemailer") as NodemailerModule;

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: true,
    auth: credentials,
    pool: true,
  });

  return transporter;
};

export const sendMail = async ({
  to,
  subject,
  text,
  html,
}: SendMailParams): Promise<void> => {
  const { user } = readMailCredentials();

  await getTransporter().sendMail({
    from: `"${APP_NAME}" <${user}>`,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
  });
};

export const sendVerificationMail = async ({
  to,
  code,
  firstName,
}: SendCodeMailParams): Promise<void> => {
  await sendMail({
    to,
    subject: "Confirm your email",
    text: `Hi ${firstName}, your confirmation code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`,
    html: buildEmailHtml({
      appName: APP_NAME,
      title: "Confirm your email",
      greeting: `Hi ${firstName},`,
      message: `Use the following code to confirm your account. The code is valid for ${CODE_TTL_MINUTES} minutes.`,
      otp: code,
      note: "If you didn't create this account, ignore this message. Your account stays inactive.",
      dir: "ltr",
    }),
  });
};

export const sendPasswordResetMail = async ({
  to,
  code,
  firstName,
}: SendCodeMailParams): Promise<void> => {
  await sendMail({
    to,
    subject: "Reset your password",
    text: `Hi ${firstName}, your password reset code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`,
    html: buildEmailHtml({
      appName: APP_NAME,
      title: "Reset your password",
      greeting: `Hi ${firstName},`,
      message: `Use the following code to set a new password. The code is valid for ${CODE_TTL_MINUTES} minutes.`,
      otp: code,
      note: "If you didn't ask for a password reset, ignore this message. Your password will not change.",
      dir: "ltr",
    }),
  });
};

export const sendWelcomeMail = async ({
  to,
  firstName,
}: SendWelcomeMailParams): Promise<void> => {
  await sendMail({
    to,
    subject: `Welcome to ${APP_NAME}`,
    text: `Hi ${firstName}, welcome to ${APP_NAME}. Confirm your email address to start using your account.`,
    html: buildEmailHtml({
      appName: APP_NAME,
      title: "Welcome aboard",
      greeting: `Hi ${firstName},`,
      message: `Your ${APP_NAME} account is ready. Confirm your email address to start using it.`,
      note: "If you didn't create this account, ignore this message.",
      dir: "ltr",
    }),
  });
};
