const { requestDragonTigerRank, formatAmount } = require("../../utils/marketService")

Page({
  data: {
    loading: false,
    errorText: "",
    items: [],
    displayList: [],
    tradeDateText: "",
    lastUpdatedText: "--:--:--",
    sourceText: "等待数据",
    activeSort: "net"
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
    return requestDragonTigerRank(getApp().globalData).then(function(data) {
      var items = that.decorateItems(data.items || [])
      if (!items.length && that.data.items.length) {
        that.setData({ loading: false })
        return
      }
      that.setData({
        items: items,
        displayList: that.sortItems(items, that.data.activeSort),
        tradeDateText: data.tradeDate || "",
        lastUpdatedText: that.formatTime(data.timestamp),
        sourceText: data.source && data.source.indexOf("cache") >= 0 ? "缓存数据" : "东方财富龙虎榜",
        errorText: items.length ? "" : "龙虎榜数据暂不可用"
      })
    }).catch(function(error) {
      that.setData({ errorText: error && error.message ? error.message : "龙虎榜数据暂不可用" })
    }).finally(function() {
      that.setData({ loading: false })
    })
  },

  switchSort(e) {
    var sort = e.currentTarget.dataset.sort
    if (!sort || sort === this.data.activeSort) return
    this.setData({
      activeSort: sort,
      displayList: this.sortItems(this.data.items, sort)
    })
  },

  sortItems(items, sort) {
    var list = (items || []).slice()
    if (sort === "change") {
      return list.sort(function(a, b) {
        return (Number(b.changePct) || 0) - (Number(a.changePct) || 0)
      })
    }
    if (sort === "deal") {
      return list.sort(function(a, b) {
        return (Number(b.dealAmount) || 0) - (Number(a.dealAmount) || 0)
      })
    }
    return list.sort(function(a, b) {
      return (Number(b.netAmount) || 0) - (Number(a.netAmount) || 0)
    })
  },

  decorateItems(items) {
    return (items || []).map(function(item) {
      var changePct = Number(item.changePct) || 0
      var netAmount = Number(item.netAmount) || 0
      return Object.assign({}, item, {
        changePctText: item.changePctText || ((changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%"),
        netAmountText: item.netAmountText || this.formatSignedAmount(netAmount),
        buyAmountText: item.buyAmountText || formatAmount(item.buyAmount),
        sellAmountText: item.sellAmountText || formatAmount(item.sellAmount),
        dealAmountText: item.dealAmountText || formatAmount(item.dealAmount),
        turnoverText: ((Number(item.turnoverRate) || 0).toFixed(2) + "%"),
        trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat",
        flowClass: this.getFlowClass(netAmount)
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
    ;["price", "changePct", "netInflow", "sector", "market"].forEach(function(key) {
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
