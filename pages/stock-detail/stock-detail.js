const { requestStockDetail, requestCompanyProfile, formatAmount } = require("../../utils/marketService")

Page({
  data: {
    code: "",
    name: "",
    loading: true,
    errorText: "",
    quote: null,
    fallbackQuote: null,
    kline: [],
    isFavorite: false,
    profile: null,
    profileLoading: false,

    // 格式化后的指标
    priceText: "--",
    changeText: "--",
    changePctText: "--",
    trendClass: "flat",
    amountText: "--",
    netInflowText: "--",
    netInflowClass: "flat",
    turnoverText: "--",
    peText: "--",
    pbText: "--",
    marketCapText: "--",
    highText: "--",
    lowText: "--",
    openText: "--",
    preCloseText: "--",
    volumeRatioText: "--",

    // K-line chart
    chartReady: false,
    chartWidth: 0,
    chartHeight: 0
  },

  onLoad(options) {
    const code = decodeURIComponent(options.code || "")
    const name = decodeURIComponent(options.name || "")
    if (!code) {
      this.setData({ loading: false, errorText: "缺少股票代码" })
      return
    }
    const fallbackQuote = this.buildFallbackQuote(options, code, name)
    this.setData({
      code,
      name,
      fallbackQuote
    })
    this.checkFavorite()
    this.processDetail({ quote: fallbackQuote, kline: [] })
    this.loadStockDetail()
    this.loadCompanyProfile()
  },

  onReady() {
    this.initChart()
  },

  onUnload() {
    if (this.timer) clearInterval(this.timer)
  },


  loadCompanyProfile() {
    this.setData({ profileLoading: true })
    var app = getApp()
    var that = this
    requestCompanyProfile(this.data.code, app.globalData).then(function(data) {
      if (data && data.mainBusiness) {
        data.fullName = data.fullName || that.data.name || that.data.code
        data.name = data.name || that.data.name || that.data.code
        that.setData({ profile: data, profileLoading: false })
      } else {
        that.setData({ profileLoading: false })
      }
    }).catch(function() {
      that.setData({ profileLoading: false })
    })
  },


  checkFavorite() {
    try {
      const favs = wx.getStorageSync("watchlist") || []
      this.setData({ isFavorite: favs.includes(this.data.code) })
    } catch (e) {}
  },

  toggleFavorite() {
    try {
      let favs = wx.getStorageSync("watchlist") || []
      const code = this.data.code
      if (favs.includes(code)) {
        favs = favs.filter(function(c) { return c !== code })
        wx.showToast({ title: "已取消收藏", icon: "none", duration: 1000 })
      } else {
        favs.push(code)
        wx.showToast({ title: "已加入自选", icon: "none", duration: 1000 })
      }
      wx.setStorageSync("watchlist", favs)
      this.setData({ isFavorite: favs.includes(code) })
    } catch (e) {
      wx.showToast({ title: "操作失败", icon: "none" })
    }
  },

  loadStockDetail() {
    const app = getApp()
    this.setData({ loading: !this.data.quote, errorText: "" })

    requestStockDetail(this.data.code, app.globalData).then(function(detail) {
      if (detail.error) {
        if (this.data.fallbackQuote) {
          this.processDetail({ quote: this.data.fallbackQuote, kline: detail.kline || [] })
          return
        }
        this.setData({ loading: false, errorText: detail.error })
        return
      }
      this.processDetail(detail)
    }.bind(this))
  },

  processDetail(detail) {
    const quote = detail.quote || this.data.fallbackQuote
    if (!quote) {
      this.setData({ loading: false, errorText: "无行情数据" })
      return
    }

    const changePct = Number(quote.changePct) || 0
    const prefix = changePct > 0 ? "+" : ""
    const trendClass = changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat"

    this.setData({
      loading: false,
      quote: quote,
      kline: detail.kline || [],
      priceText: Number(quote.price) > 0 ? Number(quote.price).toFixed(2) : "--",
      changeText: Number(quote.change) ? (Number(quote.change) > 0 ? "+" : "") + Number(quote.change).toFixed(2) : "--",
      changePctText: prefix + changePct.toFixed(2) + "%",
      trendClass: trendClass,
      amountText: formatAmount(quote.amount),
      netInflowText: this.formatSignedAmount(quote.netInflow),
      netInflowClass: this.getFlowClass(quote.netInflow),
      turnoverText: (Number(quote.turnoverRate) || 0).toFixed(2) + "%",
      peText: Number(quote.pe) > 0 ? Number(quote.pe).toFixed(2) : "--",
      pbText: Number(quote.pb) > 0 ? Number(quote.pb).toFixed(2) : "--",
      marketCapText: formatAmount(quote.marketCap),
      highText: Number(quote.high) > 0 ? Number(quote.high).toFixed(2) : "--",
      lowText: Number(quote.low) > 0 ? Number(quote.low).toFixed(2) : "--",
      openText: Number(quote.open) > 0 ? Number(quote.open).toFixed(2) : "--",
      preCloseText: Number(quote.preClose) > 0 ? Number(quote.preClose).toFixed(2) : "--",
      volumeRatioText: (Number(quote.volumeRatio) || 0).toFixed(2),
      name: quote.name || this.data.name
    })

    // Update navigation title
    wx.setNavigationBarTitle({ title: quote.name || this.data.code })

    // Draw chart after data is set
    if (this.data.chartReady && detail.kline && detail.kline.length) {
      var that = this
      setTimeout(function() { that.drawKlineChart() }, 500)
    }
  },

  buildFallbackQuote(options, code, name) {
    var price = Number(decodeURIComponent(options.price || ""))
    var changePct = Number(decodeURIComponent(options.changePct || ""))
    var amount = Number(decodeURIComponent(options.amount || ""))
    return {
      code: code,
      name: name || code,
      price: price || 0,
      change: Number(decodeURIComponent(options.change || "")) || 0,
      changePct: changePct || 0,
      amount: amount || 0,
      netInflow: Number(decodeURIComponent(options.netInflow || "")) || 0,
      turnoverRate: 0,
      pe: 0,
      pb: 0,
      marketCap: 0,
      high: price || 0,
      low: price || 0,
      open: price || 0,
      preClose: price || 0,
      volumeRatio: 0,
      sector: decodeURIComponent(options.sector || options.market || "")
    }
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

  initChart() {
    var that = this
    var sysInfo = wx.getSystemInfoSync()
    // Use old Canvas API (more reliable)
    var ctx = wx.createCanvasContext('kline-canvas')
    that._ctx = ctx

    // Get actual canvas dimensions
    wx.createSelectorQuery()
      .select('.chart-canvas')
      .boundingClientRect(function(rect) {
        var w = rect ? rect.width : 0
        var h = rect ? rect.height : 0
        if (!w || w < 100) { w = sysInfo.windowWidth - 48 }
        if (!h || h < 100) { h = 280 }
        that.setData({ chartReady: true, chartWidth: w, chartHeight: h })
        if (that.data.kline.length) {
          // Small delay to ensure canvas is ready
          setTimeout(function() { that.drawKlineChart() }, 300)
        }
      })
      .exec()
  },

  drawKlineChart() {
    var ctx = this._ctx
    if (!ctx) return

    var kline = this.data.kline
    var w = this.data.chartWidth
    var h = this.data.chartHeight
    if (!w || !h || !kline.length) return

    // Clear canvas
    ctx.clearRect(0, 0, w, h)

    // Calculate range
    var maxPrice = -Infinity, minPrice = Infinity
    kline.forEach(function(k) {
      if (k.high > maxPrice) maxPrice = k.high
      if (k.low < minPrice) minPrice = k.low
    })
    if (maxPrice === minPrice) { maxPrice += 1; minPrice -= 1 }
    var priceRange = maxPrice - minPrice
    var padding = { top: 20, bottom: 30, left: 0, right: 4 }
    var chartW = w - padding.left - padding.right
    var chartH = h - padding.top - padding.bottom

    // Draw grid lines
    ctx.strokeStyle = "#e5e7eb"
    ctx.lineWidth = 0.5
    for (var i = 0; i <= 4; i++) {
      var y = padding.top + (chartH / 4) * i
      ctx.beginPath()
      ctx.moveTo(padding.left, y)
      ctx.lineTo(w - padding.right, y)
      ctx.stroke()

      // Price label
      var price = maxPrice - (priceRange / 4) * i
      ctx.fillStyle = "#9ca3af"
      ctx.font = "10px -apple-system"
      ctx.textAlign = "left"
      ctx.fillText(price.toFixed(2), 4, y - 3)
    }

    // Calculate candle width
    var candleCount = kline.length
    var candleGap = 1
    var candleW = Math.max(2, (chartW - candleGap * (candleCount - 1)) / candleCount)
    if (candleW > 12) candleW = 12

    // Draw candles
    kline.forEach(function(k, index) {
      var x = padding.left + index * (candleW + candleGap) + candleW / 2
      if (x > w - padding.right) return

      var openY = padding.top + ((maxPrice - k.open) / priceRange) * chartH
      var closeY = padding.top + ((maxPrice - k.close) / priceRange) * chartH
      var highY = padding.top + ((maxPrice - k.high) / priceRange) * chartH
      var lowY = padding.top + ((maxPrice - k.low) / priceRange) * chartH

      var isRise = k.close >= k.open
      var color = isRise ? "#d93025" : "#0f8f5f"

      // Wick
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, highY)
      ctx.lineTo(x, lowY)
      ctx.stroke()

      // Body
      var bodyTop = isRise ? closeY : openY
      var bodyH = Math.max(1, Math.abs(closeY - openY))
      ctx.fillStyle = color
      ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH)
    })

    // Date labels (show ~5 evenly spaced)
    var labelCount = Math.min(5, kline.length)
    var step = Math.floor(kline.length / labelCount)
    if (step < 1) step = 1
    ctx.fillStyle = "#9ca3af"
    ctx.font = "10px -apple-system"
    ctx.textAlign = "center"
    for (var j = 0; j < kline.length; j += step) {
      var kx = padding.left + j * (candleW + candleGap) + candleW / 2
      if (kx > w - padding.right) break
      var dateStr = kline[j].date
      // Show only month-day
      var parts = dateStr.split("-")
      ctx.fillText((parts[1] || "") + "/" + (parts[2] || ""), kx, h - 6)
    }

    // Render after every chart element, including date labels, has been drawn.
    ctx.draw()
  },

  onShareAppMessage() {
    var title = this.data.name + " " + this.data.changePctText
    return { title: title, path: "/pages/stock-detail/stock-detail?code=" + this.data.code + "&name=" + this.data.name }
  }
})
