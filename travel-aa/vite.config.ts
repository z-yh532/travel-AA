/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';

// 线上正式站点：预览/本地开发也直接连它，避免和本机内存库分成两套数据，
// 这样在这里建的群、复制出的邀请链接，手机和别的设备都能真正加入。
const PROD_ORIGIN = 'https://daily-aa-ledger-scgojwsy5y9.qoder.zone';

const cloudProxy: Record<string, ProxyOptions> = {
  '/functions/v1/app': {
    target: PROD_ORIGIN,
    changeOrigin: true,
    secure: true,
    // 线上网关会校验请求来源，转发时改写成正式域名，否则被 origin_forbidden 拦截
    headers: { origin: PROD_ORIGIN, referer: `${PROD_ORIGIN}/` },
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: cloudProxy,
  },
  preview: {
    host: true,
    proxy: cloudProxy,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
