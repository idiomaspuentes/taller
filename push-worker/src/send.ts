import { buildPushPayload, type PushMessage } from "@block65/webcrypto-web-push";
import type { FetchFn } from "./env";
import { noticeLang, say } from "../../src/domain/noticeText";
import type { Notice } from "./webhook";
import type { StoredSubscription } from "./store";

export type Vapid = { subject: string; publicKey: string; privateKey: string };

/** The result of sending one push: `gone` means the device unsubscribed and must be forgotten. */
export type SendResult = "sent" | "gone" | "failed";

/** What the service worker of the app receives and shows. */
export function payloadOf(notice: Notice, language?: string): PushMessage {
  const lang = noticeLang(language);
  const words = notice.words(lang);
  return {
    // The summary lines are what the device shows when too many notices pile up: they travel with each notice,
    // since the service worker that shows them knows no language.
    // `grouped` only when there is one: JSON leaves an undefined out anyway, and the payload's type wants no undefined.
    data: {
      title: words.title,
      body: words.body,
      url: notice.url,
      tag: notice.tag,
      ...(words.grouped !== undefined ? { grouped: words.grouped } : {}),
      summaryTitle: say(lang, "nt.summaryTitle"),
      summaryBody: say(lang, "nt.summaryBody"),
    },
    options: { ttl: 24 * 3600, urgency: "normal", topic: notice.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, "-") },
  };
}

/** Where a line about each push goes (the Worker's logs); tests leave it out. */
export type PushLog = (line: Record<string, unknown>) => void;

/**
 * Sends one push and, with `log`, says how it went: the push service's status and, when it refused, its reason. A
 * device that never shows a notice is otherwise a guess (#83): the push service may have refused it, or taken it.
 * The device is named by the end of its address only, enough to tell a person's devices apart.
 */
export async function sendPush(fetchFn: FetchFn, sub: StoredSubscription, notice: Notice, vapid: Vapid, language?: string, log?: PushLog): Promise<SendResult> {
  const about = { service: serviceOf(sub.endpoint), device: sub.endpoint.slice(-8), tag: notice.tag };
  try {
    const request = await buildPushPayload(payloadOf(notice, language), sub, vapid);
    const res = await fetchFn(sub.endpoint, { method: request.method, headers: request.headers, body: request.body });
    const result: SendResult = res.status === 404 || res.status === 410 ? "gone" : res.ok ? "sent" : "failed";
    const reason = res.ok ? "" : (await res.text().catch(() => "")).slice(0, 300);
    log?.({ push: result, status: res.status, ...about, ...(reason ? { reason } : {}) });
    return result;
  } catch (error) {
    log?.({ push: "failed", ...about, error: String(error).slice(0, 300) });
    return "failed";
  }
}

function serviceOf(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "?";
  }
}
