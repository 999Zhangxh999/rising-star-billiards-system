/// <reference types="vite/client" />

export const storeMode = import.meta.env.VITE_STORE_MODE === 'onsite'
export const environmentLabel = storeMode ? '门店现场营业 · 线上预约关闭' : '联调环境 · 模拟押金支付'
