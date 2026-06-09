const {
  requestMarket,
  requestMarketBreadth,
  requestStockSearch,
  requestSectorRank,
  requestDragonTigerRank,
  formatAmount
} = require("../../utils/marketService")

const MARKET_SESSION = { morning: [930, 1130], afternoon: [1300, 1500] }

Page({
  data: {
    loading: false,
    indices: [],
    sectors: [],
    weakSectors: [],
    sectorCount: 0,
    hotSectorLead: null,
    weakSectorLead: null,
    sectorInsights: [],
    sectorMetaText: "看资金和涨跌方向",
    stocks: [],
    marketStatusText: "等待刷新",
    lastUpdatedText: "--:--:--",
    dataSourceText: "等待数据",
    errorText: "",
    sentiment: "",
    sentimentClass: "neutral",
    highlights: [],
    tradeStatus: "waiting",
    marketStateText: "",
    indicesAvgChange: "0.00%",
    indicesAvgClass: "flat",
    upCount: "--",
    downCount: "--",
    marketFundFlow: null,
    marketStats: null,
    marketFundFlowText: "--",
    marketFundFlowClass: "flat",
    marketTrend: null,
    marketTrendMetrics: [],
    marketTemperatureScore: 0,
    marketTemperatureLabel: "等待数据",
    marketTemperatureClass: "neutral",
    marketTemperatureDesc: "",
    guideCards: [],
    watchSignalCards: [],
    watchAlerts: [],
    breadth: null,
    breadthUpPct: 0,
    breadthDownPct: 0,
    showWatchlistOnly: false,
    watchlist: [],
    watchlistStocks: [],
    filteredStocks: [],
    searchKeyword: '',
    searchResults: [],
    showSearch: false,
    searching: false,
    searchTimeout: false,
    topGainers: [],
    topLosers: [],
    bjGainers: [],
    bjLosers: [],
    bjRankSummaryText: "北交所单独查看",
    displayTopGainers: [],
    displayTopLosers: [],
    gainersExpanded: false,
    losersExpanded: false,
    dataHealthItems: [],
    totalVolume: 0,
    totalAmountText: "--",
    volumeStatus: "",
    volumeStatusClass: "flat",
    dragonTigerItems: [],
    dragonTigerDateText: "",
    dragonTigerSourceText: "等待数据"
  },

  onLoad() {
    this.loadWatchlist()
    this.refreshMarket()
    this.refreshMarketBreadth()
    this.refreshDragonTiger()
    this.startAutoRefresh()
    this.updateTradeStatus()
  },

  onUnload() {
    this.stopAutoRefresh()
    if (this.tradeTimer) clearInterval(this.tradeTimer)
  },

  onPullDownRefresh() {
    this.refreshDashboard().finally(() => wx.stopPullDownRefresh())
  },

  refreshDashboard() {
    return Promise.allSettled([
      this.refreshMarket(),
      this.refreshMarketBreadth(),
      this.refreshDragonTiger()
    ]).then(function() {})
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
    var app = getApp()
    var that = this
    return requestMarket(app.globalData)
      .then(function(market) {
        var rawIndices = market.indices || []
        var rawSectors = market.sectors || []
        var rawStocks = market.stocks || []

        // Decorate all items
        var indices = that.decorateItems(rawIndices)
        var sectors = that.decorateItems(rawSectors)
        var weakSectors = that.decorateItems(market.weakSectors || [])
        var sectorSides = that.ensureSectorSides(sectors, weakSectors)
        sectors = sectorSides.sectors
        weakSectors = sectorSides.weakSectors
        var sectorRequestEmpty = !sectors.length && !weakSectors.length
        var usingPreviousSectors = false
        if (sectorRequestEmpty && ((that.data.sectors && that.data.sectors.length) || (that.data.weakSectors && that.data.weakSectors.length))) {
          sectors = that.data.sectors || []
          weakSectors = that.data.weakSectors || []
          sectorSides = that.ensureSectorSides(sectors, weakSectors)
          sectors = sectorSides.sectors
          weakSectors = sectorSides.weakSectors
          usingPreviousSectors = true
        }

        // Use rankings from cloud function / server (全市场排行)
        var splitRanks = that.splitGainersLosers(rawStocks)
        var topGainers = that.decorateItems((market.topGainers && market.topGainers.length) ? market.topGainers : splitRanks.topGainers)
        var topLosers = that.decorateItems((market.topLosers && market.topLosers.length) ? market.topLosers : splitRanks.topLosers)

        // For legacy compatibility: keep stocks from decorated rawStocks
        var stocks = that.decorateItems(rawStocks).slice(0, 20)
        var breadth = market.breadth && market.breadth.total ? market.breadth : (that.data.breadth && that.data.breadth.total ? that.data.breadth : null)
        var sentiment = that.analyzeSentiment(indices, sectors, stocks, breadth)
        var marketStats = market.marketStats || market.marketFundFlow || null
        var trendMetrics = that.buildTrendMetrics(market.marketTrend)
        var readout = that.buildMarketReadout(indices, sectors, weakSectors, topGainers, topLosers, breadth, marketStats, market.marketFundFlow, market.marketTrend)
        var volumeReadout = that.buildVolumeReadout(marketStats)
        var dataHealthItems = that.buildDataHealthItems(market, breadth, market.marketTrend)

        var upCount = breadth ? Number(breadth.upCount) || 0 : "--"
        var downCount = breadth ? Number(breadth.downCount) || 0 : "--"
        var avgChange = indices.length
          ? indices.reduce(function(s, i) { return s + (i.changePct || 0) }, 0) / indices.length
          : 0
        var avgPrefix = avgChange > 0 ? "+" : ""

        // Load watchlist
        try {
          var favs = wx.getStorageSync("watchlist") || []
          that.setData({ watchlist: favs })
        } catch (e) {}

        that.setData({
          indices: indices,
          sectors: sectors.slice(0, 8),
          weakSectors: weakSectors.slice(0, 8),
          sectorCount: usingPreviousSectors ? (that.data.sectorCount || sectorSides.total || Math.max(sectors.length, weakSectors.length)) : (market.sectorTotal || sectorSides.total || Math.max(sectors.length, weakSectors.length)),
          hotSectorLead: sectors.length ? sectors[0] : null,
          weakSectorLead: weakSectors.length ? weakSectors[0] : null,
          sectorInsights: that.buildSectorInsights(sectors, weakSectors),
          sectorMetaText: usingPreviousSectors ? "上一份板块" : (market.sectorSource === "rank-derived" ? "榜单归纳" : "实时板块"),
          topGainers: topGainers,
          topLosers: topLosers,
          bjGainers: market.bjGainers || [],
          bjLosers: market.bjLosers || [],
          bjRankSummaryText: that.buildBjRankSummary(market.bjGainers || [], market.bjLosers || []),
          displayTopGainers: that.getDisplayRank(topGainers, that.data.gainersExpanded),
          displayTopLosers: that.getDisplayRank(topLosers, that.data.losersExpanded),
          marketStatusText: sentiment.label,
          lastUpdatedText: that.formatTime(market.timestamp),
          dataSourceText: that.getSourceText(market.source),
          errorText: market.errorMessage || "",
          breadth: breadth,
          breadthUpPct: breadth && breadth.total ? Math.round((breadth.upCount / breadth.total) * 100) : 0,
          breadthDownPct: breadth && breadth.total ? Math.round((breadth.downCount / breadth.total) * 100) : 0,
          marketFundFlow: market.marketFundFlow || null,
          marketStats: marketStats,
          marketFundFlowText: market.marketFundFlow ? that.formatSignedAmount(market.marketFundFlow.netInflow) : "--",
          marketFundFlowClass: market.marketFundFlow ? that.getFlowClass(market.marketFundFlow.netInflow) : "flat",
          marketTrend: market.marketTrend || null,
          marketTrendMetrics: trendMetrics,
          dataHealthItems: dataHealthItems,
          marketTemperatureScore: readout.score,
          marketTemperatureLabel: readout.label,
          marketTemperatureClass: readout.cssClass,
          marketTemperatureDesc: readout.desc,
          guideCards: readout.guideCards,
          watchSignalCards: readout.watchSignalCards,
          watchAlerts: readout.watchAlerts,
          sentiment: sentiment.label,
          sentimentClass: sentiment.cssClass,
          highlights: readout.signals.length ? readout.signals : sentiment.highlights,
          indicesAvgChange: avgPrefix + avgChange.toFixed(2) + "%",
          indicesAvgClass: avgChange > 0 ? "rise" : avgChange < 0 ? "fall" : "flat",
          upCount: upCount,
          downCount: downCount,
          totalVolume: marketStats && marketStats.totalAmount ? marketStats.totalAmount : 0,
          volumeStatus: volumeReadout.status,
          volumeStatusClass: volumeReadout.cssClass,
          totalAmountText: volumeReadout.amountText
        })
        if (sectorRequestEmpty) {
          that.refreshSectorRankFallback()
        }
      })
      .finally(function() { that.setData({ loading: false }) })
  },

  refreshSectorRankFallback() {
    var that = this
    return requestSectorRank(getApp().globalData).then(function(data) {
      var sectors = that.decorateItems(data.sectors || [])
      var weakSectors = that.decorateItems(data.weakSectors || [])
      var sectorSides = that.ensureSectorSides(sectors, weakSectors)
      sectors = sectorSides.sectors
      weakSectors = sectorSides.weakSectors
      if (!sectors.length && !weakSectors.length) return
      that.setData({
        sectors: sectors.slice(0, 8),
        weakSectors: weakSectors.slice(0, 8),
        sectorCount: data.total || sectorSides.total || Math.max(sectors.length, weakSectors.length),
        hotSectorLead: sectors.length ? sectors[0] : null,
        weakSectorLead: weakSectors.length ? weakSectors[0] : null,
        sectorInsights: that.buildSectorInsights(sectors, weakSectors),
        sectorMetaText: data.source === "rank-derived-sector-rank" ? "榜单归纳" : "实时板块"
      })
    }).catch(function() {})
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
        netInflowText: this.formatSignedAmount(item.netInflow),
        flowClass: this.getFlowClass(item.netInflow),
        trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat",
        absChangePct: Math.abs(changePct)
      }
    })
  },

  getDisplayRank(items, expanded) {
    return expanded ? items.slice(0, 100) : items.slice(0, 20)
  },

  toggleGainersExpanded() {
    var expanded = !this.data.gainersExpanded
    this.setData({
      gainersExpanded: expanded,
      displayTopGainers: this.getDisplayRank(this.data.topGainers, expanded)
    })
  },

  toggleLosersExpanded() {
    var expanded = !this.data.losersExpanded
    this.setData({
      losersExpanded: expanded,
      displayTopLosers: this.getDisplayRank(this.data.topLosers, expanded)
    })
  },

  buildBjRankSummary(gainers, losers) {
    var up = Array.isArray(gainers) ? gainers.length : 0
    var down = Array.isArray(losers) ? losers.length : 0
    if (!up && !down) return "北交所单独查看"
    return "涨幅" + up + "只 · 跌幅" + down + "只"
  },

  navigateToBjRank() {
    wx.navigateTo({ url: "/pages/bj-rank/bj-rank" })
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
        "&trend=" + encodeURIComponent(this.cleanDatasetValue(dataset.trend) || "")
    })
  },

  cleanDatasetValue(value) {
    var text = String(value === undefined || value === null ? "" : value).trim()
    if (!text || text === "undefined" || text === "null" || text === "--") return ""
    return text
  },

  navigateToSectors() {
    wx.navigateTo({ url: "/pages/sectors/sectors" })
  },

  navigateToDragonTiger() {
    wx.navigateTo({ url: "/pages/dragon-tiger/dragon-tiger" })
  },

  refreshDragonTiger() {
    var that = this
    return requestDragonTigerRank(getApp().globalData).then(function(data) {
      var items = that.decorateDragonTigerItems(data.items || [])
      if (!items.length && that.data.dragonTigerItems.length) return
      that.setData({
        dragonTigerItems: items.slice(0, 3),
        dragonTigerDateText: data.tradeDate || "",
        dragonTigerSourceText: data.source && data.source.indexOf("cache") >= 0 ? "缓存龙虎榜" : "龙虎榜明细"
      })
    }).catch(function() {})
  },

  decorateDragonTigerItems(items) {
    return (items || []).map(function(item) {
      var changePct = Number(item.changePct) || 0
      var netAmount = Number(item.netAmount) || 0
      return Object.assign({}, item, {
        changePctText: item.changePctText || ((changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%"),
        netAmountText: item.netAmountText || this.formatSignedAmount(netAmount),
        buyAmountText: item.buyAmountText || this.formatSignedAmount(item.buyAmount),
        sellAmountText: item.sellAmountText || this.formatSignedAmount(item.sellAmount),
        trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat",
        flowClass: this.getFlowClass(netAmount)
      })
    }.bind(this))
  },

  buildSectorInsights(sectors, weakSectors) {
    return (sectors || []).slice(0, 6).map(function(item, index) {
      return Object.assign({}, item, {
        insightType: "hot",
        insightLabel: "TOP" + (index + 1),
        insightText: "领涨 " + (item.leadingStock || "--") + " · 资金 " + (item.netInflow > 0 ? "流入 " : item.netInflow < 0 ? "流出 " : "持平 ") + (item.netInflowText || "0")
      })
    })
  },

  ensureSectorSides(sectors, weakSectors) {
    var mergedMap = {}
    ;(sectors || []).concat(weakSectors || []).forEach(function(item) {
      if (!item || !item.name) return
      if (!mergedMap[item.name]) mergedMap[item.name] = item
    })
    var merged = Object.keys(mergedMap).map(function(key) { return mergedMap[key] })
    var hot = (sectors || []).filter(function(item) { return item && item.name })
    var weak = (weakSectors || []).filter(function(item) { return item && item.name })
    if (!hot.length && merged.length) {
      hot = merged.slice().sort(function(a, b) {
        return (Number(b.changePct) || 0) - (Number(a.changePct) || 0)
      })
    }
    if (!weak.length && merged.length) {
      weak = merged.slice().sort(function(a, b) {
        return (Number(a.changePct) || 0) - (Number(b.changePct) || 0)
      })
    }
    return {
      sectors: hot,
      weakSectors: weak,
      total: merged.length
    }
  },



  analyzeVolume(stocks) {
    if (!stocks || !stocks.length) return
    // Sum total volume (成交额)
    var totalVol = 0
    var avgTurnover = 0
    stocks.forEach(function(s) {
      totalVol += Number(s.amount) || 0
      avgTurnover += Number(s.turnoverRate) || 0
    })
    avgTurnover = avgTurnover / stocks.length

    // Determine volume status based on average turnover
    var status, cls
    if (avgTurnover > 3) { status = '明显放量'; cls = 'bullish' }
    else if (avgTurnover > 1.5) { status = '温和放量'; cls = 'mild-bullish' }
    else if (avgTurnover < 0.5) { status = '明显缩量'; cls = 'bearish' }
    else if (avgTurnover < 1) { status = '温和缩量'; cls = 'mild-bearish' }
    else { status = '量能正常'; cls = 'neutral' }

    this.setData({
      totalVolume: totalVol,
      avgTurnover: avgTurnover.toFixed(2),
      volumeStatus: status,
      volumeStatusClass: cls
    })
  },


  splitGainersLosers(rawStocks) {
    var decorated = rawStocks.map(function(item) {
      var cp = Number(item.changePct) || 0
      return {
        code: item.code,
        name: item.name,
        price: Number(item.price) || 0,
        changePct: cp,
        changePctText: (cp > 0 ? '+' : '') + cp.toFixed(2) + '%',
        amount: Number(item.amount) || 0,
        amountText: this.formatAmountFn(Number(item.amount) || 0),
        netInflow: Number(item.netInflow) || 0,
        netInflowText: this.formatSignedAmount(Number(item.netInflow) || 0),
        flowClass: this.getFlowClass(Number(item.netInflow) || 0),
        sector: item.sector || 'A股',
        turnoverRate: Number(item.turnoverRate) || 0,
        trendClass: cp > 0 ? 'rise' : cp < 0 ? 'fall' : 'flat'
      }
    }.bind(this)).filter(function(s) { return s.price > 0 })

    var sorted = decorated.sort(function(a, b) { return b.changePct - a.changePct })
    var topGainers = sorted.filter(function(s) { return s.changePct > 0 }).slice(0, 100)
    var topLosers = decorated.sort(function(a, b) { return a.changePct - b.changePct }).filter(function(s) { return s.changePct < 0 }).slice(0, 100)
    return { topGainers: topGainers, topLosers: topLosers }
  },

  formatAmountFn(amount) {
    var value = Number(amount) || 0
    if (value >= 100000000) return (value / 100000000).toFixed(1) + '亿'
    if (value >= 10000) return (value / 10000).toFixed(1) + '万'
    return value.toFixed(0)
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

  formatPct(value) {
    var num = Number(value) || 0
    return (num > 0 ? "+" : "") + num.toFixed(2) + "%"
  },

  clamp(value, min, max) {
    return Math.max(min, Math.min(max, value))
  },

  buildTrendMetrics(trend) {
    if (!trend) return []
    return [
      { label: "收盘位置", value: this.formatPct(trend.closePct), cssClass: Number(trend.closePct) > 0 ? "rise" : Number(trend.closePct) < 0 ? "fall" : "flat" },
      { label: "日内振幅", value: this.formatPct(trend.rangePct), cssClass: "flat" },
      { label: "高位回落", value: this.formatPct(trend.pullbackPct), cssClass: Number(trend.pullbackPct) > 0.5 ? "fall" : "flat" }
    ]
  },

  buildDataHealthItems(market, breadth, marketTrend) {
    var source = String(market.source || "")
    var items = []
    items.push({
      label: "主行情",
      value: source.indexOf("-cache") > 0 ? "缓存" : "实时",
      cssClass: source.indexOf("-cache") > 0 ? "warn" : "ok"
    })
    items.push({
      label: "涨跌家数",
      value: breadth && breadth.total ? "实时" : "缺失",
      cssClass: breadth && breadth.total ? "ok" : "bad"
    })
    items.push({
      label: "板块",
      value: market.sectorSource === "rank-derived" ? "归纳" : "实时",
      cssClass: market.sectorSource === "rank-derived" ? "warn" : "ok"
    })
    items.push({
      label: "分时",
      value: marketTrend ? "实时" : "缺失",
      cssClass: marketTrend ? "ok" : "bad"
    })
    items.push({
      label: "资金",
      value: market.marketFundFlow ? "实时" : "暂缺",
      cssClass: market.marketFundFlow ? "ok" : "warn"
    })
    return items
  },

  buildMarketReadout(indices, sectors, weakSectors, topGainers, topLosers, breadth, marketStats, marketFundFlow, marketTrend) {
    var avg = indices.length
      ? indices.reduce(function(sum, item) { return sum + (Number(item.changePct) || 0) }, 0) / indices.length
      : 0
    var total = breadth && breadth.total ? Number(breadth.total) : (marketStats && marketStats.total ? Number(marketStats.total) : 0)
    var upCount = breadth && breadth.total ? Number(breadth.upCount) || 0 : (marketStats && marketStats.upCount ? Number(marketStats.upCount) : 0)
    var downCount = breadth && breadth.total ? Number(breadth.downCount) || 0 : (marketStats && marketStats.downCount ? Number(marketStats.downCount) : 0)
    var upRatio = total ? upCount / total : 0
    var flowAvailable = marketFundFlow && marketFundFlow.netInflow !== null && marketFundFlow.netInflow !== undefined
    var flow = flowAvailable ? Number(marketFundFlow.netInflow) || 0 : 0
    var strongUpCount = marketStats && marketStats.strongUpCount !== undefined
      ? Number(marketStats.strongUpCount) || 0
      : topGainers.filter(function(item) { return Number(item.changePct) >= 5 }).length
    var strongDownCount = marketStats && marketStats.strongDownCount !== undefined
      ? Number(marketStats.strongDownCount) || 0
      : topLosers.filter(function(item) { return Number(item.changePct) <= -5 }).length

    var flowScore = flowAvailable ? this.clamp(flow / 10000000000 * 8, -10, 10) : 0
    var strongScore = total ? this.clamp((strongUpCount - strongDownCount) / total * 120, -8, 8) : 0
    var score = Math.round(this.clamp(50 + avg * 10 + (upRatio - 0.5) * 42 + flowScore + strongScore, 0, 100))

    var label = "震荡整理"
    var cssClass = "neutral"
    var desc = "指数和个股分化，先看热点能否持续。"
    if (score >= 75) {
      label = "热度很强"
      cssClass = "bullish"
      desc = "指数、个股和资金整体偏强，市场情绪较活跃。"
    } else if (score >= 60) {
      label = "温和偏强"
      cssClass = "mild-bullish"
      desc = "赚钱效应尚可，适合重点观察强势板块延续性。"
    } else if (score < 30) {
      label = "热度较弱"
      cssClass = "bearish"
      desc = "下跌家数较多或资金偏流出，先控制观察节奏。"
    } else if (score < 45) {
      label = "温和偏弱"
      cssClass = "mild-bearish"
      desc = "市场偏谨慎，弱势板块和资金流出方向需要留意。"
    }

    var profitPct = total ? Math.round(upRatio * 100) : "--"
    var flowText = this.formatSignedAmount(flow)
    var flowClass = this.getFlowClass(flow)
    var topSector = sectors && sectors.length ? sectors[0] : null
    var weakSector = weakSectors && weakSectors.length ? weakSectors[0] : null
    var topGainer = topGainers && topGainers.length ? topGainers[0] : null
    var topLoser = topLosers && topLosers.length ? topLosers[0] : null
    var signals = []

    if (total) signals.push("赚钱效应 " + profitPct + "%，上涨 " + upCount + " 家，下跌 " + downCount + " 家")
    if (marketTrend) signals.push("大盘走势 " + marketTrend.label + "，" + marketTrend.desc)
    if (topSector) signals.push("最热板块 " + topSector.name + " " + topSector.changePctText + "，资金 " + (topSector.netInflow > 0 ? "流入" : topSector.netInflow < 0 ? "流出" : "持平") + " " + topSector.netInflowText)
    if (weakSector) signals.push("最弱板块 " + weakSector.name + " " + weakSector.changePctText + "，适合观察风险是否扩散")
    if (topGainer && topLoser) signals.push("领涨 " + topGainer.name + " " + topGainer.changePctText + "；领跌 " + topLoser.name + " " + topLoser.changePctText)
    if (flowAvailable && flow) signals.push("市场资金方向 " + (flow > 0 ? "净流入 " : "净流出 ") + flowText)

    var hotAboveOne = (sectors || []).filter(function(item) { return Number(item.changePct) >= 1 }).length
    var weakBelowMinusOne = (weakSectors || []).filter(function(item) { return Number(item.changePct) <= -1 }).length
    var strongRatio = strongDownCount ? strongUpCount / Math.max(strongDownCount, 1) : strongUpCount
    var mainLineClass = topSector && Number(topSector.changePct) >= 2 && hotAboveOne >= 3 ? "rise" : topSector && Number(topSector.changePct) <= 0 ? "fall" : "flat"
    var riskClass = total && downCount / total >= 0.55 ? "fall" : total && downCount / total <= 0.45 ? "rise" : "flat"
    var rankClass = strongRatio >= 1.3 ? "rise" : strongRatio <= 0.8 && strongDownCount > 0 ? "fall" : "flat"
    var alerts = []
    if (topSector && Number(topSector.changePct) > 1 && Number(topSector.netInflow) < 0) {
      alerts.push(topSector.name + "涨幅靠前但资金流出，注意冲高回落。")
    }
    if (total && downCount / total >= 0.58) {
      alerts.push("下跌家数占比偏高，市场风险有扩散迹象。")
    }
    if (strongDownCount > strongUpCount && strongDownCount >= 20) {
      alerts.push("重挫个股多于强涨个股，短线情绪偏谨慎。")
    }
    if (marketTrend && marketTrend.cssClass === "mild-bearish") {
      alerts.push("指数分时冲高回落，追涨资金偏谨慎。")
    }

    return {
      score: score,
      label: label,
      cssClass: cssClass,
      desc: desc,
      signals: signals.slice(0, 5),
      watchSignalCards: [
        {
          label: "主线强度",
          value: topSector ? topSector.name : "--",
          desc: topSector ? topSector.changePctText + " · " + hotAboveOne + "个板块涨超1%" : "等待板块数据",
          cssClass: mainLineClass
        },
        {
          label: "风险扩散",
          value: total ? Math.round((downCount / total) * 100) + "%" : "--",
          desc: total ? "下跌家数占比" : "等待涨跌家数",
          cssClass: riskClass
        },
        {
          label: "强弱对比",
          value: strongUpCount + "/" + strongDownCount,
          desc: "强涨/重挫个股",
          cssClass: rankClass
        },
        {
          label: "弱势集中",
          value: weakSector ? weakSector.name : "--",
          desc: weakSector ? weakSector.changePctText + " · " + weakBelowMinusOne + "个板块跌超1%" : "等待板块数据",
          cssClass: weakBelowMinusOne >= 3 ? "fall" : "flat"
        }
      ],
      watchAlerts: alerts.slice(0, 3),
      guideCards: [
        { label: "赚钱效应", value: total ? profitPct + "%" : "--", desc: "上涨家数占比", cssClass: upRatio >= 0.55 ? "rise" : upRatio <= 0.45 ? "fall" : "flat" },
        { label: "强涨观察", value: String(strongUpCount), desc: "榜单涨超5%", cssClass: strongUpCount >= strongDownCount ? "rise" : "flat" },
        { label: "重挫观察", value: String(strongDownCount), desc: "榜单跌超5%", cssClass: strongDownCount > strongUpCount ? "fall" : "flat" },
        { label: "资金方向", value: flowAvailable ? flowText : "--", desc: flowAvailable ? (flow > 0 ? "行业净流入" : flow < 0 ? "行业净流出" : "持平") : "接口暂缺", cssClass: flowAvailable ? flowClass : "flat" }
      ]
    }
  },

  buildVolumeReadout(marketStats) {
    var amount = Number(marketStats && marketStats.totalAmount) || 0
    if (!amount) {
      return { status: "", cssClass: "flat", amountText: "--" }
    }
    if (amount >= 1200000000000) return { status: "成交很活跃", cssClass: "bullish", amountText: this.formatAmountFn(amount) }
    if (amount >= 900000000000) return { status: "成交活跃", cssClass: "mild-bullish", amountText: this.formatAmountFn(amount) }
    if (amount >= 600000000000) return { status: "成交温和", cssClass: "neutral", amountText: this.formatAmountFn(amount) }
    return { status: "成交偏低", cssClass: "mild-bearish", amountText: this.formatAmountFn(amount) }
  },



  doSearch() {
    var keyword = this.data.searchKeyword
    if (!keyword || keyword.trim().length < 1) {
      wx.showToast({ title: '请输入股票名称或代码', icon: 'none', duration: 1500 })
      return
    }
    if (this.searchTimer) clearTimeout(this.searchTimer)
    this.setData({ searching: true, searchResults: [], showSearch: false, searchTimeout: false })
    var that = this
    var timedOut = false
    // Manual timeout: full-market fuzzy search can take a little longer.
    var timeoutId = setTimeout(function() {
      timedOut = true
      that.setData({ searching: false, searchTimeout: true })
    }, 15000)
    requestStockSearch(keyword.trim(), getApp().globalData).then(function(results) {
      if (timedOut) return
      clearTimeout(timeoutId)
      that.setData({ searchResults: results, showSearch: true, searching: false, searchTimeout: results.length === 0 })
    }).catch(function() {
      if (timedOut) return
      clearTimeout(timeoutId)
      that.setData({ showSearch: true, searching: false, searchTimeout: true })
    })
  },


  onSearchInput(e) {
    var value = e.detail.value
    this.setData({ searchKeyword: value, searchResults: [], showSearch: false })
    if (this.searchTimer) clearTimeout(this.searchTimer)
    if (!value || value.length < 1) return
    var that = this
    this.searchTimer = setTimeout(function() {
      that.searchStocks(value)
    }, 300)
  },

  searchStocks(keyword) {
    var that = this
    var app = getApp()
    requestStockSearch(keyword, app.globalData).then(function(results) {
      that.setData({ searchResults: results, showSearch: true, searchTimeout: results.length === 0 })
    }).catch(function() {
      that.setData({ showSearch: true, searchTimeout: true })
    })
  },

  clearSearch() {
    this.setData({ searchKeyword: '', searchResults: [], showSearch: false })
    if (this.searchTimer) clearTimeout(this.searchTimer)
  },


  loadWatchlist() {
    try {
      var favs = wx.getStorageSync("watchlist") || []
      this.setData({ watchlist: favs })
    } catch (e) { this.setData({ watchlist: [] }) }
  },

  toggleWatchlistFilter() {
    var show = !this.data.showWatchlistOnly
    this.setData({
      showWatchlistOnly: show,
      filteredStocks: show
        ? this.data.stocks.filter(function(s) { return s._inWatchlist })
        : this.data.stocks
    })
  },

  toggleFavorite(e) {
    var code = e.currentTarget.dataset.code
    if (!code) return
    try {
      var favs = wx.getStorageSync("watchlist") || []
      var idx = favs.indexOf(code)
      if (idx >= 0) {
        favs.splice(idx, 1)
        wx.showToast({ title: "已取消收藏", icon: "none", duration: 1000 })
      } else {
        favs.push(code)
        wx.showToast({ title: "已加入自选", icon: "none", duration: 1000 })
      }
      wx.setStorageSync("watchlist", favs)
      this.setData({ watchlist: favs })
      this.refreshMarket()
    } catch (e) {}
  },

  navigateToStock(e) {
    var dataset = e.currentTarget.dataset || {}
    var code = dataset.code
    var name = dataset.name
    if (!code) return
    var params = [
      "code=" + encodeURIComponent(code),
      "name=" + encodeURIComponent(name || "")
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

  refreshMarketBreadth() {
    var app = getApp()
    requestMarketBreadth(app.globalData).then(function(data) {
      if (!data || !data.total) return
      this.setData({
        breadth: data,
        upCount: Number(data.upCount) || 0,
        downCount: Number(data.downCount) || 0,
        breadthUpPct: Math.round((data.upCount / data.total) * 100),
        breadthDownPct: Math.round((data.downCount / data.total) * 100)
      })
    }.bind(this)).catch(function() {})
  },

  analyzeSentiment(indices, sectors, stocks, breadth) {
    if (!indices.length) {
      return { label: "暂无数据", cssClass: "neutral", highlights: [] }
    }

    const avg = indices.reduce((s, i) => s + (i.changePct || 0), 0) / indices.length
    const upCount = breadth ? Number(breadth.upCount) || 0 : stocks.filter(s => (s.changePct || 0) > 0).length
    const stockCount = breadth && breadth.total ? Number(breadth.total) : (stocks.length || 1)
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
    if (source && source.indexOf("-cache") > 0) return "云端缓存"
    if (source === "eastmoney-cloud" || source === "tencent-cloud" || source === "sina-cloud") return "云端实时"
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
