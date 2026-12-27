import nodemailer from "nodemailer";
import type { EmailConfig } from "./types.ts";
import { formatFromAddress } from "./recipientResolver.ts";

interface SendMailPayload {
  to: string[];
  subject: string;
  html: string;
  attachment?: {
    content: string; // Base64
    filename: string;
    type?: string;
    disposition?: string;
  } | null;
}

/**
 * Sends a pre-compiled and parsed email via the active provider configured in Settings.
 */
export async function sendEmailViaProvider(config: EmailConfig, payload: SendMailPayload) {
  const { to: recipientsArray, html, attachment } = payload;
  const subject = String(payload.subject || "Notification").replace(/[\r\n]+/g, " ").trim();
  const provider = String(config.emailProvider || "none").trim().toLowerCase();

  if (provider === 'none') {
    return { success: true, skipped: true, reason: 'Provider set to none' };
  }

  // Validate credentials
  if (provider === 'gmail') {
    if (!config.gmailUser || !config.gmailAppPassword) {
      throw new Error("Gmail credentials missing (GMAIL_USER or GMAIL_APP_PASSWORD)");
    }
  } else {
    if (!config.emailApiKey || !config.emailApiKey.trim()) {
      throw new Error(`API Key missing for provider: ${provider}. Set RESEND_API_KEY or save your API key in Settings -> Communication.`);
    }
  }

  // Resend API
  if (provider === 'resend') {
    const apiKey = config.emailApiKey!.trim();
    const fromHeader = formatFromAddress(config.senderName, config.senderEmail);
    const resendPayload: Record<string, any> = {
      from: fromHeader,
      to: recipientsArray,
      subject,
      html,
    };
    if (attachment && attachment.content && attachment.filename) {
      resendPayload.attachments = [
        {
          content: attachment.content,
          filename: attachment.filename,
        },
      ];
    }

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let response: Response | null = null;
    let rawText = "";
    let data: any = {};

    for (let attempt = 1; attempt <= 3; attempt++) {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(resendPayload),
      });

      rawText = await response.text();
      data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { message: rawText };
      }

      if (response.ok) {
        return { success: true, provider: 'resend', id: data?.id, data };
      }

      const retryable = response.status === 429 || (response.status >= 500 && response.status <= 504);
      if (retryable && attempt < 3) {
        const retryAfterSec = Number(response.headers.get("retry-after"));
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1000, 3000)
            : attempt * 750;
        console.warn(`[Email Transporter] Resend HTTP ${response.status} on attempt ${attempt}, retrying in ${delayMs}ms...`);
        await sleep(delayMs);
        continue;
      }
      break;
    }

    const status = response?.status || 502;
    const detail = data?.message || data?.error || rawText || `HTTP ${status}`;
    const err: any = new Error(`Resend API error (${status}): ${detail}`);
    err.statusCode = status >= 400 && status < 500 ? status : 502;
    throw err;
  }

  // SendGrid API
  if (provider === 'sendgrid') {
    const sgPayload: Record<string, any> = {
      personalizations: [{ to: recipientsArray.map(email => ({ email })) }],
      from: { email: config.senderEmail, name: config.senderName },
      subject,
      content: [{ type: "text/html", value: html }],
    };
    if (attachment && attachment.content && attachment.filename) {
      sgPayload.attachments = [{
        content: attachment.content,
        filename: attachment.filename,
        type: attachment.type || "application/pdf",
        disposition: attachment.disposition || "attachment",
      }];
    }

    const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.emailApiKey!.trim()}`,
      },
      body: JSON.stringify(sgPayload),
    });

    if (!response.ok) {
      const errData = await response.text();
      throw new Error(errData || `SendGrid error (${response.status})`);
    }
    return { success: true, provider: 'sendgrid' };
  }

  // Brevo API
  if (provider === 'brevo') {
    const brevoPayload: Record<string, any> = {
      sender: { name: config.senderName, email: config.senderEmail },
      to: recipientsArray.map(email => ({ email })),
      subject: subject,
      htmlContent: html,
    };
    if (attachment && attachment.content && attachment.filename) {
      brevoPayload.attachment = [{
        content: attachment.content,
        name: attachment.filename,
      }];
    }

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": config.emailApiKey!.trim(),
      },
      body: JSON.stringify(brevoPayload),
    });

    if (!response.ok) {
      const rawText = await response.text();
      let errData: any = {};
      try {
        errData = rawText ? JSON.parse(rawText) : {};
      } catch {
        errData = { message: rawText };
      }
      throw new Error(errData.message || `Brevo error (${response.status}): ${rawText}`);
    }
    return { success: true, provider: 'brevo' };
  }

  // Gmail SMTP
  if (config.emailProvider === 'gmail') {
    const gmailFrom = formatFromAddress(config.senderName, config.gmailUser || config.senderEmail);
    try {
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true, // Use SSL/TLS with strict certificate verification
        auth: {
          user: config.gmailUser,
          pass: config.gmailAppPassword,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
      });

      await transporter.sendMail({
        from: gmailFrom,
        to: recipientsArray.join(', '),
        subject,
        html,
        attachments: attachment ? [{
          filename: attachment.filename,
          content: Buffer.from(attachment.content, 'base64')
        }] : []
      });

      return { success: true };
    } catch (primaryError: any) {
      console.warn(`[Email Transporter] Gmail Port 465 SMTP failed: ${primaryError.message || primaryError}. Trying Port 587 STARTTLS fallback...`);
      
      const fallbackTransporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        requireTLS: true, // Enforce STARTTLS upgrade and strict certificate verification
        auth: {
          user: config.gmailUser,
          pass: config.gmailAppPassword,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
      });

      await fallbackTransporter.sendMail({
        from: gmailFrom,
        to: recipientsArray.join(', '),
        subject,
        html,
        attachments: attachment ? [{
          filename: attachment.filename,
          content: Buffer.from(attachment.content, 'base64')
        }] : []
      });

      return { success: true };
    }
  }

  // Enginemailer (REST API with SMTP Fallback)
  if (config.emailProvider === 'enginemailer') {
    const engineFrom = formatFromAddress(config.senderName, config.senderEmail);
    if (attachment) {
      const transporter = nodemailer.createTransport({
        host: 'smtp.enginemailer.com',
        port: 2525,
        secure: false,
        requireTLS: true,
        auth: {
          user: config.senderEmail,
          pass: config.emailApiKey,
        },
      });

      await transporter.sendMail({
        from: engineFrom,
        to: recipientsArray.join(', '),
        subject,
        html,
        attachments: [{
          filename: attachment.filename,
          content: Buffer.from(attachment.content, 'base64')
        }]
      });

      return { success: true };
    }

    try {
      const response = await fetch("https://api.enginemailer.com/v1/Emails/Submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-key": config.emailApiKey || '',
          "ApiKey": config.emailApiKey || '',
          "Authorization": `Bearer ${config.emailApiKey}`
        },
        body: JSON.stringify({
          Sender: config.senderEmail,
          Recipient: recipientsArray[0],
          Subject: subject,
          Content: html
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`REST API returned status ${response.status}: ${errorText}`);
      }

      return { success: true };
    } catch (apiError: any) {
      console.warn(`[Email Transporter] Enginemailer REST API failed, falling back to SMTP:`, apiError.message);
      
      const transporter = nodemailer.createTransport({
        host: 'smtp.enginemailer.com',
        port: 2525,
        secure: false,
        requireTLS: true,
        auth: {
          user: config.senderEmail,
          pass: config.emailApiKey,
        },
      });

      await transporter.sendMail({
        from: engineFrom,
        to: recipientsArray.join(', '),
        subject,
        html
      });

      return { success: true };
    }
  }

  // Mailjet API
  if (config.emailProvider === 'mailjet') {
    let mailjetKey = "";
    let mailjetSecret = "";
    if (config.emailApiKey && config.emailApiKey.includes(":")) {
      const parts = config.emailApiKey.split(":");
      mailjetKey = parts[0].trim();
      mailjetSecret = parts[1].trim();
    } else {
      mailjetKey = (config.emailApiKey || process.env.MJ_APIKEY_PUBLIC || process.env.MAILJET_API_KEY || "").trim();
      mailjetSecret = (process.env.MJ_APIKEY_PRIVATE || process.env.MAILJET_API_SECRET || "").trim();
    }

    if (!mailjetKey || !mailjetSecret) {
      throw new Error("Mailjet credentials missing. Please provide API_KEY:API_SECRET or define MJ_APIKEY_PUBLIC and MJ_APIKEY_PRIVATE environment variables.");
    }

    const authHeader = Buffer.from(`${mailjetKey}:${mailjetSecret}`).toString("base64");
    const senderEmailTrimmed = (config.senderEmail || "").trim();
    const senderNameTrimmed = (config.senderName || "Travel Agency").trim();

    // Create a plain-text fallback by stripping HTML tags
    const plainText = html
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .substring(0, 2000);

    const payloadBody = {
      Messages: [
        {
          From: {
            Email: senderEmailTrimmed,
            Name: senderNameTrimmed,
          },
          To: recipientsArray.map(email => ({
            Email: email.trim(),
            Name: email.trim().split("@")[0],
          })),
          Subject: subject,
          TextPart: plainText || subject,
          HTMLPart: html,
          Attachments: attachment ? [{
            ContentType: attachment.type || "application/pdf",
            Filename: attachment.filename,
            Base64Content: attachment.content,
          }] : []
        }
      ]
    };

    const response = await fetch("https://api.mailjet.com/v3.1/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${authHeader}`,
      },
      body: JSON.stringify(payloadBody),
    });

    if (!response.ok) {
      const errText = await response.text();
      let errorDetail = errText;
      try {
        const parsed = JSON.parse(errText);
        if (parsed.ErrorMessage) {
          errorDetail = `${parsed.ErrorMessage} (ErrorCode: ${parsed.ErrorCode})`;
        } else if (parsed.Messages && Array.isArray(parsed.Messages)) {
          const errors = parsed.Messages.flatMap((m: any) => m.Errors || [])
            .map((e: any) => `${e.ErrorMessage} (Code: ${e.ErrorCode})`)
            .join("; ");
          if (errors) {
            errorDetail = errors;
          }
        }
      } catch (e) {
        // Fallback to raw text
      }
      throw new Error(errorDetail || `Mailjet error: Status ${response.status}`);
    }

    const data = await response.json();

    // Mailjet v3.1 Send API returns HTTP 200 even if individual messages fail.
    // Check if any message status is "error" and throw a detailed exception.
    if (data && Array.isArray(data.Messages)) {
      const failedMessages = data.Messages.filter((msg: any) => msg.Status === "error");
      if (failedMessages.length > 0) {
        const errorStrings = failedMessages.flatMap((msg: any) => 
          (msg.Errors || []).map((e: any) => `${e.ErrorMessage} (Code: ${e.ErrorCode}, Status: ${e.StatusCode})`)
        );
        const combinedError = errorStrings.join("; ") || "Mailjet message delivery failed internally";
        throw new Error(`Mailjet delivery failed: ${combinedError}`);
      }
    }

    return { success: true, data };
  }

  throw new Error(`Provider ${config.emailProvider} not implemented`);
}
