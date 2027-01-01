// Số phiên bản đang chạy: bản cài Windows (nếu có) và bản giao diện web (ngày giờ phát hành)
import { useEffect, useState } from "react";
import { isDesktopApp } from "./device";

declare const __BUILD__: string;
export const webBuild = __BUILD__;

// SỬA DÒNG NÀY mỗi lần phát hành để người dùng biết bản mới có gì
export const whatsNew = "Vuốt để quay lại trên điện thoại, sửa hiển thị iPhone, hiện số phiên bản.";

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

/** Cuối trang đăng nhập: đang chạy bản nào, bản đó có gì mới */
export function VersionInfo() {
  const app = useAppVersion();
  return <footer className="version-info"><b>Phiên bản web {webBuild}{app && ` · bản cài Windows ${app}`}</b>
    <span>Mới: {whatsNew}</span><span>Ứng dụng tự cập nhật, không cần cài lại.</span></footer>;
}
