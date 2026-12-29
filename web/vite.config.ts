import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// VITE_BASE=/ khi dùng tên miền riêng; /ten-repo/ khi dùng địa chỉ github.io
export default defineConfig({ plugins: [react()], base: process.env.VITE_BASE ?? "./" });
