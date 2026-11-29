import type { SignInNotice } from "../signInReturn";

/** What the sign-in screen needs to decide how to draw itself. Pure: no storage, no browser. */
export type SignInViewInput = {
  /** Signing in with Door43 is offered from this page and server. */
  available: boolean;
  sessionExpired: boolean;
  /** The person already touched something on this page load (typing a draft, say): do not pull them away. */
  interacted: boolean;
  notice: SignInNotice | null;
  /** This browser has signed in with Door43 before: the "you will be asked to authorize" hint is no news. */
  door43Done: boolean;
  signedOut: boolean;
};
export type SignInViewResult = {
  /** The one filled button. */
  primary: "door43" | "password";
  passwordOpen: boolean;
  message: "signIn.door43Failed" | "signIn.otherBrowser" | "signIn.unfinished" | "signIn.expired" | null;
  authorizeHint: boolean;
  otherPerson: boolean;
  /** "Entrar con Door43" as a plain link, with the note that this screen will open again. */
  door43Link: boolean;
};

const door43First = (door43Done: boolean, rest: Partial<SignInViewResult>): SignInViewResult => ({
  primary: "door43",
  passwordOpen: false,
  message: null,
  authorizeHint: !door43Done,
  otherPerson: false,
  door43Link: false,
  ...rest,
});

/** The first row of the table in the plan that applies wins. */
export function signInView(i: SignInViewInput): SignInViewResult {
  const passwordOnly = (message: SignInViewResult["message"]): SignInViewResult => ({
    primary: "password",
    passwordOpen: true,
    message,
    authorizeHint: false,
    otherPerson: false,
    door43Link: false,
  });
  if (!i.available) return passwordOnly(i.sessionExpired ? "signIn.expired" : null);
  if (i.notice === "failed") return door43First(i.door43Done, { passwordOpen: true, message: "signIn.door43Failed" });
  if (i.notice === "unfinished") return door43First(i.door43Done, { passwordOpen: true, message: "signIn.unfinished" });
  if (i.notice === "lost") return door43First(i.door43Done, { message: "signIn.otherBrowser" });
  if (i.sessionExpired && i.interacted) return { ...passwordOnly("signIn.expired"), door43Link: true };
  if (i.sessionExpired) return door43First(i.door43Done, { message: "signIn.expired" });
  if (i.signedOut) return door43First(i.door43Done, { otherPerson: true });
  return door43First(i.door43Done, {});
}

/** `pageshow` handler: coming back from Door43 restores this page from the cache, still "busy"; it must respond. */
export function clearBusyOnRestore(clear: () => void): (e: { persisted: boolean }) => void {
  return (e) => {
    if (e.persisted) clear();
  };
}

/**
 * Wraps a one-shot read (a notice that is consumed when taken) so every call returns the first answer.
 * StrictMode runs initializers twice; the second run would otherwise see nothing.
 */
export function createNoticeOnce<T>(take: () => T): () => T {
  let done = false;
  let value!: T;
  return () => {
    if (!done) {
      value = take();
      done = true;
    }
    return value;
  };
}
