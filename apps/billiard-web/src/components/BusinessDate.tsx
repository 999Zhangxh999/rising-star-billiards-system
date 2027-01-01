import { Select } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'

export function useBusinessDates() {
  return useQuery({
    queryKey:['counter','business-dates'], queryFn:api.staff.days, refetchInterval:60000,
  })
}

// Keep the day ID as the filter value even when a session runs past midnight.
export function BusinessDate({value, onChange, all = false}:{
  value?:string; onChange:(day:string)=>void; all?:boolean
}) {
  const days=useBusinessDates()
  const options=(days.data??[]).map(d=>({
    value:d.id, label:d.businessDate + (d.status==='OPEN'?' · 营业中':' · 已日结'),
  }))
  if (all) options.unshift({value:'',label:'全部营业日'})
  return <Select aria-label="选择营业日" style={{width:218}} showSearch optionFilterProp="label"
    placeholder={days.isError?'营业日读取失败':'选择营业日'} loading={days.isPending}
    notFoundContent="无匹配营业日" options={options} value={options.some(o=>o.value===value)?value:undefined}
    onChange={onChange} onOpenChange={open=>{if (open && days.isError) void days.refetch()}}/>
}
