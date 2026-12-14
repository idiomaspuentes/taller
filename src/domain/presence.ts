/**
 * Who is in a subtask right now, and on which help (26 October), as the relay server tells it. Nothing here is kept:
 * a person who stops giving signs is gone after a while, and nobody holds a help by being on it.
 */

/**
 * `watching`: looking live at somebody else's work on `item` (alinear entrega 6). A client that does not know it takes
 * the person as on no item.
 */
export type PresenceFocus = { item: string; doing: "viewing" | "writing" | "watching" };
/**
 * A person as the others see them. `device` tells apart the tabs of one person (a phone and a computer); `foci` is
 * where each of their live tabs is, so that the person is on every help one of them is on.
 */
export type Peer = { login: string; name: string; device?: string; focus?: PresenceFocus; foci?: PresenceFocus[]; lastSeen: number };

/**
 * A person with no sign for this long is taken as gone (a phone that lost its signal does not say goodbye). With a
 * check every few seconds, they are gone at most 55 s after their last sign. The relay server is deployed with the
 * same limit (PRESENCE_STALE_MS), so that it does not hand a newcomer somebody who left.
 */
export const PEER_STALE_MS = 50_000;
/** How often each person says again where they are. */
export const PRESENCE_BEAT_MS = 20_000;
/** How often whoever stopped giving signs is let go. */
export const PRESENCE_PRUNE_MS = 5_000;

/** The room of a subtask: the Door43 host, the repository its answers are kept in, and the key of its answers. */
export function presenceRoom(p: { host: string; owner: string; repo: string; key: string }): string {
  const host = p.host.replace(/^[a-z]+:\/\//i, "").replace(/\/+$/, "").toLowerCase();
  return `${host}|${p.owner}/${p.repo}|${p.key}`;
}

const isFocus = (value: unknown): value is PresenceFocus =>
  Boolean(value) && typeof (value as PresenceFocus).item === "string" && ((value as PresenceFocus).doing === "viewing" || (value as PresenceFocus).doing === "writing" || (value as PresenceFocus).doing === "watching");

/**
 * The peers after a message of the server. When a person was last seen is the time it came here, not the server's,
 * so that a clock that runs ahead or behind does not keep anybody or take them away.
 */
export function applyServerMessage(peers: ReadonlyMap<string, Peer>, msg: unknown, now: number): Map<string, Peer> {
  const next = new Map(peers);
  if (!msg || typeof msg !== "object") return next;
  const m = msg as { type?: string; peer?: { userId?: string; displayName?: string; device?: unknown; focus?: unknown }; userId?: string };
  if (m.type === "peer-join" && typeof m.peer?.userId === "string") {
    const login = m.peer.userId.trim().toLowerCase();
    const device = typeof m.peer.device === "string" ? m.peer.device.trim() : "";
    const peer: Peer = { login, name: (m.peer.displayName ?? "").trim() || login, ...(device ? { device } : {}), lastSeen: now };
    if (isFocus(m.peer.focus)) peer.focus = { item: m.peer.focus.item, doing: m.peer.focus.doing };
    // One entry per tab: two tabs of one person that took turns in a single entry made them jump between helps.
    next.set(device ? `${login}\u0000${device}` : login, peer);
  } else if (m.type === "peer-leave" && typeof m.userId === "string") {
    // The server says it after the last socket of the person, so every tab of theirs goes.
    const login = m.userId.trim().toLowerCase();
    for (const [key, peer] of next) if (peer.login === login) next.delete(key);
  }
  return next;
}

/** The people in the room now, one each however many tabs they have, without whoever is looking. */
export function livePeers(peers: ReadonlyMap<string, Peer>, now: number, me: string): Peer[] {
  const self = me.trim().toLowerCase();
  const byLogin = new Map<string, Peer[]>();
  for (const peer of peers.values()) {
    if (peer.login === self || now - peer.lastSeen > PEER_STALE_MS) continue;
    byLogin.set(peer.login, [...(byLogin.get(peer.login) ?? []), peer]);
  }
  return [...byLogin.values()]
    .map((tabs) => {
      const latest = tabs.reduce((a, b) => (b.lastSeen > a.lastSeen ? b : a));
      const foci = tabs.map((tab) => tab.focus).filter((focus): focus is PresenceFocus => Boolean(focus));
      const person: Peer = { login: latest.login, name: latest.name, lastSeen: latest.lastSeen };
      if (latest.focus) person.focus = latest.focus;
      if (foci.length) person.foci = foci;
      return person;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const fociOf = (peer: Peer): PresenceFocus[] => peer.foci ?? (peer.focus ? [peer.focus] : []);

export function peersOn(peers: Peer[], item: string): Peer[] {
  return peers.filter((peer) => fociOf(peer).some((focus) => focus.item === item));
}

/** Whether the person is writing about this help in one of their tabs. */
export function writingOn(peer: Peer, item: string): boolean {
  return fociOf(peer).some((focus) => focus.item === item && focus.doing === "writing");
}

/** The helps somebody is on, each with who is there. */
export function presentByItem(peers: Peer[]): Record<string, string[]> {
  const out: Record<string, string[]> = Object.create(null);
  for (const peer of peers) for (const item of new Set(fociOf(peer).map((focus) => focus.item))) (out[item] ??= []).push(peer.login);
  return out;
}
