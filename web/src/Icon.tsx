// Bộ biểu tượng nét đơn giản, vẽ riêng cho FamilyChat
const paths = {
  cloud: "M7 18a4.500 4.500 0 0 1-.5-9 6 6 0 0 1 11.500 1.500A3.800 3.800 0 0 1 17.500 18z",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
  chat: "M4 5h16v11H9l-5 4z",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.5 20c0-3.500 3-5.500 6.500-5.500s6.500 2 6.500 5.500M16 4.500a3.500 3.500 0 0 1 0 6.500M17.500 14.800c2.500.6 4 2.500 4 5.200",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM9 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z",
  phone: "M6 3h3l2 5-2.500 1.500a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z",
  video: "M3 6h12v12H3zM15 10.500l6-3.500v10l-6-3.500",
  smile: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 14.500c2 2.500 6 2.500 8 0M9 9.500v.5M15 9.500v.5",
  sticker: "M4 4h16v10l-6 6H4zM20 14h-6v6M8 9v.5M13 9v.5M8 13c1.500 1.300 3 1.300 4.500 0",
  image: "M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5M15.500 8.500v.5",
  clip: "M8 12.500l6.500-6.500a3 3 0 0 1 4.300 4.300l-8 8a5 5 0 0 1-7-7l8-8",
  camera: "M3 8h4l2-3h6l2 3h4v11H3zM12 10a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z",
  mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  pin: "M12 21s7-6 7-11.500a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 7a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z",
  send: "M3 4l18 8-18 8 3-8zM6 12h8",
  back: "M15 5l-7 7 7 7",
  plus: "M12 5v14M5 12h14",
  stop: "M6 6h12v12H6z",
  card: "M3 5h18v14H3zM8.500 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5.500 16c.5-1.800 5.500-1.800 6 0M14 10h4M14 14h4",
  crop: "M7 3v14h14M3 7h14v14",
  bolt: "M13 3L5 14h6l-1 7 8-11h-6z",
  more: "M5 12h.5M12 12h.5M19 12h.5",
};
export const Icon = ({ name, size = 26 }: { name: keyof typeof paths; size?: number }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} /></svg>;
