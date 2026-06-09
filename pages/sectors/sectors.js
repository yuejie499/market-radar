const { requestSectorRank, formatAmount } = require("../../utils/marketService")

Page({
  data: {
    loading: false,
    errorText: "",
    activeTab: "hot",
    sectors: [],
    weakSectors: [],
    fundSectors: [],
    displayList: [],
    total: 0,
    sourceText: "实时板块",
    lastUpdatedText: "--:--:--"
  },

  onLoad() {
    this.loadSectors()
  },

  onPullDownRefresh() {
    this.loadSectors().finally(function() {
      wx.stopPullDownRefresh()
    })
  },

  loadSectors() {
    this.setData({ loading: true, errorText: "" })
    var that = this
    return requestSectorRank(getApp().globalData).then(function(data) {
      var sectors = that.decorateSectors(data.sectors || [])
      var weakSectors = that.decorateSectors(data.weakSectors || [])
      var fundSectors = that.decorateSectors(data.fundSectors || [])
      var sectorSides = that.ensureSectorSides(sectors, weakSectors)
      sectors = sectorSides.sectors
      weakSectors = sectorSides.weakSectors
      var total = data.total || sectorSides.total || Math.max(sectors.length, weakSectors.length, fundSectors.length)
      if (!total && that.data.total) {
        that.setData({
          sourceText: "上一份板块",
          lastUpdatedText: that.formatTime(Date.now()),
          errorText: ""
        })
        return
      }
      that.setData({
        sectors: sectors,
        weakSectors: weakSectors,
        fundSectors: fundSectors,
        total: total,
        sourceText: that.getSourceText(data.source),
        displayList: that.pickDisplayList(that.data.activeTab, sectors, weakSectors, fundSectors),
        lastUpdatedText: that.formatTime(data.timestamp),
        errorText: total ? "" : "板块列表暂不可用"
      })
    }).catch(function(error) {
      that.setData({ errorText: error && error.message ? error.message : "板块列表暂不可用" })
    }).finally(function() {
      that.setData({ loading: false })
    })
  },

  switchTab(e) {
    var tab = e.currentTarget.dataset.tab
    if (!tab || tab === this.data.activeTab) return
    this.setData({
      activeTab: tab,
      displayList: this.pickDisplayList(tab, this.data.sectors, this.data.weakSectors, this.data.fundSectors)
    })
  },

  pickDisplayList(tab, sectors, weakSectors, fundSectors) {
    if (tab === "weak") return weakSectors || []
    if (tab === "fund") return fundSectors || []
    return sectors || []
  },

  ensureSectorSides(sectors, weakSectors) {
    var map = {}
    ;(sectors || []).concat(weakSectors || []).forEach(function(item) {
      if (!item || !item.name) return
      if (!map[item.name]) map[item.name] = item
    })
    var merged = Object.keys(map).map(function(key) { return map[key] })
    var hot = (sectors || []).filter(function(item) { return item && item.name })
    var weak = (weakSectors || []).filter(function(item) { return item && item.name })
    if (!hot.length && merged.length) {
      hot = merged.slice().sort(function(a, b) { return (Number(b.changePct) || 0) - (Number(a.changePct) || 0) })
    }
    if (!weak.length && merged.length) {
      weak = merged.slice().sort(function(a, b) { return (Number(a.changePct) || 0) - (Number(b.changePct) || 0) })
    }
    return { sectors: hot, weakSectors: weak, total: merged.length }
  },

  decorateSectors(items) {
    return (items || []).map(function(item) {
      var changePct = Number(item.changePct) || 0
      return Object.assign({}, item, {
        changePctText: (changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%",
        amountText: formatAmount(item.amount),
        netInflowText: this.formatSignedAmount(item.netInflow),
        trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat",
        flowClass: this.getFlowClass(item.netInflow)
      })
    }.bind(this))
  },

  navigateToSector(e) {
    var dataset = e.currentTarget.dataset || {}
    var code = this.cleanDatasetValue(dataset.code)
    var name = this.cleanDatasetValue(dataset.name)
    var key = code || name
    if (!key) return
    wx.navigateTo({
      url: "/pages/sector-detail/sector-detail?code=" + encodeURIComponent(key) +
        "&name=" + encodeURIComponent(name || "") +
        "&trend=" + encodeURIComponent(this.data.activeTab)
    })
  },

  cleanDatasetValue(value) {
    var text = String(value === undefined || value === null ? "" : value).trim()
    if (!text || text === "undefined" || text === "null" || text === "--") return ""
    return text
  },

  formatSignedAmount(amount) {
    var value = Number(amount) || 0
    var prefix = value > 0 ? "+" : value < 0 ? "-" : ""
    var abs = Math.abs(value)
    if (abs >= 100000000) return prefix + (abs / 100000000).toFixed(2) + "亿"
    if (abs >= 10000) return prefix + (abs / 10000).toFixed(1) + "万"
    return prefix + abs.toFixed(0)
  },

  getFlowClass(amount) {
    var value = Number(amount) || 0
    return value > 0 ? "rise" : value < 0 ? "fall" : "flat"
  },

  getSourceText(source) {
    return source === "rank-derived-sector-rank" ? "活跃板块归纳" : "实时板块"
  },

  formatTime(timestamp) {
    var date = new Date(timestamp)
    var pad = function(value) { return String(value).padStart(2, "0") }
    return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds())
  }
})
