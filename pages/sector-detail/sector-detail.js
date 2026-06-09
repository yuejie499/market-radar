const { requestSectorDetail, formatAmount } = require("../../utils/marketService")

Page({
  data: {
    code: "",
    name: "板块详情",
    trend: "",
    loading: false,
    errorText: "",
    activeTab: "gainers",
    topGainers: [],
    topLosers: [],
    displayList: [],
    emptyText: "暂无板块成分股数据",
    sourceText: "",
    lastUpdatedText: "--:--:--"
  },

  onLoad(options) {
    var code = this.cleanParam(options.code)
    var name = this.cleanParam(options.name)
    this.setData({
      code: code || name,
      name: name || code || "板块详情",
      trend: this.cleanParam(options.trend),
      activeTab: this.getInitialTab(this.cleanParam(options.trend))
    })
    this.loadSector()
  },

  onPullDownRefresh() {
    this.loadSector().finally(function() {
      wx.stopPullDownRefresh()
    })
  },

  loadSector() {
    if (!this.data.code) {
      this.setData({ errorText: "板块代码缺失" })
      return Promise.resolve()
    }
    this.setData({ loading: true, errorText: "" })
    var that = this
    return requestSectorDetail({ code: this.data.code, name: this.data.name }, getApp().globalData).then(function(data) {
      var gainers = that.decorateItems(data.topGainers || [])
      var losers = that.decorateItems(data.topLosers || [])
      var activeTab = that.pickAvailableTab(that.data.activeTab, gainers, losers)
      that.setData({
        topGainers: gainers,
        topLosers: losers,
        activeTab: activeTab,
        displayList: activeTab === "gainers" ? gainers : losers,
        emptyText: that.getEmptyText(activeTab),
        sourceText: that.getSourceText(data.source),
        lastUpdatedText: that.formatTime(data.timestamp),
        errorText: gainers.length || losers.length ? "" : "板块成分股暂不可用"
      })
    }).catch(function(error) {
      that.setData({ errorText: error && error.message ? error.message : "板块成分股暂不可用" })
    }).finally(function() {
      that.setData({ loading: false })
    })
  },

  switchTab(e) {
    var tab = e.currentTarget.dataset.tab
    if (!tab || tab === this.data.activeTab) return
    this.setData({
      activeTab: tab,
      displayList: tab === "gainers" ? this.data.topGainers : this.data.topLosers,
      emptyText: this.getEmptyText(tab)
    })
  },

  getEmptyText(tab) {
    return tab === "losers" ? "暂无下跌个股" : "暂无上涨个股"
  },

  getInitialTab(trend) {
    return trend === "weak" || trend === "losers" ? "losers" : "gainers"
  },

  pickAvailableTab(tab, gainers, losers) {
    if (tab === "losers" && losers.length) return "losers"
    if (tab === "gainers" && gainers.length) return "gainers"
    if (gainers.length) return "gainers"
    if (losers.length) return "losers"
    return tab || "gainers"
  },

  cleanParam(value) {
    var decoded = ""
    try {
      decoded = decodeURIComponent(value || "")
    } catch (e) {
      decoded = String(value || "")
    }
    decoded = decoded.trim()
    if (!decoded || decoded === "undefined" || decoded === "null" || decoded === "--") return ""
    return decoded
  },

  getSourceText(source) {
    if (source === "eastmoney-sector-detail") return "实时成分股"
    if (source === "eastmoney-sector-name-scan") return "行业扫描"
    if (source === "overview-rank-sector-fallback") return "活跃榜单归纳"
    return "板块数据"
  },

  decorateItems(items) {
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

  navigateToStock(e) {
    var dataset = e.currentTarget.dataset || {}
    var code = dataset.code
    if (!code) return
    var params = [
      "code=" + encodeURIComponent(code),
      "name=" + encodeURIComponent(dataset.name || "")
    ]
    ;["price", "change", "changePct", "amount", "netInflow", "sector", "market"].forEach(function(key) {
      if (dataset[key] !== undefined && dataset[key] !== null && dataset[key] !== "") {
        params.push(key + "=" + encodeURIComponent(dataset[key]))
      }
    })
    wx.navigateTo({
      url: "/pages/stock-detail/stock-detail?" + params.join("&")
    })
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

  formatTime(timestamp) {
    var date = new Date(timestamp)
    var pad = function(value) { return String(value).padStart(2, "0") }
    return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds())
  }
})
