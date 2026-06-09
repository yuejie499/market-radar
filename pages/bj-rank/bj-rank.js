const { requestBjRank, formatAmount } = require("../../utils/marketService")

Page({
  data: {
    loading: false,
    errorText: "",
    activeTab: "gainers",
    topGainers: [],
    topLosers: [],
    displayList: [],
    lastUpdatedText: "--:--:--"
  },

  onLoad() {
    this.loadRank()
  },

  onPullDownRefresh() {
    this.loadRank().finally(function() {
      wx.stopPullDownRefresh()
    })
  },

  loadRank() {
    this.setData({ loading: true, errorText: "" })
    var that = this
    return requestBjRank(getApp().globalData).then(function(data) {
      var gainers = that.decorateItems(data.topGainers || [])
      var losers = that.decorateItems(data.topLosers || [])
      that.setData({
        topGainers: gainers,
        topLosers: losers,
        displayList: that.data.activeTab === "gainers" ? gainers : losers,
        lastUpdatedText: that.formatTime(data.timestamp),
        errorText: gainers.length || losers.length ? "" : "北交所涨跌榜暂不可用"
      })
    }).catch(function(error) {
      that.setData({ errorText: error && error.message ? error.message : "北交所涨跌榜暂不可用" })
    }).finally(function() {
      that.setData({ loading: false })
    })
  },

  switchTab(e) {
    var tab = e.currentTarget.dataset.tab
    if (!tab || tab === this.data.activeTab) return
    this.setData({
      activeTab: tab,
      displayList: tab === "gainers" ? this.data.topGainers : this.data.topLosers
    })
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
    var pad = function(v) { return String(v).padStart(2, "0") }
    return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds())
  }
})
