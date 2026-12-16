import { EMAIL_PASS, EMAIL_USER } from "../../config";

const APP_NAME = "Social Media";
const SMTP_HOST = "smtp.gmail.com";
const SMTP_PORT = 465;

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

const baseTemplate = (title: string, bodyHtml: string): string => `
  <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto;
              border: 1px solid #eee; border-radius: 8px; padding: 24px;">
    <h2 style="margin-top: 0;">${title}</h2>
    ${bodyHtml}
    <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;" />
    <small style="color: #888;">${APP_NAME}</small>
  </div>
`;

const codeTemplate = ({
  title,
  greeting,
  message,
  code,
  note,
}: {
  title: string;
  greeting: string;
  message: string;
  code: string;
  note: string;
}): string =>
  baseTemplate(
    title,
    `<p>${greeting}</p>
     <p>${message}</p>
     <p style="font-size: 32px; letter-spacing: 6px; font-weight: bold;">${code}</p>
     <p style="color: #888;">${note}</p>`,
  );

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
    text: `Hi ${firstName}, your confirmation code is ${code}. It expires in 10 minutes.`,
    html: codeTemplate({
      title: "Confirm your email",
      greeting: `Hi ${firstName},`,
      message: "Use this code to confirm your account. It expires in 10 minutes.",
      code,
      note: "If you didn't create this account, ignore this email.",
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
    text: `Hi ${firstName}, your password reset code is ${code}. It expires in 10 minutes.`,
    html: codeTemplate({
      title: "Reset your password",
      greeting: `Hi ${firstName},`,
      message: "Use this code to set a new password. It expires in 10 minutes.",
      code,
      note: "If you didn't ask for this, ignore this email. Your password will not change.",
    }),
  });
};
