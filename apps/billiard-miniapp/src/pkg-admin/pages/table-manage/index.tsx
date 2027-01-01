import { MAHJONG_ROOM, tableName } from '@star/api'
import { useState } from 'react'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Button, Input, Text, View } from '@tarojs/components'
import type { Table, TableInput } from '@star/api'
import { api } from '../../../services/request'
import { describeError } from '../../api/admin'
import AdminTabs from '../../components/AdminTabs'
import StatusTag, { type TagTone } from '../../components/StatusTag'
import { tableStatusLabel } from '../../utils/money'
import './index.css'

function toneOf(status: Table['status']): TagTone {
  if (status === 'DISABLED') return 'danger'
  if (status === 'IN_USE_REGULAR' || status === 'IN_USE_GROUP') return 'success'
  if (status === 'RESERVED') return 'warn'
  return 'neutral'
}

function parsePercent(value: string): number | null {
  const n = Number(value)
  return value.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null
}

function changedFields(current: Table, draft: { code: string; type: string; mapX: string; mapY: string }): Partial<TableInput> {
  const patch: Partial<TableInput> = {}
  const code = draft.code.trim()
  const type = draft.type.trim()
  const mapX = parsePercent(draft.mapX)
  const mapY = parsePercent(draft.mapY)
  if (code !== current.code) patch.code = code
  if (type !== current.type) patch.type = type
  if (mapX !== null && mapX !== current.mapX) patch.mapX = mapX
  if (mapY !== null && mapY !== current.mapY) patch.mapY = mapY
  return patch
}

export default function TableManage() {
  const router = useRouter()
  const [items, setItems] = useState<Table[]>([])
  const [busy, setBusy] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ code: '', type: '星牌斯诺克', mapX: '50', mapY: '50' })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({ code: '', type: '', mapX: '', mapY: '' })

  const [rateId,setRateId]=useState('')
  const [price,setPrice]=useState('')
  async function changeRate(t: Table) {
    if (busy) return
    setBusy(true)
    try {
      const value=price.trim()
      if (!/^[0-9]{1,6}([.][0-9]{1,2})?$/.test(value) || Number(value)<=0) {
        Taro.showToast({title:'请输入正数，最多两位小数',icon:'none'})
        return
      }
      const confirmation = await Taro.showModal({
        title:t.type+' · ¥'+value+'/小时',
        content:'适用于同类型所有场地。仅影响之后的开台和换入，已有计费时段保留原价。',
      })
      if (!confirmation.confirm) return
      await api.admin.hourlyRate(t.id,value)
      setRateId("")
      await load()
      Taro.showToast({title:'单价已更新',icon:'success'})
    } catch (error) { Taro.showToast({title:describeError(error),icon:'none'}) }
    finally { setBusy(false) }
  }

  async function load() {
    try {
      const board = await api.admin.tables()
      setItems(board.items)
    } catch (error) {
      Taro.showToast({ title: describeError(error), icon: 'none' })
    }
  }
  useDidShow(() => { void load() })

  async function create() {
    const mapX = parsePercent(form.mapX)
    const mapY = parsePercent(form.mapY)
    const code = form.code.trim()
    const type = form.type.trim()
    if (!code || code.length > 16 || !type || type.length > 32 || mapX === null || mapY === null) {
      Taro.showToast({ title: '请检查编号、类型与 0-100 坐标', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      await api.admin.createTable({ code, type, mapX, mapY })
      setForm({ code: '', type: '星牌斯诺克', mapX: '50', mapY: '50' })
      setShowAdd(false)
      await load()
      Taro.showToast({ title: '球台已新增', icon: 'success' })
    } catch (error) {
      await load()
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  function startEdit(t: Table) {
    setEditingId(t.id)
    setEditForm({ code: t.code, type: t.type, mapX: String(t.mapX), mapY: String(t.mapY) })
  }

  async function saveEdit(t: Table) {
    const code = editForm.code.trim()
    const type = editForm.type.trim()
    const mapX = parsePercent(editForm.mapX)
    const mapY = parsePercent(editForm.mapY)
    if (!code || code.length > 16 || !type || type.length > 32 || mapX === null || mapY === null) {
      Taro.showToast({ title: '请检查编号、类型与 0-100 坐标', icon: 'none' })
      return
    }
    const patch = changedFields(t, editForm)
    if (Object.keys(patch).length === 0) {
      Taro.showToast({ title: '资料未修改', icon: 'none' })
      setEditingId(null)
      return
    }
    setBusy(true)
    try {
      await api.admin.editTable(t.id, patch)
      setEditingId(null)
      await load()
      Taro.showToast({ title: '球台资料已保存', icon: 'success' })
    } catch (error) {
      await load()
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  /** 暂停只控制线上预约，与整台停用互不覆盖。 */
  async function toggleReservationPaused(t: Table) {
    setBusy(true)
    try {
      await api.admin.setReservationPaused(t.id, !t.reservationPaused)
      await load()
      Taro.showToast({ title: t.reservationPaused ? '已恢复线上预约' : '已暂停线上预约', icon: 'success' })
    } catch (error) {
      await load()
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  /** 整台停用同时禁止预约与开台；占用中返回 409 后刷新真实台态。 */
  async function toggleEnabled(t: Table) {
    setBusy(true)
    try {
      await api.admin.setTableEnabled(t.id, !t.enabled)
      await load()
      Taro.showToast({ title: t.enabled ? '已整台停用' : '已重新启用', icon: 'success' })
    } catch (error) {
      await load()
      Taro.showToast({ title: describeError(error), icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return <View className='adm-manage'>
    <View className='adm-manage-head'>
      <Text className='adm-manage-title'>管理</Text>
      <Text className='adm-manage-note'>球台资料、两个独立开关、押金与考勤</Text>
    </View>

    <View className='adm-card'>
      <View className='adm-manage-section'>
        <Text>球台管理（{items.length} 台）</Text>
        <View className='adm-mini-btn' hoverClass='adm-manage-hover' onClick={() => setShowAdd(!showAdd)}>
          <Text>{showAdd ? '收起' : '+ 新增球台'}</Text>
        </View>
      </View>

      {showAdd && <View className='adm-form'>
        <View className='adm-form-label'>编号</View>
        <Input className='adm-form-input' value={form.code} placeholder='例如 12' onInput={e => setForm({ ...form, code: e.detail.value })} />
        <View className='adm-form-label'>类型</View>
        <Input className='adm-form-input' value={form.type} placeholder='例如 星牌斯诺克' onInput={e => setForm({ ...form, type: e.detail.value })} />
        <View className='adm-form-row'>
          <View style={{ flex: 1 }}>
            <View className='adm-form-label'>坐标 X（%）</View>
            <Input className='adm-form-input' type='digit' value={form.mapX} onInput={e => setForm({ ...form, mapX: e.detail.value })} />
          </View>
          <View style={{ flex: 1, marginLeft: 16 }}>
            <View className='adm-form-label'>坐标 Y（%）</View>
            <Input className='adm-form-input' type='digit' value={form.mapY} onInput={e => setForm({ ...form, mapY: e.detail.value })} />
          </View>
        </View>
        <Button className='adm-form-btn' disabled={busy} onClick={() => void create()}>确认新增</Button>
      </View>}

      {items.map(t => (
        <View className='adm-item' key={t.id}>
          <View className='adm-item-top'>
            <Text className='adm-item-code'>{t.code === MAHJONG_ROOM ? '麻将室' : tableName(t.code) + ' · ' + t.type}</Text>
            <StatusTag text={t.maintenance?'维修暂停':tableStatusLabel(t.status)} tone={toneOf(t.status)} />
          </View>
          <View className='adm-item-meta'>坐标 {t.mapX.toFixed(1)}% / {t.mapY.toFixed(1)}%</View>
          <View className='adm-item-top'>
            <Text>同台型时价　{t.hourlyRate?'¥'+t.hourlyRate+'/小时':'待配置'}</Text>
            <View className='adm-mini-btn' onClick={()=>{if (!busy) {setRateId(t.id);setPrice(t.hourlyRate??'')}}}>设置单价</View>
          </View>
          {rateId===t.id && <View className='adm-form'>
            <Input type='digit' className='adm-form-input' placeholder='同台型每小时单价（元）' value={price} onInput={e=>setPrice(e.detail.value)}/>
            <View className='adm-item-actions'>
              <Button size='mini' disabled={busy} className='adm-form-btn' onClick={()=>void changeRate(t)}>保存单价</Button>
              <Button size='mini' disabled={busy} className='adm-form-cancel' onClick={()=>setRateId('')}>取消</Button>
            </View>
          </View>}
          <View className='adm-item-tags'>
            <StatusTag text={t.enabled ? '整台启用' : '整台停用'} tone={t.enabled ? 'success' : 'danger'} />
            <StatusTag text={t.reservationPaused ? '线上预约已暂停' : '线上预约正常'}
              tone={t.reservationPaused ? 'warn' : 'neutral'} />
          </View>
          {editingId === t.id ? <View className='adm-form'>
            <View className='adm-form-label'>编号</View>
            <Input className='adm-form-input' value={editForm.code} onInput={e => setEditForm({ ...editForm, code: e.detail.value })} />
            <View className='adm-form-label'>类型</View>
            <Input className='adm-form-input' value={editForm.type} onInput={e => setEditForm({ ...editForm, type: e.detail.value })} />
            <View className='adm-form-row'>
              <View style={{ flex: 1 }}>
                <View className='adm-form-label'>坐标 X（%）</View>
                <Input className='adm-form-input' type='digit' value={editForm.mapX} onInput={e => setEditForm({ ...editForm, mapX: e.detail.value })} />
              </View>
              <View style={{ flex: 1, marginLeft: 16 }}>
                <View className='adm-form-label'>坐标 Y（%）</View>
                <Input className='adm-form-input' type='digit' value={editForm.mapY} onInput={e => setEditForm({ ...editForm, mapY: e.detail.value })} />
              </View>
            </View>
            <View className='adm-item-actions'>
              <Button size='mini' className='adm-form-btn' disabled={busy} onClick={() => void saveEdit(t)}>保存</Button>
              <Button size='mini' className='adm-form-cancel' disabled={busy} onClick={() => setEditingId(null)}>取消</Button>
            </View>
          </View> : <View className='adm-item-actions'>
            {t.code !== MAHJONG_ROOM && <View className='adm-mini-btn' hoverClass='adm-manage-hover'
              onClick={() => startEdit(t)}><Text>编辑资料</Text></View>}
            <View className={`adm-mini-btn ${t.reservationPaused ? 'adm-mini-warn' : 'adm-mini-pause'} ${busy ? 'adm-mini-busy' : ''}`}
              hoverClass='adm-manage-hover'
              onClick={() => { if (!busy) void toggleReservationPaused(t) }}>
              <Text>{t.reservationPaused ? '恢复线上预约' : '暂停线上预约'}</Text>
            </View>
            <View className={`adm-mini-btn ${t.enabled ? 'adm-mini-danger' : ''} ${busy ? 'adm-mini-busy' : ''}`}
              hoverClass='adm-manage-hover'
              onClick={() => { if (!busy) void toggleEnabled(t) }}>
              <Text>{t.enabled ? '整台停用' : '重新启用'}</Text>
            </View>
          </View>}
          <View className='adm-item-note'>
            线上暂停保留现场开台和已有预约。整台停用及维修暂停均禁止开台，维修需由吧台解除。
          </View>
        </View>
      ))}
    </View>

    <View className='adm-card adm-links'>
      <View className='adm-entry' hoverClass='adm-manage-hover'
        onClick={() => void Taro.navigateTo({ url: '/pkg-admin/pages/deposit/index' })}>
        <Text>押金设置</Text><Text className='adm-entry-arrow'>&gt;</Text>
      </View>
      <View className='adm-entry' hoverClass='adm-manage-hover'
        onClick={() => void Taro.navigateTo({
          url: '/pkg-admin/pages/attendance/index' + (router.params.businessDayId ? `?businessDayId=${encodeURIComponent(router.params.businessDayId)}` : ''),
        })}>
        <Text>考勤记录</Text><Text className='adm-entry-arrow'>&gt;</Text>
      </View>
      <View className='adm-entry' hoverClass='adm-manage-hover'
        onClick={() => void Taro.navigateTo({
          url: '/pkg-admin/pages/corrections/index' + (router.params.businessDayId ? `?businessDayId=${encodeURIComponent(router.params.businessDayId)}` : ''),
        })}>
        <Text>日结更正记录</Text><Text className='adm-entry-arrow'>&gt;</Text>
      </View>
    </View>

    <AdminTabs active='manage' businessDayId={router.params.businessDayId} />
  </View>
}
