import { useCallback, useEffect, useRef, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { tokenForJoin } from "../dcs/door43Tokens";
import { notifySessionExpired } from "../dcs/sessionExpiry";
import { connectPresence, type PresenceConnection, type PresenceEvent } from "../dcs/presence";
import type { Peer, PresenceFocus } from "../domain/presence";

/** The relay server's address; empty, nobody is shown and nothing is sent (see `push-worker` for the same idea). */
const PRESENCE_URL = String(import.meta.env.VITE_PRESENCE_URL ?? "").trim();

/**
 * Who else is in this room right now, and on which help; where this person is, said to them. Off without a server
 * or a room: `peers` stays empty and `announce` does nothing.
 */
export function usePresence(p: {
  room: string | null;
  trackTabs?: boolean;
  session: GtSession | null;
  focus: PresenceFocus | null;
  onEvent?: (event: PresenceEvent & { by: string }) => void;
  /** Joined again after a cut: what the others said meanwhile was not heard. */
  onRejoin?: () => void;
}): { peers: Peer[]; announce(event: PresenceEvent): void } {
  const [peers, setPeers] = useState<Peer[]>([]);
  const connection = useRef<PresenceConnection | null>(null);
  const onEvent = useRef(p.onEvent);
  onEvent.current = p.onEvent;
  const onRejoin = useRef(p.onRejoin);
  onRejoin.current = p.onRejoin;
  const focus = useRef(p.focus);
  focus.current = p.focus;

  const token = p.session?.token;
  useEffect(() => {
    if (!PRESENCE_URL || !p.room || !p.session?.token) return;
    const session = p.session;
    const conn = connectPresence({
      url: PRESENCE_URL,
      room: p.room,
      trackTabs: p.trackTabs,
      session,
      onPeers: setPeers,
      onEvent: (event) => onEvent.current?.(event),
      onRejoin: () => onRejoin.current?.(),
      // Tied to this session's server, so a record left by another server is never used to join.
      getToken: () => tokenForJoin(session.token, { expectHost: session.host }),
      onSessionExpired: notifySessionExpired,
    });
    connection.current = conn;
    if (focus.current) conn.setFocus(focus.current);
    // Back to the page (a phone unlocked): a connection that died unseen is made again, and what was said is read.
    const back = () => {
      if (document.visibilityState === "visible") conn.refresh();
    };
    document.addEventListener("visibilitychange", back);
    const leave = () => conn.setFocus(null);
    const restore = () => conn.setFocus(focus.current);
    if (p.trackTabs) {
      window.addEventListener("pagehide", leave);
      window.addEventListener("pageshow", restore);
    }
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", back);
      conn.close();
      connection.current = null;
      setPeers([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.room, token, p.trackTabs]);

  const focusKey = p.focus ? `${p.focus.item}|${p.focus.doing}` : "";
  useEffect(() => {
    connection.current?.setFocus(focus.current);
  }, [focusKey]);

  const announce = useCallback((event: PresenceEvent) => connection.current?.announce(event), []);
  return { peers, announce };
}
