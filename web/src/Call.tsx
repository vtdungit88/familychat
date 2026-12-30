import { useEffect, useRef, useState } from "react";
import { sb, rpc, newId, type Me, type Person } from "./api";
import { ring, showWindow } from "./device";

type State = { id: string; conv: number; peer: string; video: boolean; name: string; phase: "incoming" | "outgoing" | "active" };
type Signal = { conversation_id: number; call_id: string; from_id: string; to_id: string; created_at: string;
  data: { t: "ring" | "accept" | "sdp" | "candidate" | "end"; video?: boolean; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; reason?: string } };

// STUN công khai. Muốn gọi ổn định qua 4G cần thêm máy chủ TURN (biến VITE_ICE_SERVERS, dạng JSON)
const ice: RTCIceServer[] = import.meta.env.VITE_ICE_SERVERS ? JSON.parse(import.meta.env.VITE_ICE_SERVERS)
  : [{ urls: "stun:stun.cloudflare.com:3478" }, { urls: "stun:stun.l.google.com:19302" }];

export function useCall(me: Me, people: Person[]) {
  const [state, setState] = useState<State | null>(null);
  const [muted, setMuted] = useState(false), [camOff, setCamOff] = useState(false), [note, setNote] = useState("");
  const current = useRef<State | null>(null), pc = useRef<RTCPeerConnection | null>(null), media = useRef<MediaStream | null>(null);
  const local = useRef<HTMLVideoElement>(null), remote = useRef<HTMLVideoElement>(null);
  const queue = useRef<RTCIceCandidateInit[]>([]), timer = useRef(0), started = useRef(0), names = useRef(people);
  names.current = people;
  const update = (s: State | null) => { current.current = s; setState(s); };

  const signal = async (s: State, data: Signal["data"]) => {
    const { error } = await sb.from("signals").insert({ conversation_id: s.conv, call_id: s.id, to_id: s.peer, data });
    if (error) throw new Error(error.message);
  };
  function cleanup() {
    clearTimeout(timer.current);
    pc.current?.close(); pc.current = null;
    media.current?.getTracks().forEach((t) => t.stop()); media.current = null;
    queue.current = []; started.current = 0; update(null); setMuted(false); setCamOff(false);
  }
  // người gọi ghi một dòng lịch sử vào cuộc trò chuyện
  function record(s: State, reason: string) {
    const secs = started.current ? Math.round((Date.now() - started.current) / 1000) : 0;
    const tail = started.current ? ` · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : reason === "rejected" ? " bị từ chối" : " nhỡ";
    void rpc("system_message", { conv: s.conv, body: (s.video ? "Cuộc gọi video" : "Cuộc gọi thoại") + tail }).catch(console.error);
  }
  const callerOf = useRef(false);
  function hangup() {
    const s = current.current;
    if (!s) return cleanup();
    const reason = s.phase === "incoming" ? "rejected" : "ended";
    void signal(s, { t: "end", reason }).catch(console.error);
    if (callerOf.current) record(s, reason);
    cleanup();
  }

  async function openMedia(video: boolean) {
    if (!navigator.mediaDevices) throw new Error("Gọi điện cần truy cập qua https");
    try { media.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: "user" } : false }); }
    catch { throw new Error("Hãy cho phép dùng micro/camera để gọi"); }
  }
  function peer(s: State) {
    const p = new RTCPeerConnection({ iceServers: ice });
    pc.current = p;
    media.current!.getTracks().forEach((t) => p.addTrack(t, media.current!));
    p.onicecandidate = (e) => e.candidate && void signal(s, { t: "candidate", candidate: e.candidate.toJSON() }).catch(console.error);
    p.ontrack = (e) => { if (remote.current) remote.current.srcObject = e.streams[0]; };
    p.onconnectionstatechange = () => {
      if (p.connectionState === "failed") { setNote("Hai mạng này không nối trực tiếp được (cần máy chủ TURN)"); hangup(); }
    };
    return p;
  }

  async function start(conv: number, peerId: string, video: boolean, name: string) {
    if (current.current) return;
    setNote("");
    const s: State = { id: newId(), conv, peer: peerId, video, name, phase: "outgoing" };
    try {
      await openMedia(video);
      callerOf.current = true; update(s);
      await signal(s, { t: "ring", video });
      timer.current = window.setTimeout(() => { setNote("Không có người nghe máy"); hangup(); }, 45_000);
    } catch (e) { cleanup(); setNote((e as Error).message); }
  }
  async function accept() {
    const s = current.current!;
    try {
      clearTimeout(timer.current);
      await openMedia(s.video);
      peer(s);
      const active = { ...s, phase: "active" as const };
      update(active); started.current = Date.now();
      await signal(active, { t: "accept" });
    } catch (e) { setNote((e as Error).message); hangup(); }
  }

  async function handle(x: Signal) {
    const s = current.current, d = x.data;
    if (x.from_id === me.id) { // thiết bị khác của mình đã nghe hoặc từ chối
      if (s?.phase === "incoming" && x.call_id === s.id && (d.t === "accept" || d.t === "end")) cleanup();
      return;
    }
    if (d.t === "ring") {
      if (s || Date.now() - Date.parse(x.created_at) > 40_000) return;
      callerOf.current = false;
      update({ id: x.call_id, conv: x.conversation_id, peer: x.from_id, video: !!d.video,
        name: names.current.find((p) => p.id === x.from_id)?.display_name ?? "Người thân", phase: "incoming" });
      timer.current = window.setTimeout(cleanup, 45_000);
      return;
    }
    if (!s || x.call_id !== s.id || x.from_id !== s.peer) return;
    if (d.t === "end") { if (callerOf.current) record(s, d.reason ?? "ended"); return cleanup(); }
    if (d.t === "accept" && s.phase === "outgoing") {
      clearTimeout(timer.current); started.current = Date.now();
      update({ ...s, phase: "active" });
      const p = peer(s);
      await p.setLocalDescription(await p.createOffer());
      return signal(s, { t: "sdp", sdp: p.localDescription!.toJSON() });
    }
    const p = pc.current;
    if (!p) return;
    if (d.sdp) {
      await p.setRemoteDescription(d.sdp);
      for (const c of queue.current.splice(0)) await p.addIceCandidate(c);
      if (d.sdp.type === "offer") {
        await p.setLocalDescription(await p.createAnswer());
        await signal(s, { t: "sdp", sdp: p.localDescription!.toJSON() });
      }
    } else if (d.candidate) p.remoteDescription ? await p.addIceCandidate(d.candidate) : queue.current.push(d.candidate);
  }
  const handler = useRef(handle);
  handler.current = handle;

  useEffect(() => {
    let chain = Promise.resolve(); // xử lý tín hiệu đúng thứ tự
    const feed = (x: Signal) => { chain = chain.then(() => handler.current(x)).catch(console.error); };
    const ch = sb.channel("signals").on("postgres_changes", { event: "INSERT", schema: "public", table: "signals" }, (e) => feed(e.new as Signal))
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // cuộc gọi đang đổ chuông khi vừa mở ứng dụng
        void sb.from("signals").select("*").gt("created_at", new Date(Date.now() - 40_000).toISOString()).order("id").then((r) => {
          const rows = (r.data ?? []) as Signal[];
          const done = new Set(rows.filter((x) => x.data.t === "end" || x.data.t === "accept").map((x) => x.call_id));
          rows.filter((x) => x.data.t === "ring" && x.to_id === me.id && !done.has(x.call_id)).forEach(feed);
        });
      });
    return () => { cleanup(); void sb.removeChannel(ch); };
  }, [me.id]);

  useEffect(() => { if (local.current) local.current.srcObject = media.current; }, [state?.phase]);
  useEffect(() => {
    if (state?.phase !== "incoming") return;
    showWindow(); return ring();
  }, [state?.phase]);

  const toggle = (kind: "audio" | "video", off: boolean) => media.current?.getTracks().filter((t) => t.kind === kind).forEach((t) => (t.enabled = !off));

  const view = <>
    {note && <button className="toast" onClick={() => setNote("")}>{note} ✕</button>}
    {state && <div className="call" role="dialog" aria-label="Cuộc gọi">
      <video ref={remote} autoPlay playsInline className="remote" />
      {state.video && state.phase !== "incoming" && <video ref={local} autoPlay playsInline muted className="local" />}
      <h2>{state.name}</h2>
      <p>{state.phase === "incoming" ? (state.video ? "Gọi video đến…" : "Cuộc gọi đến…") : state.phase === "outgoing" ? "Đang đổ chuông…" : "Đang trong cuộc gọi"}</p>
      <div className="controls">
        {state.phase === "incoming" ? <><button className="accept" onClick={accept}>Nghe</button><button className="end" onClick={hangup}>Từ chối</button></> : <>
          <button onClick={() => { toggle("audio", !muted); setMuted(!muted); }}>{muted ? "Bật mic" : "Tắt mic"}</button>
          {state.video && <button onClick={() => { toggle("video", !camOff); setCamOff(!camOff); }}>{camOff ? "Bật camera" : "Tắt camera"}</button>}
          <button className="end" onClick={hangup}>Kết thúc</button></>}
      </div>
    </div>}
  </>;
  return { start, view };
}
