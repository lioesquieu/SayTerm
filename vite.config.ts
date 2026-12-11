import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// 构建产物为单个 index.html，可双击直接打开，断网可用
export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    outDir: "dist",
  },
});
