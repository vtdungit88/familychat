// Những việc riêng cho điện thoại: chiều cao đúng với bàn phím iPhone, vuốt để quay lại
import { useEffect, useRef } from "react";

export const isPhone = () => matchMedia("(max-width:760px)").matches;

/** iPhone không thu trang lại khi bàn phím hiện lên, nên tự đo phần còn nhìn thấy */
function fit() {
  const v = window.visualViewport, root = document.documentElement;
  if (v && v.scale > 1.01) return; // đang phóng to bằng hai ngón thì để yên
  const height = v?.height ?? window.innerHeight;
  root.style.setProperty("--app-height", `${Math.round(height)}px`);
  root.style.setProperty("--app-top", `${Math.round(v?.offsetTop ?? 0)}px`);
  root.classList.toggle("kb", window.innerHeight - height > 120);
}
fit();
window.visualViewport?.addEventListener("resize", fit);
window.visualViewport?.addEventListener("scroll", fit);
window.addEventListener("resize", fit);
window.addEventListener("orientationchange", () => setTimeout(fit, 300));

/** Vuốt sang phải để quay lại như Zalo; nút quay lại của Android và cử chỉ mép của Safari cũng đóng màn hình con */
export function useBack(app: React.RefObject<HTMLElement | null>, detail: boolean, back: () => void) {
  const go = useRef(back);
  go.current = back;

  useEffect(() => {
    if (!isPhone()) return;
    if (detail && !history.state?.fc) history.pushState({ fc: 1 }, "");
    else if (!detail && history.state?.fc) history.back();
  }, [detail]);
  useEffect(() => {
    const pop = () => { if (!history.state?.fc) go.current(); };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  useEffect(() => {
    const root = app.current, main = root?.querySelector<HTMLElement>(":scope > .main");
    if (!root || !main || !detail) return;
    let x = 0, y = 0, dx = 0, started = 0, state: "off" | "maybe" | "drag" = "off";
    const reset = () => { state = "off"; root.classList.remove("swiping"); main.style.transform = main.style.transition = ""; };
    const start = (e: TouchEvent) => {
      const busy = (e.target as Element).closest("input,textarea,select,video,audio,.tools-bar,.picker,.sheet-back");
      if (e.touches.length !== 1 || busy || !isPhone()) return;
      x = e.touches[0].clientX; y = e.touches[0].clientY; dx = 0; started = e.timeStamp; state = "maybe";
    };
    const move = (e: TouchEvent) => {
      if (state === "off") return;
      dx = e.touches[0].clientX - x;
      const dy = Math.abs(e.touches[0].clientY - y);
      if (state === "maybe") {
        if (dy > 10 && dy > dx) { state = "off"; return; } // đang cuộn dọc
        if (dx < 12 || dx < dy * 1.5) return;
        state = "drag"; root.classList.add("swiping");
      }
      e.preventDefault();
      main.style.transform = `translateX(${Math.max(0, dx)}px)`;
    };
    const end = (e: TouchEvent) => {
      if (state !== "drag") { state = "off"; return; }
      const done = e.type === "touchend" && (dx > main.clientWidth * 0.33 || (dx > 50 && dx / (e.timeStamp - started) > 0.5));
      state = "off";
      main.style.transition = "transform .18s ease-out";
      main.style.transform = `translateX(${done ? "100%" : "0"})`;
      window.setTimeout(() => { reset(); if (done) go.current(); }, 190);
    };
    main.addEventListener("touchstart", start, { passive: true });
    main.addEventListener("touchmove", move, { passive: false });
    main.addEventListener("touchend", end);
    main.addEventListener("touchcancel", end);
    return () => { reset(); main.removeEventListener("touchstart", start); main.removeEventListener("touchmove", move);
      main.removeEventListener("touchend", end); main.removeEventListener("touchcancel", end); };
  }, [app, detail]);
}
