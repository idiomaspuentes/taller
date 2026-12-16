import { Component, type ReactNode } from "react";
import { useT } from "../i18n/messages";

function Unavailable() {
  const t = useT();
  return <p role="status">{t("release.resource")}</p>;
}

// Scope failures to a single optional panel. Never replace the surrounding editor.
export class ResourceBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Unavailable /> : this.props.children; }
}
