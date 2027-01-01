import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// VITE_BASE=/ khi dùng tên miền riêng; /ten-repo/ khi dùng địa chỉ github.io
// dịch cho cả iPhone chưa cập nhật iOS mới (từ iOS 14)
// số bản giao diện: ngày.tháng giờ:phút theo giờ Việt Nam lúc phát hành
const t = new Date(Date.now() + 7 * 3600_000).toISOString();
const build = `${t.slice(8, 10)}.${t.slice(5, 7)} ${t.slice(11, 16)}`;

export default defineConfig({ define: { __BUILD__: JSON.stringify(build) }, plugins: [react()], base: process.env.VITE_BASE ?? "./", build: { target: ["es2020", "safari14", "chrome87"] } });
