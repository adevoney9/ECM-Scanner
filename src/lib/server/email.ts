import nodemailer from "nodemailer";
import type { FilingEvent } from "@/lib/types";
import { UserFacingError } from "./http";

/**
 * Email alerts over plain SMTP (Gmail app password, Outlook, SendGrid SMTP, Amazon SES, …).
 * Configure in .env: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, ALERT_EMAIL_TO (comma-separated),
 * optional ALERT_EMAIL_FROM and ALERT_EMAIL_DISCOVERY=true (include market-wide filings).
 */

const MAX_ROWS = 50;

export function emailConfigured(): boolean {
  const e = process.env;
  return !!(e.SMTP_HOST?.trim() && e.SMTP_USER?.trim() && e.SMTP_PASS?.trim() && e.ALERT_EMAIL_TO?.trim());
}

function transport() {
  if (!emailConfigured()) {
    throw new UserFacingError(
      "Email isn't configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS and ALERT_EMAIL_TO in .env and restart the dev server.",
      400,
    );
  }
  const port = Number(process.env.SMTP_PORT) || 587;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST!.trim(),
    port,
    secure: port === 465, // 465 = implicit TLS; 587 upgrades with STARTTLS
    auth: { user: process.env.SMTP_USER!.trim(), pass: process.env.SMTP_PASS!.trim() },
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function send(subject: string, text: string, html: string): Promise<void> {
  const to = process.env.ALERT_EMAIL_TO!.split(",").map((a) => a.trim()).filter(Boolean);
  await transport().sendMail({
    from: process.env.ALERT_EMAIL_FROM?.trim() || process.env.SMTP_USER!.trim(),
    to,
    subject,
    text,
    html,
  });
}

export async function sendTestEmail(): Promise<void> {
  await send("ECM Scanner: test alert", "Email alerts are working.", "<p>Email alerts are working.</p>");
}

export async function sendFilingDigest(events: FilingEvent[]): Promise<void> {
  const label = (e: FilingEvent) => (e.ticker ? `${e.ticker} · ${e.companyName}` : e.companyName);
  const pipeline = events.filter((e) => e.source === "prospect");
  const first = events[0];
  const subject =
    events.length === 1
      ? `EDGAR: ${first.form} · ${label(first)}`
      : `EDGAR: ${events.length} new filings${pipeline.length ? ` (${pipeline.length} in your pipeline)` : ""}`;

  const shown = [...pipeline, ...events.filter((e) => e.source !== "prospect")].slice(0, MAX_ROWS);
  const more = events.length - shown.length;

  const text = [
    ...shown.map(
      (e) => `${e.source === "prospect" ? "[PIPELINE] " : ""}${e.form}  ${label(e)}  ${e.filingDate}${e.description ? `  (${e.description})` : ""}\n  ${e.url}`,
    ),
    more > 0 ? `…and ${more} more. Open the dashboard to see them all.` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const row = (e: FilingEvent) =>
    `<tr><td style="padding:4px 12px 4px 0"><b>${esc(e.form)}</b></td>` +
    `<td style="padding:4px 12px 4px 0">${e.source === "prospect" ? "<b>[Pipeline]</b> " : ""}${esc(label(e))}${
      e.description ? `<br><span style="color:#666;font-size:12px">${esc(e.description)}</span>` : ""
    }</td><td style="padding:4px 12px 4px 0;white-space:nowrap">${esc(e.filingDate)}</td>` +
    `<td style="padding:4px 0"><a href="${esc(e.url)}">View</a></td></tr>`;

  const html =
    `<table style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">${shown.map(row).join("")}</table>` +
    (more > 0 ? `<p>…and ${more} more. Open the dashboard to see them all.</p>` : "");

  await send(subject, text, html);
}
