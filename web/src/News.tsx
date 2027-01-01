// "Thông báo FamilyChat": tin ngắn mỗi khi có cập nhật đáng biết, hiện trong danh sách trò chuyện như một tin nhắn
import { useState } from "react";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { icon } from "./api";

// Mỗi lần có thay đổi người dùng cần biết: THÊM một dòng vào cuối, id tăng dần, viết ngắn
export const news = [
  { id: 1, date: "01/01", text: "Trên điện thoại, vuốt sang phải để quay lại. Số phiên bản nằm dưới mục Cài đặt." },
];
const latest = news[news.length - 1];
const KEY = "fc-news";
const seen = () => { try { return Number(localStorage.getItem(KEY) ?? 0); } catch { return latest.id; } };

export function useNews() {
  const [read, setRead] = useState(seen);
  return { unread: news.filter((n) => n.id > read).length,
    markRead: () => { setRead(latest.id); try { localStorage.setItem(KEY, String(latest.id)); } catch { /* chỉ nhớ đến khi đóng */ } } };
}

export function NewsRow({ unread, on, open }: { unread: number; on: boolean; open: () => void }) {
  return <button className={on ? "row on" : "row"} onClick={open}>
    <Avatar src={icon} label="F" />
    <span className="grow"><span className="name">Thông báo FamilyChat</span><span className="preview">{latest.text}</span></span>
    <span className="meta"><time>{latest.date}</time>{unread > 0 && <em>{unread}</em>}</span></button>;
}

export function NewsPage({ back }: { back: () => void }) {
  return <div className="page">
    <div className="bar chat-head"><button className="back" onClick={back} aria-label="Quay lại"><Icon name="back" /></button>
      <div className="grow"><b>Thông báo FamilyChat</b></div></div>
    <div className="scroll msgs">{news.map((n) => <div className="msg" key={n.id}><span className="text">{n.text}</span><time>{n.date}</time></div>)}</div>
  </div>;
}
