import { ConfigProvider, theme } from 'antd'
import { createContext, useContext, useState, type ComponentProps } from 'react'

const themes = [
  ['white','白色','云白','#176452','#f3f6f8','#162b32'],
  ['black','黑色','墨夜','#58bfa6','#121619','#0c0e10'],
  ['red','红色','石榴','#ac383d','#faf4f3','#401d26'],
  ['green','绿色','松柏','#147059','#edf5ef','#103a30'],
  ['blue','蓝色','海湾','#275fbc','#eff4fb','#142e58'],
]
const Palette = createContext({id:'white',change: (_id:string) => {}})
export function Appearance({locale,children}:ComponentProps<typeof ConfigProvider>) {
  const [id,set] = useState(() => localStorage.getItem('counter-theme') || 'white')
  const [key,,,accent,bg,nav] = themes.find(t=>t[0]===id) ?? themes[0]
  const dark = key==='black'
  const change = (next:string) => { localStorage.setItem('counter-theme',next); set(next) }
  const vars = {accent,bg,nav,surface:dark?'#1d2327':'#fff',ink:dark?'#eff3f6':'#192730',
    muted:dark?'#adb9c0':'#65757e',line:dark?'#364047':'#dfe7e9'}
  for (const [name,value] of Object.entries(vars)) document.documentElement.style.setProperty('--'+name,value)
  document.documentElement.dataset.theme=key
  return <Palette.Provider value={{id:key,change}}>
    <ConfigProvider locale={locale} theme={{algorithm:dark?theme.darkAlgorithm:theme.defaultAlgorithm,
      token:{colorPrimary:accent,borderRadius:8,controlHeight:36,colorBgContainer:vars.surface}}}>
      {children}
    </ConfigProvider>
  </Palette.Provider>
}

export function Settings() {
  const {id,change} = useContext(Palette)
  return <section className="panel"><h2>系统颜色主题</h2><p>选择后立即生效，保存在这台吧台电脑的浏览器中。</p>
    <div className="swatches">{themes.map(([key,label,name,accent,bg,nav]) =>
      <button key={key} aria-pressed={id===key} onClick={()=>change(key)}>
        <span style={{background:bg,borderLeft:'32px solid '+nav}}><i style={{background:accent}}/></span>
        {name} · {label} {id===key?'✓':''}
      </button>)}</div>
  </section>
}
