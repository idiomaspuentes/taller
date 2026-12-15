import { useEffect, useMemo, useState } from "react";
import { Bell, BellOff, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNotificationPermission } from "../browserNotifications";
import { useT } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { appName } from "../brand";
import { loadSession } from "../dcs/auth";
import { browserPushDeps, disablePush, enablePush, pushState, reminderPrefs, setReminderPrefs, usualSlotHere, type PushState, type ReminderPrefs } from "../push";
import { slotLabel } from "../domain/usualHour";
import { explainError } from "../dcs/userError";

export function NotificationHelp() {
  const t = useT();
  const app = appName(useUiLanguage());
  return (
    <details className="notification-help">
      <summary>{t("bn.help")}</summary>
      <p>{t("bn.helpDevice").replace("{menu}", t("menu.notifications")).replace("{closed}", t("bn.closedTitle")).replace("{enable}", t("bn.enableDevice"))}</p>
      <p><strong>Android</strong> · {t("bn.helpAndroid").replace("{app}", app)}</p>
      <p><strong>Samsung</strong> · {t("bn.helpSamsung").replace("{app}", app)}</p>
      <p><strong>iPhone</strong> · {t("bn.helpIos").replaceAll("{app}", app)}</p>
    </details>
  );
}

/**
 * The daily reminder (see domain/reminder.ts): on or off, and when: at the half hour the person usually comes in
 * (learned on this device, `domain/usualHour.ts`) or at an hour they choose. Kept on the device and told to the
 * Worker at once. Only where the device receives notices with the app closed: that is how the reminder arrives.
 */
export function ReminderSettings() {
  const t = useT();
  const [prefs, setPrefs] = useState<ReminderPrefs>(reminderPrefs);
  const usual = useMemo(usualSlotHere, []);
  const change = (next: ReminderPrefs) => {
    setPrefs(next);
    const session = loadSession();
    if (session) void setReminderPrefs(next, session).catch(() => undefined);
  };
  return (
    <div className="browser-notify__remind">
      <p className="role-mode-toggle__hint">{t("bn.remindTitle")}</p>
      <label className="browser-notify__check">
        <input type="checkbox" checked={prefs.on} onChange={(e) => change({ ...prefs, on: e.target.checked })} />
        {t("bn.remindOn")}
      </label>
      {prefs.on ? (
        <>
          <label className="browser-notify__check">
            <input type="radio" name="remind-when" checked={prefs.auto} onChange={() => change({ ...prefs, auto: true })} />
            {t("bn.remindUsual")}
          </label>
          {prefs.auto ? (
            <p className="browser-notify__note">
              {usual !== null ? t("bn.remindUsualKnown").replace("{time}", slotLabel(usual)) : t("bn.remindUsualLearning").replace("{time}", `${prefs.hour}:00`)}
            </p>
          ) : null}
          <label className="browser-notify__check">
            <input type="radio" name="remind-when" checked={!prefs.auto} onChange={() => change({ ...prefs, auto: false })} />
            {t("bn.remindFixed")}
          </label>
          {!prefs.auto ? (
            <label className="browser-notify__hour">
              <span>{t("bn.remindHour")}</span>
              <select value={prefs.hour} onChange={(e) => change({ ...prefs, hour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {`${hour}:00`}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </>
      ) : null}
      <p className="browser-notify__note">{t("bn.remindNote")}</p>
    </div>
  );
}

/**
 * "Avisos del navegador": asks Notification permission only on click.
 * Local to this browser; no DCS scope involved.
 */
export function BrowserNotifyToggle() {
  const t = useT();
  const { permission, request } = useNotificationPermission();
  const [asking, setAsking] = useState(false);
  const pushDeps = useMemo(() => browserPushDeps(), []);
  const [push, setPush] = useState<PushState>("unsupported");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState("");
  useEffect(() => {
    void pushState(pushDeps).then(setPush);
  }, [pushDeps, permission]);

  async function togglePush(on: boolean) {
    const session = loadSession();
    if (!session) return;
    setPushBusy(true);
    setPushError("");
    try {
      setPush(on ? await enablePush(pushDeps, session) : await disablePush(pushDeps, session));
    } catch (err) {
      setPushError(explainError(err));
    } finally {
      setPushBusy(false);
    }
  }

  return (
    <div className="browser-notify" data-state={permission}>
      <p className="role-mode-toggle__hint">{t("bn.title")}</p>
      {permission === "unsupported" ? (
        <p className="browser-notify__note">
          <BellOff className="size-3.5" aria-hidden />
          {t("bn.unsupported")}
        </p>
      ) : null}
      {permission === "default" ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="browser-notify__btn"
            disabled={asking}
            onClick={async () => {
              setAsking(true);
              try {
                await request();
              } finally {
                setAsking(false);
              }
            }}
          >
            <Bell className="size-3.5" aria-hidden />
            {asking ? t("bn.waiting") : t("bn.enable")}
          </Button>
          <p className="browser-notify__note">
            {t("bn.enableNote")}
          </p>
        </>
      ) : null}
      {permission === "granted" ? (
        <p className="browser-notify__note browser-notify__note--on" aria-live="polite">
          <BellRing className="size-3.5" aria-hidden />
          {t("bn.on")}
        </p>
      ) : null}
      {permission === "denied" ? (
        <p className="browser-notify__note" aria-live="polite">
          <BellOff className="size-3.5" aria-hidden />
          {t("bn.denied")}
        </p>
      ) : null}
      {push !== "unsupported" ? (
        <div className="browser-notify__push">
          <p className="role-mode-toggle__hint">{t("bn.closedTitle")}</p>
          {push === "off" ? (
            <>
              <Button type="button" size="sm" variant="outline" className="browser-notify__btn" disabled={pushBusy} onClick={() => void togglePush(true)}>
                <Bell className="size-3.5" aria-hidden />
                {pushBusy ? t("bn.activating") : t("bn.enableDevice")}
              </Button>
              <p className="browser-notify__note">{t("bn.deviceNote")}</p>
            </>
          ) : null}
          {push === "on" ? (
            <>
              <p className="browser-notify__note browser-notify__note--on" aria-live="polite">
                <BellRing className="size-3.5" aria-hidden />
                {t("bn.deviceOn")}
              </p>
              <Button type="button" size="sm" variant="ghost" disabled={pushBusy} onClick={() => void togglePush(false)}>
                {t("bn.disable")}
              </Button>
              <ReminderSettings />
            </>
          ) : null}
          {push === "denied" ? (
            <p className="browser-notify__note" aria-live="polite">
              <BellOff className="size-3.5" aria-hidden />
              {t("bn.deviceDenied")}
            </p>
          ) : null}
          {pushError ? (
            <p className="browser-notify__note" role="alert">
              {pushError}
            </p>
          ) : null}
        </div>
      ) : null}
      <NotificationHelp />
    </div>
  );
}
