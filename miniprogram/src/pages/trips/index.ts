import type { TimeRange } from '@/features/grain/page'
import type { Role } from '@/features/grain/types'
import { routes } from '@/config/routes'
import { grainService } from '@/features/grain/api-service'
import { cards, errorMessage, requireLogin } from '@/features/grain/page'

const PAGE_SIZE = 15

/** 北京时间业务日，避免设备时区与云端 Asia/Shanghai 口径不一致。 */
function beijingDate(offsetDays: number) {
  const value = new Date(Date.now() + 8 * 60 * 60 * 1000)
  value.setUTCDate(value.getUTCDate() + offsetDays)
  const two = (number: number) => String(number).padStart(2, '0')
  return `${value.getUTCFullYear()}-${two(value.getUTCMonth() + 1)}-${two(value.getUTCDate())}`
}

function rangeDates(range: TimeRange) {
  if (range === 'all') {
    return {}
  }
  if (range === 'today') {
    return { dateFrom: beijingDate(0), dateTo: beijingDate(0) }
  }
  const days = range === '3d' ? 3 : range === '7d' ? 7 : 30
  return {
    dateFrom: beijingDate(-(days - 1)),
    dateTo: beijingDate(0),
  }
}

Page({
  data: {
    loading: true,
    error: '',
    query: '',
    range: 'all' as TimeRange,
    role: 'warehouse' as Role,
    trips: cards([]),
    page: 0,
    pageSize: PAGE_SIZE,
    total: 0,
    hasMore: false,
    loadingMore: false,
    moreError: '',
    scrolled: false,
    windowHeight: 0,
  },
  requestSeq: 0,
  searchTimer: null as ReturnType<typeof setTimeout> | null,
  onLoad() {
    this.requestSeq = 0
    this.searchTimer = null
    this.measureWindow()
  },
  onResize() {
    this.measureWindow()
  },
  onShow() {
    this.enter()
  },
  onHide() {
    this.clearSearchTimer()
  },
  onUnload() {
    this.clearSearchTimer()
    this.requestSeq = (Number.isFinite(this.requestSeq) ? this.requestSeq : 0) + 1
  },
  measureWindow() {
    try {
      const windowInfo = wx.getWindowInfo()
      this.setData({ windowHeight: windowInfo.windowHeight || 0 })
    }
    catch {
      // 旧基础库取不到窗口信息时保留 100vh 兜底。
    }
  },
  clearSearchTimer() {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer)
      this.searchTimer = null
    }
  },
  enter() {
    const current = requireLogin()
    if (!current) {
      return
    }
    if (current.role !== this.data.role) {
      this.setData({ role: current.role })
    }
    if (current.role === 'finance' || current.role === 'outbound') {
      this.requestSeq = (Number.isFinite(this.requestSeq) ? this.requestSeq : 0) + 1
      this.setData({
        loading: false,
        loadingMore: false,
        error: '',
        moreError: '',
        trips: [],
        total: 0,
        page: 0,
        hasMore: false,
      })
      return
    }
    this.reload()
  },
  reload() {
    this.clearSearchTimer()
    this.loadPage(1, true)
  },
  loadPage(page: number, reset: boolean) {
    if (this.data.role === 'finance' || this.data.role === 'outbound') {
      return
    }
    if (!reset && (this.data.loading || this.data.loadingMore || !this.data.hasMore)) {
      return
    }
    const currentSeq = Number.isFinite(this.requestSeq) ? this.requestSeq : 0
    const seq = currentSeq + 1
    this.requestSeq = seq
    if (reset) {
      this.setData({
        loading: true,
        loadingMore: false,
        error: '',
        moreError: '',
        trips: [],
        total: 0,
        page: 0,
        hasMore: false,
      })
    }
    else {
      this.setData({ loadingMore: true, moreError: '' })
    }
    grainService.listTripsPage({
      page,
      pageSize: this.data.pageSize,
      keyword: this.data.query.trim(),
      ...rangeDates(this.data.range),
    }).then((result) => {
      if (seq !== this.requestSeq) {
        return
      }
      const next = reset
        ? cards(result.trips)
        : [...this.data.trips, ...cards(result.trips)]
      this.setData({
        loading: false,
        loadingMore: false,
        error: '',
        moreError: '',
        trips: next,
        total: result.total,
        page: result.page,
        hasMore: result.hasMore,
      })
    }).catch((error) => {
      if (seq !== this.requestSeq) {
        return
      }
      if (reset) {
        this.setData({
          loading: false,
          loadingMore: false,
          error: errorMessage(error),
        })
        return
      }
      this.setData({ loadingMore: false, moreError: errorMessage(error) })
    })
  },
  loadMore() {
    if (this.data.loading || this.data.loadingMore || !this.data.hasMore) {
      return
    }
    this.loadPage(this.data.page + 1, false)
  },
  retryInitial() {
    this.reload()
  },
  retryMore() {
    if (this.data.loadingMore) {
      return
    }
    this.loadPage(this.data.page + 1, false)
  },
  onListScroll(event: WechatMiniprogram.ScrollViewScroll) {
    const scrolled = event.detail.scrollTop > 8
    if (scrolled !== this.data.scrolled) {
      this.setData({ scrolled })
    }
  },
  onSearchInput(event: WechatMiniprogram.Input) {
    this.setData({ query: event.detail.value })
    this.clearSearchTimer()
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null
      this.reload()
    }, 320)
  },
  onSearchConfirm() {
    this.reload()
  },
  clearSearch() {
    if (!this.data.query) {
      return
    }
    this.clearSearchTimer()
    this.setData({ query: '' })
    this.reload()
  },
  setRange(event: WechatMiniprogram.BaseEvent) {
    const range = event.currentTarget.dataset.range as TimeRange
    if (!range || range === this.data.range) {
      return
    }
    this.clearSearchTimer()
    this.setData({ range })
    this.reload()
  },
  openTrip(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id || '')
    if (!id) {
      return
    }
    const path = this.data.role === 'guard' ? routes.exit : routes.trip
    wx.navigateTo({ url: `${path}?id=${encodeURIComponent(id)}` })
  },
})
