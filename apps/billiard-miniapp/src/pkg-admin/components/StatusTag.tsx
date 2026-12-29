import { Text, View } from '@tarojs/components'
import './StatusTag.css'

export type TagTone = 'neutral' | 'success' | 'warn' | 'danger'

export default function StatusTag({ text, tone = 'neutral' }: { text: string; tone?: TagTone }) {
  return <View className={`adm-tag adm-tag-${tone}`}><Text>{text}</Text></View>
}
