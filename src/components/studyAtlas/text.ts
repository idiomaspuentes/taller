import { useT, type MessageKey } from "../../i18n/messages";

export function useAtlasText() {
  const t = useT();
  return (key: string) => t(`atlas.${key}` as MessageKey);
}
