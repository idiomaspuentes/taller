/** «¿No es usted?»: the account Door43 just signed in is not this person's; leave it and offer the password way. */
export function notYou(a: {
  signOut: () => void;
  setSession: (s: null) => void;
  setEnteredAs: (u: null) => void;
  setStartWithPassword: (v: boolean) => void;
  openSignIn: () => void;
}): void {
  a.signOut();
  a.setSession(null);
  a.setEnteredAs(null);
  a.setStartWithPassword(true);
  a.openSignIn();
}
