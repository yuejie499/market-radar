const {
  requestMarket,
  rankSectors,
  rankStocks,
  formatAmount
} = require("../../utils/marketService")

Page({
  data: {
    loading: false,
    indices: [],
    sectors: [],
    stocks: [],
    marketStatusText: "等待刷新",
    lastUpdatedText: "--:--:--",
    dataSourceText: "等待数据",
    errorText: "",
    warningText: ""
  },

  onLoad() {
    this.refreshMarket()
    this.startAutoRefresh()
  },

  onUnload() {
    this.stopAutoRefresh()
  },

  onPullDownRefresh() {
    this.refreshMarket().finally(() => wx.stopPullDownRefresh())
  },

  refreshMarket() {
    if (this.data.loading) {
      return Promise.resolve()
    }

    this.setData({ loading: true })
    const app = getApp()
    return requestMarket(app.globalData)
      .then((market) => {
        const indices = this.decorateItems(market.indices)
        const sectors = this.decorateItems(rankSectors(market.sectors))
        const stocks = this.decorateItems(rankStocks(market.stocks))

        this.setData({
          indices,
          sectors,
          stocks,
          marketStatusText: this.getMarketStatus(indices),
          lastUpdatedText: this.formatTime(market.timestamp),
          dataSourceText: this.getSourceText(market.source),
          errorText: market.errorMessage || "",
          warningText: market.warningMessage || ""
        })
      })
      .finally(() => {
        this.setData({ loading: false })
      })
  },

  startAutoRefresh() {
    const app = getApp()
    this.timer = setInterval(() => {
      this.refreshMarket()
    }, app.globalData.refreshIntervalMs)
  },

  stopAutoRefresh() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  },

  decorateItems(items) {
    return items.map((item) => {
      const changePct = Number(item.changePct) || 0
      const prefix = changePct > 0 ? "+" : ""
      return {
        ...item,
        changePctText: `${prefix}${changePct.toFixed(2)}%`,
        amountText: formatAmount(item.amount),
        trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat"
      }
    })
  },

  getMarketStatus(indices) {
    if (!indices.length) {
      return "暂无数据"
    }

    const average = indices.reduce((sum, item) => sum + Number(item.changePct || 0), 0) / indices.length
    if (average > 0.4) {
      return "整体走强"
    }
    if (average < -0.4) {
      return "整体走弱"
    }
    return "震荡整理"
  },

  getSourceText(source) {
    if (source === "mock") {
      return "模拟数据"
    }
    if (source === "eastmoney-cloud") {
      return "云端实时"
    }
    if (source === "tencent-cloud") {
      return "云端实时"
    }
    if (source === "eastmoney-public") {
      return "本地实时"
    }
    if (source === "cloud-unavailable") {
      return "云函数未部署"
    }
    return "实时接口"
  },

  formatTime(timestamp) {
    const date = new Date(timestamp)
    const pad = (value) => String(value).padStart(2, "0")
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  }
})
