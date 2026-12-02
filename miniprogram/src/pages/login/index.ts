import { routes } from '@/config/routes'
import { grainService } from '@/features/grain/api-service'
import { applyAsync, errorMessage } from '@/features/grain/page'

let collapseTimer: ReturnType<typeof setTimeout> | null = null
let passwordPeekTimer: ReturnType<typeof setTimeout> | null = null

Page({
  data: {
    statusBarHeight: 20,
    typing: false,
    focused: false,
    account: '',
    password: '',
    passwordDisplay: '',
    showPassword: false,
    passwordPeekVisible: false,
    passwordFocus: false,
    error: '',
    submitting: false,
  },
  onLoad() {
    try {
      const statusBarHeight = wx.getWindowInfo().statusBarHeight
      if (statusBarHeight) {
        this.setData({ statusBarHeight })
      }
    }
    catch {
      // 旧基础库取不到窗口信息时沿用默认值，不影响登录
    }
  },
  handleInputFocus() {
    this.setData({ focused: true, typing: true })
  },
  handleInputBlur() {
    this.setData({ focused: false })
    this.collapseWhenKeyboardClosed()
  },
  collapseWhenKeyboardClosed() {
    if (collapseTimer) {
      clearTimeout(collapseTimer)
    }
    collapseTimer = setTimeout(() => {
      collapseTimer = null
      if (!this.data.focused) {
        this.setData({ typing: false })
      }
    }, 200)
  },
  onUnload() {
    if (collapseTimer) {
      clearTimeout(collapseTimer)
      collapseTimer = null
    }
    if (passwordPeekTimer) {
      clearTimeout(passwordPeekTimer)
      passwordPeekTimer = null
    }
  },
  onShow() {
    try {
      if (grainService.current()) {
        wx.reLaunch({ url: routes.workbench })
      }
    }
    catch (error) {
      this.setData({ error: errorMessage(error) })
    }
  },
  accountInput(event: WechatMiniprogram.Input) {
    this.setData({ account: event.detail.value, error: '' })
  },
  passwordInput(event: WechatMiniprogram.Input) {
    const previous = this.data.password
    const next = event.detail.value
    const grew = next.length > previous.length
    const show = this.data.showPassword
    if (passwordPeekTimer) {
      clearTimeout(passwordPeekTimer)
      passwordPeekTimer = null
    }
    const peek = grew && !show
    this.setData({
      password: next,
      passwordDisplay: this.maskPassword(next, peek, show),
      passwordPeekVisible: peek,
      error: '',
    })
    if (peek && typeof setTimeout === 'function') {
      passwordPeekTimer = setTimeout(() => {
        passwordPeekTimer = null
        this.setData({
          passwordPeekVisible: false,
          passwordDisplay: this.maskPassword(this.data.password, false, this.data.showPassword),
        })
      }, 650)
    }
  },
  maskPassword(value: string, revealLast: boolean, show: boolean) {
    if (show) {
      return value
    }
    const chars = Array.from(value)
    if (chars.length === 0) {
      return ''
    }
    const visible = revealLast ? chars[chars.length - 1] : ''
    const count = revealLast ? chars.length - 1 : chars.length
    return '•'.repeat(count) + visible
  },
  hidePasswordPeek() {
    if (passwordPeekTimer) {
      clearTimeout(passwordPeekTimer)
      passwordPeekTimer = null
    }
    if (this.data.passwordPeekVisible) {
      this.setData({
        passwordPeekVisible: false,
        passwordDisplay: this.maskPassword(this.data.password, false, this.data.showPassword),
      })
    }
  },
  focusPassword() {
    this.setData({ passwordFocus: true })
  },
  blurPassword() {
    this.hidePasswordPeek()
    this.setData({ passwordFocus: false, focused: false })
    this.collapseWhenKeyboardClosed()
  },
  togglePassword() {
    this.hidePasswordPeek()
    const show = !this.data.showPassword
    this.setData({
      showPassword: show,
      passwordDisplay: this.maskPassword(this.data.password, false, show),
    })
  },
  login() {
    if (this.data.submitting) {
      return
    }
    this.hidePasswordPeek()
    this.setData({ submitting: true, error: '' })
    try {
      if (!this.data.account.trim() || !this.data.password) {
        throw new Error('请输入账号和密码')
      }
      applyAsync(
        grainService.login(this.data.account, this.data.password),
        (user) => {
          this.setData({ password: '', passwordDisplay: '', passwordPeekVisible: false, submitting: false })
          wx.reLaunch({ url: user.roles.includes('outbound') ? routes.outboundWeigh : routes.workbench })
        },
        (error) => {
          this.setData({ error: errorMessage(error), submitting: false })
        },
      )
    }
    catch (error) {
      this.setData({ error: errorMessage(error), submitting: false })
    }
  },
})
