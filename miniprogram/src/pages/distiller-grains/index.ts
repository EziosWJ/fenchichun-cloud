import type { DistillerGrainsCustomer, DistillerGrainsDay, DistillerGrainsRecord, DistillerGrainsStats } from '@/features/distiller-grains/api'
import { distillerGrainsStats } from '@/features/distiller-grains/api'
import { applyAsync, errorMessage, requireLogin } from '@/features/grain/page'

type Mode = 'today' | 'week' | 'month' | 'detail'
type Unit = 'day' | 'week' | 'month'

interface Row {
  key: string
  start: string
  end: string
  label: string
  meta: string
  weight: string
}

interface DisplayRecord {
  ticketNo: string
  time: string
  plate: string
  customer: string
  weight: string
}

interface Group {
  date: string
  label: string
  total: string
  records: DisplayRecord[]
}

const modes = [
  { value: 'today', label: '本日' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'detail', label: '详细' },
]

const modeUnits: Record<Mode, Unit> = {
  today: 'day',
  week: 'week',
  month: 'month',
  detail: 'day',
}

const summaryLabels: Record<Mode, string> = {
  today: '本日出库合计',
  week: '本周出库合计',
  month: '本月出库合计',
  detail: '所选时段合计',
}

const emptyTexts: Record<Mode, string> = {
  today: '今天还没有酒糟出厂',
  week: '本周还没有酒糟出厂',
  month: '本月还没有酒糟出厂',
  detail: '这段时间没有酒糟出厂',
}

const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function localDate(offsetDays = 0) {
  const value = new Date()
  value.setDate(value.getDate() + offsetDays)
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

function firstOfMonth() {
  const value = new Date()
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-01`
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.split('-').map(Number)
  const value = new Date(Date.UTC(year, month - 1, day + days))
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`
}

function weekdayOf(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function shortDate(date: string) {
  const parts = date.split('-')
  return `${Number(parts[1])}月${Number(parts[2])}日`
}

function dayLabel(date: string) {
  return `${shortDate(date)} ${weekdayNames[weekdayOf(date)] ?? ''}`
}

function rangeText(from: string, to: string) {
  return from === to ? shortDate(from) : `${shortDate(from)}—${shortDate(to)}`
}

function tonnesText(milliTonne: number) {
  const text = (Math.round(milliTonne / 10) / 100).toFixed(2)
  const [integer, decimal] = text.split('.')
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal}`
}

function timeOf(issuedAt: string) {
  return issuedAt.slice(11, 16)
}

function dateOf(issuedAt: string) {
  return issuedAt.slice(0, 10)
}

const businessCutoverHours = 3

// 业务日期以凌晨 03:00 为界：00:00-02:59 仍属于前一天。
function businessDateOf(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : new Date(value.getTime())
  date.setHours(date.getHours() - businessCutoverHours)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function businessToday() {
  return businessDateOf(new Date())
}

function businessRangeFor(mode: Mode, from: string, to: string) {
  const today = businessToday()
  if (mode === 'today') {
    return { from: today, to: today }
  }
  if (mode === 'week') {
    const weekday = weekdayOf(today)
    const mondayIndex = weekday === 0 ? 7 : weekday
    return { from: addDays(today, 1 - mondayIndex), to: today }
  }
  if (mode === 'month') {
    return { from: `${today.slice(0, 8)}01`, to: today }
  }
  return { from, to }
}

function summarizeBusinessRecords(records: DistillerGrainsRecord[], from: string, to: string) {
  const filtered = records.filter((record) => {
    const date = businessDateOf(record.issuedAt)
    return date >= from && date <= to
  })
  const map = new Map<string, { ticketCount: number, netMilliTonne: number }>()
  filtered.forEach((record) => {
    const date = businessDateOf(record.issuedAt)
    const row = map.get(date) ?? { ticketCount: 0, netMilliTonne: 0 }
    row.ticketCount += 1
    row.netMilliTonne += record.netMilliTonne
    map.set(date, row)
  })
  const days: DistillerGrainsDay[] = [...map.entries()].map(([date, row]) => ({
    date,
    ticketCount: row.ticketCount,
    netMilliTonne: row.netMilliTonne,
  }))
  return {
    records: filtered,
    days,
    ticketCount: filtered.length,
    totalNetMilliTonne: filtered.reduce((sum, record) => sum + record.netMilliTonne, 0),
  }
}

function earliestSummary(data: DistillerGrainsStats, business: boolean) {
  const records = [...data.records].sort((left, right) => new Date(left.issuedAt).getTime() - new Date(right.issuedAt).getTime())
  if (records.length) {
    const record = records[0]
    const date = business ? businessDateOf(record.issuedAt) : dateOf(record.issuedAt)
    return `${shortDate(date)} ${timeOf(record.issuedAt)} · ${record.plate} · ${tonnesText(record.netMilliTonne)}吨`
  }
  const days = [...data.days].sort((left, right) => left.date.localeCompare(right.date))
  if (days.length) {
    return `${shortDate(days[0].date)} · ${tonnesText(days[0].netMilliTonne)}吨`
  }
  return ''
}

function groupRecords(source: DistillerGrainsRecord[], business = false): Group[] {
  const records = [...source].sort((left, right) => new Date(left.issuedAt).getTime() - new Date(right.issuedAt).getTime())
  const map = new Map<string, DistillerGrainsRecord[]>()
  records.forEach((record) => {
    const key = business ? businessDateOf(record.issuedAt) : dateOf(record.issuedAt)
    const list = map.get(key) ?? []
    list.push(record)
    map.set(key, list)
  })
  return [...map.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, list]) => ({
      date,
      label: dayLabel(date),
      total: tonnesText(list.reduce((sum, record) => sum + record.netMilliTonne, 0)),
      records: list.map(record => ({
        ticketNo: record.ticketNo,
        time: timeOf(record.issuedAt),
        plate: record.plate,
        customer: record.partyName || '—',
        weight: tonnesText(record.netMilliTonne),
      })),
    }))
}

function dayRows(source: DistillerGrainsDay[]): Row[] {
  return [...source]
    .sort((left, right) => left.date.localeCompare(right.date))
    .map(day => ({
      key: day.date,
      start: day.date,
      end: day.date,
      label: dayLabel(day.date),
      meta: `${day.ticketCount} 车`,
      weight: tonnesText(day.netMilliTonne),
    }))
}

function weekRows(days: DistillerGrainsDay[], from: string, to: string): Row[] {
  const rows = new Map<string, Row & { ticketCount: number, netMilliTonne: number }>()
  days.forEach((day) => {
    const weekday = weekdayOf(day.date)
    const mondayIndex = weekday === 0 ? 7 : weekday
    let start = addDays(day.date, 1 - mondayIndex)
    let end = addDays(start, 6)
    if (start < from) {
      start = from
    }
    if (end > to) {
      end = to
    }
    const key = start
    const row = rows.get(key) ?? {
      key,
      start,
      end,
      label: rangeText(start, end),
      meta: '',
      weight: '0.00',
      ticketCount: 0,
      netMilliTonne: 0,
    }
    row.ticketCount += day.ticketCount
    row.netMilliTonne += day.netMilliTonne
    row.meta = `${row.ticketCount} 车`
    row.weight = tonnesText(row.netMilliTonne)
    rows.set(key, row)
  })
  return [...rows.values()]
    .sort((left, right) => left.start.localeCompare(right.start))
    .map(({ key, start, end, label, meta, weight }) => ({ key, start, end, label, meta, weight }))
}

Page({
  data: {
    loading: true,
    error: '',
    roleName: '财务',
    modes,
    mode: 'today' as Mode,
    title: '本日',
    unit: 'day' as Unit,
    isDetail: false,
    customers: [] as DistillerGrainsCustomer[],
    customerNames: ['全部客户'] as string[],
    customerIndex: 0,
    customerCode: '',
    customerName: '',
    showCustomer: true,
    dateMode: 'actual' as 'actual' | 'business',
    from: firstOfMonth(),
    to: localDate(),
    fromText: shortDate(firstOfMonth()),
    toText: shortDate(localDate()),
    summaryLabel: summaryLabels.today,
    dateText: shortDate(localDate()),
    earliestText: '',
    totalText: '0.00',
    ticketCount: 0,
    hasData: false,
    emptyText: emptyTexts.today,
    rows: [] as Row[],
    groups: [] as Group[],
    modalOpen: false,
    modalLoading: false,
    modalError: '',
    modalTitle: '',
    modalTotal: '0.00',
    modalCount: 0,
    modalGroups: [] as Group[],
  },
  onShow() {
    this.load()
  },
  load() {
    const current = requireLogin('finance')
    if (!current) {
      return
    }
    this.setData({ loading: true, error: '', roleName: '财务' })
    const mode = this.data.mode
    const business = this.data.dateMode === 'business'
    const businessRange = business ? businessRangeFor(mode, this.data.from, this.data.to) : null
    const params: Record<string, unknown> = {
      period: business || mode === 'detail' ? 'range' : mode,
    }
    if (this.data.customerCode) {
      params.customerCode = this.data.customerCode
    }
    if (business && businessRange) {
      // 业务日 B 覆盖实际时间 B 03:00 至 B+1 03:00，因此查询要多带下一天凌晨。
      params.from = businessRange.from
      params.to = addDays(businessRange.to, 1)
    }
    else if (mode === 'detail') {
      params.from = this.data.from
      params.to = this.data.to
    }
    applyAsync(
      distillerGrainsStats(params),
      (data) => {
        if (!business || !businessRange) {
          this.apply(data)
          return
        }
        const summary = summarizeBusinessRecords(data.records, businessRange.from, businessRange.to)
        this.apply(Object.assign({}, data, {
          from: businessRange.from,
          to: businessRange.to,
          days: summary.days,
          records: summary.records,
          ticketCount: summary.ticketCount,
          totalNetMilliTonne: summary.totalNetMilliTonne,
        }), true)
      },
      error => this.setData({ error: errorMessage(error), loading: false }),
    )
  },
  apply(data: DistillerGrainsStats, business = false) {
    const customers = data.customers
    const selected = customers.findIndex(item => item.code === this.data.customerCode)
    const customerIndex = selected >= 0 ? selected + 1 : 0
    const selectedCustomer = customerIndex > 0 ? customers[customerIndex - 1] : undefined
    const mode = this.data.mode
    const unit = modeUnits[mode]
    const groups = groupRecords(data.records, business)
    this.setData({
      loading: false,
      error: '',
      customers,
      customerNames: ['全部客户', ...customers.map(item => item.name)],
      customerIndex,
      customerCode: selectedCustomer ? selectedCustomer.code : '',
      customerName: selectedCustomer ? selectedCustomer.name : '',
      showCustomer: !selectedCustomer,
      title: modes.find(item => item.value === mode)?.label ?? '本日',
      unit,
      isDetail: mode === 'detail',
      summaryLabel: summaryLabels[mode],
      dateText: mode === 'today' ? shortDate(data.from) : rangeText(data.from, data.to),
      earliestText: earliestSummary(data, business),
      totalText: tonnesText(data.totalNetMilliTonne),
      ticketCount: data.ticketCount,
      hasData: data.ticketCount > 0,
      emptyText: emptyTexts[mode],
      rows: unit === 'week' ? dayRows(data.days) : unit === 'month' ? weekRows(data.days, data.from, data.to) : [],
      groups: unit === 'day' ? groups : [],
    })
  },
  changeDateMode(event: WechatMiniprogram.BaseEvent) {
    const dateMode = event.currentTarget.dataset.mode === 'business' ? 'business' : 'actual'
    if (dateMode === this.data.dateMode) {
      return
    }
    const from = dateMode === 'actual' ? firstOfMonth() : `${businessToday().slice(0, 8)}01`
    const to = dateMode === 'actual' ? localDate() : businessToday()
    this.setData({
      dateMode,
      from,
      to,
      fromText: shortDate(from),
      toText: shortDate(to),
    })
    this.load()
  },
  changeMode(event: WechatMiniprogram.BaseEvent) {
    const mode = event.currentTarget.dataset.mode as Mode
    this.setData({
      mode,
      unit: modeUnits[mode],
      isDetail: mode === 'detail',
      summaryLabel: summaryLabels[mode],
      emptyText: emptyTexts[mode],
    })
    this.load()
  },
  changeCustomer(event: WechatMiniprogram.PickerChange) {
    const index = Number(event.detail.value)
    const customer = index > 0 ? this.data.customers[index - 1] : undefined
    this.setData({
      customerIndex: index,
      customerCode: customer ? customer.code : '',
      customerName: customer ? customer.name : '',
      showCustomer: !customer,
    })
    this.load()
  },
  changeFrom(event: WechatMiniprogram.PickerChange) {
    const from = String(event.detail.value)
    const to = from > this.data.to ? from : this.data.to
    this.setData({ from, to, fromText: shortDate(from), toText: shortDate(to) })
    this.load()
  },
  changeTo(event: WechatMiniprogram.PickerChange) {
    const to = String(event.detail.value)
    const from = to < this.data.from ? to : this.data.from
    this.setData({ from, to, fromText: shortDate(from), toText: shortDate(to) })
    this.load()
  },
  openDetail(event: WechatMiniprogram.BaseEvent) {
    const start = String(event.currentTarget.dataset.start || '')
    const end = String(event.currentTarget.dataset.end || start)
    const label = String(event.currentTarget.dataset.label || rangeText(start, end))
    if (!start) {
      return
    }
    this.setData({
      modalOpen: true,
      modalLoading: true,
      modalError: '',
      modalTitle: `${label}出库明细`,
      modalTotal: '0.00',
      modalCount: 0,
      modalGroups: [],
    })
    const business = this.data.dateMode === 'business'
    const params: Record<string, unknown> = {
      period: 'range',
      from: start,
      to: business ? addDays(end, 1) : end,
    }
    if (this.data.customerCode) {
      params.customerCode = this.data.customerCode
    }
    applyAsync(
      distillerGrainsStats(params),
      (data) => {
        if (business) {
          const summary = summarizeBusinessRecords(data.records, start, end)
          this.setData({
            modalLoading: false,
            modalGroups: groupRecords(summary.records, true),
            modalTotal: tonnesText(summary.totalNetMilliTonne),
            modalCount: summary.ticketCount,
          })
          return
        }
        this.setData({
          modalLoading: false,
          modalGroups: groupRecords(data.records),
          modalTotal: tonnesText(data.totalNetMilliTonne),
          modalCount: data.ticketCount,
        })
      },
      error => this.setData({ modalLoading: false, modalError: errorMessage(error) }),
    )
  },
  closeModal() {
    this.setData({ modalOpen: false })
  },
  stopTap() {},
})
