/**
 * 菜谱卡片 · 列表通用组件
 *
 * 视觉与随机页的分组卡片行完全一致（行内样式在 app.wxss 的「菜谱卡片行」段）。
 * 有封面图时展示图片；没有封面时用分类 emoji + 渐变底色兜底，
 * 保证 199 道无图菜谱在列表里也不会显得残缺。
 */

// levelText 既是工具函数名又是 data 字段名，改名避免读起来打结
const { duration, levelText: levelOf, highlight } = require('../../utils/util')

Component({
  options: {
    // .lv 难度徽标和 rr-* 行样式都定义在 app.wxss，组件默认样式隔离会让它们失效
    //（改动前列表卡片里「3 星」就是一串没有底色的裸文字，和随机页对不上）
    styleIsolation: 'apply-shared',
  },

  properties: {
    item: { type: Object, value: null },
    // 分类名与 emoji，由父页面传入，避免组件内重复查表
    catName: { type: String, value: '' },
    catEmoji: { type: String, value: '🍽' },
    // 搜索关键词（可含同义词），只有搜索页会传；不传时菜名原样展示
    highlightTerms: { type: Array, value: [] },
  },

  data: {
    timeText: '',
    levelText: '',
    lvClass: 'lv-3',
    thumb: '',
    nameSegs: [],
  },

  observers: {
    'item, highlightTerms'(v, terms) {
      if (!v) return
      // key 写在片段上，避免 wx:key 用 index 时开发者工具告警
      const nameSegs = highlight(v.n, terms || []).map((seg, i) => ({ ...seg, key: i }))
      this.setData({
        timeText: duration(v.t),
        levelText: levelOf(v.d),
        lvClass: `lv-${v.d}`,
        thumb: getApp().thumbUrl(v.img),
        nameSegs,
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
