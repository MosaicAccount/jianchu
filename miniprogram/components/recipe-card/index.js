/**
 * 菜谱卡片 · 列表通用组件
 *
 * 有封面图时展示图片；没有封面时用分类 emoji + 渐变底色兜底，
 * 保证 199 道无图菜谱在列表里也不会显得残缺。
 */

const { duration } = require('../../utils/util')

Component({
  properties: {
    item: { type: Object, value: null },
    // 分类名与 emoji，由父页面传入，避免组件内重复查表
    catName: { type: String, value: '' },
    catEmoji: { type: String, value: '🍽' },
    // 是否展示简介（列表紧凑模式不展示）
    showSummary: { type: Boolean, value: false },
  },

  data: {
    timeText: '',
    lvClass: 'lv-3',
    thumb: '',
  },

  observers: {
    item(v) {
      if (!v) return
      this.setData({
        timeText: duration(v.t),
        lvClass: `lv-${v.d}`,
        thumb: getApp().thumbUrl(v.img),
      })
    },
  },

  methods: {
    onTap() {
      const { item } = this.data
      if (!item) return
      wx.navigateTo({ url: `/pkg-recipe/pages/detail/detail?id=${encodeURIComponent(item.id)}` })
    },
  },
})
