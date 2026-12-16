/**
 * 名称输入弹窗 · 应用内自定义，替代原生 showModal 的 editable 模式
 *
 * 原生 editable 会把 content 当成输入框的值，且无法控制样式；
 * 这里把说明和占位提示分开，输入框外观、按钮圆角和主色都沿用 app.wxss 的设计变量。
 */
Component({
  options: {
    // 使用 app.wxss 里的 CSS 变量与全局基础样式
    styleIsolation: 'apply-shared',
  },

  properties: {
    visible: { type: Boolean, value: false },
    title: { type: String, value: '' },
    desc: { type: String, value: '' },
    placeholder: { type: String, value: '' },
    value: { type: String, value: '' },
    confirmText: { type: String, value: '确定' },
    maxLength: { type: Number, value: 24 },
  },

  data: {
    draft: '',
    canSubmit: false,
  },

  observers: {
    visible(v) {
      if (v) {
        const draft = String(this.data.value || '')
        this.setData({ draft, canSubmit: !!draft.trim() })
      }
    },
    value(v) {
      if (this.data.visible) {
        const draft = String(v || '')
        this.setData({ draft, canSubmit: !!draft.trim() })
      }
    },
  },

  methods: {
    onInput(e) {
      const draft = e.detail.value || ''
      this.setData({ draft, canSubmit: !!draft.trim() })
    },

    onCancel() {
      this.triggerEvent('cancel')
    },

    /** 点遮罩关闭，等同于取消 */
    onMask() {
      this.triggerEvent('cancel')
    },

    onConfirm() {
      if (!this.data.canSubmit) return
      this.triggerEvent('confirm', { value: this.data.draft.trim() })
    },

    /** 阻止遮罩点击与触摸滚动穿透 */
    noop() {},
  },
})
