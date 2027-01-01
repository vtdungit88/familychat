import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// VITE_BASE=/ khi dùng tên miền riêng; /ten-repo/ khi dùng địa chỉ github.io
// dịch cho cả iPhone chưa cập nhật iOS mới (từ iOS 14)
export default defineConfig({ plugins: [react()], base: process.env.VITE_BASE ?? "./", build: { target: ["es2020", "safari14", "chrome87"] } });
