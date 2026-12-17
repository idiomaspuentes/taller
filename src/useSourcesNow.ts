import { useEffect, useState } from "react";
import { loadSession, type GtSession } from "./dcs/auth";
import { currentShas } from "./dcs/sourceVersions";
import { readGitBlob } from "./dcs/pulls";
import { dcsConfig } from "./dcs/config";
import { scopeKey } from "./domain/scope";
import { changeSignature, inPortion, mergeChanges, sourceDelta, sourcePieces, type Change, type Portion } from "./domain/sourceChanges";
import { stampKey, type SourceStamp } from "./domain/sourceVersions";

// Share immutable versions between all cards of a book, including historical ones.
function cache<T>(limit: number) {
  const map = new Map<string, Promise<T>>();
  return (key: string, read: () => Promise<T>) => {
    const hit = map.get(key);
    if (hit) return hit;
    if (map.size >= limit) map.delete(map.keys().next().value!);
    const next = read().catch(error => {
      if (map.get(key) === next) map.delete(key);
      throw error;
    });
    map.set(key, next);
    return next;
  };
}

const texts = cache<ReturnType<typeof sourcePieces>>(16);
const deltas = cache<ReturnType<typeof sourceDelta>>(64);

async function compare(session: GtSession, stamp: SourceStamp) {
  const file = stampKey(stamp);
  const key = JSON.stringify([session.host, session.username, file, stamp.kind]);
  const current = (await currentShas(session, [stamp]))[file];
  if (!current) throw Error("Missing source version");
  if (stamp.sha === current) return [];
  const [owner, repo] = stamp.repo.split("/");
  const read = (sha: string) => texts(key + sha, async () => {
    if (!owner || !repo || !/^[a-f0-9]{40,64}$/i.test(sha)) throw Error("Invalid source version");
    const raw = await readGitBlob(dcsConfig(session.host), owner, repo, sha, session.token);
    if (!raw.trim()) throw Error("Empty source");
    return sourcePieces(stamp.kind, stamp.path, raw);
  });
  return deltas(key + stamp.sha + current, async () => {
    const [before, after] = await Promise.all([read(stamp.sha), read(current)]);
    return sourceDelta(before, after);
  });
}

type Input = { stamp: SourceStamp; step: string };
type Result = { key: string; changes: Change[]; incomplete: boolean; signature: string };
export function useSourceChanges(noted: Input[], portion: Portion, task: string, login: string, revision?: object) {
  const [result, setResult] = useState<Result>();
  const [ack, setAck] = useState("");
  const [failed, setFailed] = useState(false);
  const session = noted.length ? loadSession() : null;
  const storage = "taller.source-review:" + scopeKey() + JSON.stringify([session?.host, login.toLowerCase(), task]);
  const key = JSON.stringify([storage, portion, noted]);
  useEffect(() => {
    if (!session?.token || !noted.length) return;
    let live = true;
    let incomplete = false;
    void Promise.all(noted.map(async ({ stamp, step }) => {
      try {
        const rows = inPortion(stamp.kind, portion, await compare(session, stamp));
        return rows.map(row => ({ ...row, kind: stamp.kind, file: stampKey(stamp), steps: [step] }));
      } catch {
        incomplete = true;
        return [];
      }
    })).then(async groups => {
      const changes = mergeChanges(groups.flat());
      const signature = changes.length ? await changeSignature(changes).catch(() => "") : "";
      if (!live) return;
      setResult({ changes, key, incomplete, signature });
      try { setAck(localStorage.getItem(storage) ?? ""); } catch { setAck(""); }
      setFailed(false);
    });
    const sync = (event: StorageEvent) => { if (event.key === storage) setAck(event.newValue ?? ""); };
    window.addEventListener("storage", sync);
    return () => { live = false; window.removeEventListener("storage", sync); };
    // Equivalent cards are recreated on board refresh. Recheck the head, sharing tree reads across cards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, session?.token, revision]);
  const data = result?.key === key ? result : undefined;
  const signature = data?.signature;
  return {
    changes: data?.changes ?? [],
    incomplete: data?.incomplete,
    attended: !!signature && ack === signature,
    failed,
    acknowledge() {
      try {
        if (data?.incomplete || !signature) throw Error("No comparison signature");
        localStorage.setItem(storage, signature);
        setAck(signature);
        return true;
      } catch { setFailed(true); return false; }
    },
  };
}
