import { readFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import type { EmailMessage, EmailResult } from '../types/index.js';

// Created once and reused. MailHog needs no TLS or login; a real provider would add `secure` and `auth`.
const transporter = nodemailer.createTransport({
  host: config.email.smtpHost,
  port: config.email.smtpPort,
  secure: false,
});

// SMTP remains available for local MailHog development. Elastic Email API mode
// supports provider-side idempotency for retries of the same logical message.
export async function sendEmail(message: EmailMessage, idempotencyKey: string): Promise<EmailResult> {
  if (config.email.provider === 'elastic-email') {
    return sendWithElasticEmail(message, idempotencyKey);
  }
  if (config.email.provider !== 'smtp') {
    throw new Error(`Unsupported EMAIL_PROVIDER: ${config.email.provider}`);
  }

  const info = await transporter.sendMail({
    from: message.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    attachments: message.attachments,
  });

  return { messageId: info.messageId, to: message.to };
}

async function sendWithElasticEmail(message: EmailMessage, idempotencyKey: string): Promise<EmailResult> {
  const apiKey = config.email.elasticEmailApiKey;
  if (!apiKey) throw new Error('ELASTICEMAIL_API_KEY is required when EMAIL_PROVIDER=elastic-email');

  const attachments = await Promise.all((message.attachments ?? []).map(async (attachment) => {
    const content = await readFile(attachment.path);
    return {
      BinaryContent: content.toString('base64'),
      Name: attachment.filename,
      ContentType: attachment.contentType,
      Size: content.byteLength,
    };
  }));

  const response = await fetch('https://api.elasticemail.com/v4/emails/transactional', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-ElasticEmail-ApiKey': apiKey,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      Recipients: { To: [message.to] },
      Content: {
        From: message.from,
        Subject: message.subject,
        Body: [
          { ContentType: 'PlainText', Content: message.text },
          ...(message.html ? [{ ContentType: 'HTML' as const, Content: message.html }] : []),
        ],
        ...(attachments.length > 0 && { Attachments: attachments }),
      },
    }),
  });

  const result: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const providerMessage =
      result && typeof result === 'object' && 'Error' in result && typeof result.Error === 'string'
        ? result.Error
        : response.statusText;
    throw new Error(`Elastic Email send failed (${response.status}): ${providerMessage}`);
  }

  const messageId =
    result && typeof result === 'object' && 'MessageID' in result && typeof result.MessageID === 'string'
      ? result.MessageID
      : result && typeof result === 'object' && 'TransactionID' in result && typeof result.TransactionID === 'string'
        ? result.TransactionID
        : undefined;
  if (!messageId) throw new Error('Elastic Email response did not include a message identifier');

  return { messageId, to: message.to };
}
