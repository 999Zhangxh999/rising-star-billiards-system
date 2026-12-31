import { defineConfig } from '@tarojs/cli'
import path from 'node:path'

export default defineConfig({
  projectName: 'rising-star',
  date: '2026-12-29',
  designWidth: 750,
  deviceRatio: { 750: 1 },
  sourceRoot: 'src',
  outputRoot: 'dist',
  framework: 'react',
  compiler: { type: 'webpack5', prebundle: { enable: false } },
  cache: { enable: false },
  plugins: ['@tarojs/plugin-framework-react', '@tarojs/plugin-platform-weapp'],
  defineConstants: {
    API_ORIGIN: JSON.stringify(process.env.API_ORIGIN || 'http://127.0.0.1:18080'),
  },
  alias: { '@star/api': path.resolve(__dirname, '../../../packages/api/src') },
  mini: {
    compile: { include: [path.resolve(__dirname, '../../../packages/api/src')] },
  },
})
