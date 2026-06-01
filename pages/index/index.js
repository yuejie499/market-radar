const {
  requestMarket,
  rankSectors,
  rankStocks,
  formatAmount
} = require("../../utils/marketService")

const MARKET_SESSION = { morning: [930, 1130], afternoon: [1300, 1500] }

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
    warningText: "",
    sentiment: "",
    sentimentClass: "neutral",
    highlights: [],
    tradeStatus: "waiting",
    marketStateText: "",
    indicesAvgChange: "0.00%",
    indicesAvgClass: "flat",
    upCount: 0,
    downCount: 0,
    maxHeat: 100
  },

  onLoad() {
    this.refreshMarket()
    this.startAutoRefresh()
    this.updateTradeStatus()
  },

  onUnload() {
    this.stopAutoRefresh()
    if (this.tradeTimer) clearInterval(this.tradeTimer)
  },

  onPullDownRefresh() {
    this.refreshMarket().finally(() => wx.stopPullDownRefresh())
  },

  updateTradeStatus() {
    this.setData(this.getTradeStatus())
    this.tradeTimer = setInterval(() => {
      this.setData(this.getTradeStatus())
    }, 10000)
  },

  getTradeStatus() {
    const now = new Date()
    const day = now.getDay()
    const time = now.getHours() * 100 + now.getMinutes()
    const isWeekend = day === 0 || day === 6
    const isHoliday = false

    if (isWeekend || isHoliday) {
      return { tradeStatus: "closed", marketStateText: "休市中" }
    }

    if (time >= MARKET_SESSION.morning[0] && time < MARKET_SESSION.morning[1]) {
      return { tradeStatus: "open", marketStateText: "交易中 · 上午盘" }
    }

    if (time >= MARKET_SESSION.morning[1] && time < MARKET_SESSION.afternoon[0]) {
      return { tradeStatus: "break", marketStateText: "午间休市" }
    }

    if (time >= MARKET_SESSION.afternoon[0] && time < MARKET_SESSION.afternoon[1]) {
      return { tradeStatus: "open", marketStateText: "交易中 · 下午盘" }
    }

    if (time < MARKET_SESSION.morning[0]) {
      return { tradeStatus: "pre", marketStateText: "盘前 · 等待开盘" }
    }

    return { tradeStatus: "closed", marketStateText: "已收盘" }
  },

  refreshMarket() {
    if (this.data.loading) return Promise.resolve()

    this.setData({ loading: true })
    const app = getApp()
    return requestMarket(app.globalData)
      .then((market) => {
        const rawIndices = market.indices || []
        const rawSectors = rankSectors(market.sectors || [])
        const rawStocks = rankStocks(market.stocks || [])
        const indices = this.decorateItems(rawIndices)
        const sectors = this.decorateItems(rawSectors)
        const stocks = this.decorateItems(rawStocks)
        const sentiment = this.analyzeSentiment(indices, sectors, stocks)
        const maxHeat = Math.max(...sectors.map(s => s.score || 0), 100)

        const upCount = stocks.filter(s => (s.changePct || 0) > 0).length
        const downCount = stocks.filter(s => (s.changePct || 0) < 0).length
        const avgChange = indices.length
          ? indices.reduce((s, i) => s + (i.changePct || 0), 0) / indices.length
          : 0
        const avgPrefix = avgChange > 0 ? "+" : ""

        this.setData({
          indices,
          sectors: sectors.map(s => ({ ...s, heatRatio: maxHeat > 0 ? (s.score || 0) / maxHeat : 0 })),
          stocks,
          marketStatusText: sentiment.label,
          lastUpdatedText: this.formatTime(market.timestamp),
          dataSourceText: this.getSourceText(market.source),
          errorText: market.errorMessage || "",
          warningText: market.warningMessage || "",
          sentiment: sentiment.label,
          sentimentClass: sentiment.cssClass,
          highlights: sentiment.highlights,
          indicesAvgChange: avgPrefix + avgChange.toFixed(2) + "%",
          indicesAvgClass: avgChange > 0 ? "rise" : avgChange < 0 ? "fall" : "flat",
          upCount,
          downCount,
          maxHeat
        })
      })
      .finally(() => this.setData({ loading: false }))
  },

  startAutoRefresh() {
    const app = getApp()
    this.timer = setInterval(() => this.refreshMarket(), app.globalData.refreshIntervalMs)
  },

  stopAutoRefresh() {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  },

  decorateItems(items) {
    return items.map((item) => {
      const changePct = Number(item.changePct) || 0
      const prefix = changePct > 0 ? "+" : ""
      return {
        ...item,
        changePctText: prefix + changePct.toFixed(2) + "%",
        amountText: formatAmount(item.amount),
        trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat",
        absChangePct: Math.abs(changePct)
      }
    })
  },

  analyzeSentiment(indices, sectors, stocks) {
    if (!indices.length) {
      return { label: "暂无数据", cssClass: "neutral", highlights: [] }
    }

    const avg = indices.reduce((s, i) => s + (i.changePct || 0), 0) / indices.length
    const upCount = stocks.filter(s => (s.changePct || 0) > 0).length
    const stockCount = stocks.length || 1
    const upRatio = upCount / stockCount
    const topGainer = stocks.filter(s => s.changePct > 0).sort((a, b) => b.changePct - a.changePct)[0]
    const topSector = sectors[0]

    let label, cssClass
    const highlights = []

    if (avg > 0.5 && upRatio > 0.5) {
      label = "市场整体走强"
      cssClass = "bullish"
      highlights.push("主要指数集体上扬，市场情绪偏暖")
    } else if (avg > 0.1) {
      label = "市场温和偏强"
      cssClass = "mild-bullish"
      highlights.push("指数小幅上涨，市场总体平稳")
    } else if (avg < -0.5 && upRatio < 0.5) {
      label = "市场整体走弱"
      cssClass = "bearish"
      highlights.push("主要指数承压，市场情绪偏谨慎")
    } else if (avg < -0.1) {
      label = "市场温和偏弱"
      cssClass = "mild-bearish"
      highlights.push("指数小幅回调，市场表现偏弱")
    } else {
      label = "市场震荡整理"
      cssClass = "neutral"
      highlights.push("指数窄幅波动，市场方向不明朗")
    }

    if (topGainer) {
      highlights.push("领涨个股 " + topGainer.name + " " + topGainer.changePctText)
    }
    if (topSector) {
      highlights.push("热门板块 " + topSector.name + " " + topSector.changePctText)
    }

    return { label, cssClass, highlights }
  },

  getSourceText(source) {
    if (source === "mock") return "模拟数据"
    if (source === "eastmoney-cloud" || source === "tencent-cloud") return "云端实时"
    if (source === "eastmoney-public") return "本地实时"
    if (source === "cloud-unavailable") return "云函数未部署"
    return "实时接口"
  },

  formatTime(timestamp) {
    const date = new Date(timestamp)
    const pad = (v) => String(v).padStart(2, "0")
    return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds())
  }
})
