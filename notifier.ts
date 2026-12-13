/**
 * Patchrun Webhook & Slack Notifier
 * Sends alerts on CI verification failures and agent cheats
 */

import type { Verdict } from "./types.js";

export async function sendWebhookNotification(webhookUrl: string, verdict: Verdict): Promise<boolean> {
  if (!webhookUrl) return false;

  const payload = {
    text: `🚨 *Patchrun CI Alert* 🚨\n*Status:* \`${verdict.status}\`\n*Summary:* ${verdict.summary}\n*Mergeable:* ${verdict.attestation.mergeable ? "YES" : "NO"}`,
    attachments: verdict.findings.map(f => ({
      color: f.severity === "hard" ? "danger" : "warning",
      title: `[${f.class}] ${f.path}`,
      text: f.detail,
    })),
  };

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (e) {
    console.error("Failed to send webhook notification:", e);
    return false;
  }
}
