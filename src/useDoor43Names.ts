import { useCallback, useEffect, useState } from "react";
import { door43Person } from "./dcs/door43People";
import { onPhotosChanged } from "./dcs/photos";
import { mentionedLogins, nameMentions } from "./domain/mentionNames";

const isName = (who: string) => /\s/.test(who.trim());

/**
 * How a screen names people: the name each one goes by on Door43, read once per person, and «@login» until it is read
 * or when Door43 has none. A person Door43 could not name comes back as their login, exactly: that is no name. «Ana»
 * for «ana» is a name. Something with a space in it is a name already (a checker brought from translationCore): it is
 * said as it is, without asking.
 */
export function useDoor43Names(logins: readonly (string | undefined)[]): (login: string) => string {
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});
  // Read again once somebody is signed in: asked before that, Door43 named nobody, and the screen kept «@login».
  const [signedIn, setSignedIn] = useState(0);
  useEffect(() => onPhotosChanged(() => setSignedIn((n) => n + 1)), []);
  const wanted = [...new Set(logins.filter((login): login is string => Boolean(login) && !isName(login!)))].sort().join("|");
  useEffect(() => {
    let live = true;
    for (const login of wanted ? wanted.split("|") : []) {
      void door43Person(login).then((found) => live && found.name && found.name !== login && setNames((prev) => (prev[login.toLowerCase()] === found.name ? prev : { ...prev, [login.toLowerCase()]: found.name })));
    }
    return () => {
      live = false;
    };
  }, [wanted, signedIn]);
  return useCallback((login: string) => names[login.toLowerCase()] ?? (isName(login) ? login : `@${login}`), [names]);
}

/** Lines the app wrote with «@login» in them (a decision card, who a wait is for), as a screen says them. */
export function useNamedMentions(texts: readonly string[]): (text: string) => string {
  const nameOf = useDoor43Names(texts.flatMap(mentionedLogins));
  return useCallback((text: string) => nameMentions(text, nameOf), [nameOf]);
}
