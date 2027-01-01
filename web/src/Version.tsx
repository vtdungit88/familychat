// Số phiên bản đang chạy: bản cài Windows (nếu có) và bản giao diện web (ngày giờ phát hành)
import { useEffect, useState } from "react";
import { isDesktopApp } from "./device";

declare const __BUILD__: string;
export const webBuild = __BUILD__;

export function useAppVersion() {
  const [app, setApp] = useState("");
  useEffect(() => {
    if (!isDesktopApp) return;
    const d = (window as any).familyDesktop;
    if (!d?.version) return setApp("cũ");
    void d.version().then(setApp, () => setApp("cũ"));
  }, []);
  return app;
}

export function VersionTag() {
  const app = useAppVersion();
  return <span className="ver">{app && <b>Win {app}</b>}<span>Web {webBuild}</span></span>;
}
