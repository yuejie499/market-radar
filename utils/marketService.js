function requestMarket(config) {
  const options = typeof config === "string" ? { apiBaseUrl: config } : config || {}

  if (options.cloudFunctionName && wx.cloud) {
    return requestCloudMarketWithRetry(options.cloudFunctionName, 2)
      .catch((error) => {
        if (options.apiBaseUrl) {
          return requestHttpMarket(options.apiBaseUrl)
        }
        return normalizeMarket({
          source: "cloud-unavailable",
          errorMessage: error.message
        })
      })
  }

  return requestHttpMarket(options.apiBaseUrl)
}

function requestCloudMarketWithRetry(cloudFunctionName, maxAttempts) {
  var attempts = maxAttempts || 1
  var current = 0

  function run() {
    current += 1
    return requestCloudMarket(cloudFunctionName).catch(function(error) {
      if (current >= attempts) throw error
      return delay(700 * current).then(run)
    })
  }

  return run()
}

function requestCloudMarket(cloudFunctionName) {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: cloudFunctionName,
      success(res) {
        const data = res && res.result
        if (data && !data.error) {
          resolve(normalizeMarket(data))
          return
        }
        reject(new Error(data && data.message ? data.message : "Cloud market data unavailable"))
      },
      fail: reject
    })
  })
}

function requestHttpMarket(apiBaseUrl) {
  if (!apiBaseUrl) {
    return Promise.resolve(normalizeMarket({
      source: "unavailable",
      errorMessage: "实时行情接口暂不可用"
    }))
  }

  return new Promise((resolve) => {
    wx.request({
      url: `${apiBaseUrl}/market/overview`,
      method: "GET",
      timeout: 8000,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data) {
          resolve(normalizeMarket(res.data))
          return
        }
        resolve(normalizeMarket({
          source: "unavailable",
          errorMessage: "实时行情接口暂不可用"
        }))
      },
      fail() {
        resolve(normalizeMarket({
          source: "unavailable",
          errorMessage: "实时行情接口暂不可用"
        }))
      }
    })
  })
}



function callCloudAction(config, action, code, extraData) {
  var payload = Object.assign({ action: action, code: code || "" }, extraData || {})
  return new Promise(function(resolve) {
    wx.cloud.callFunction({
      name: config.cloudFunctionName || "marketOverview",
      data: payload,
      success: function(res) {
        var data = res && res.result
        resolve(data || null)
      },
      fail: function(error) { resolve({ error: error && error.errMsg ? error.errMsg : "CLOUD_CALL_FAILED" }) }
    })
  })
}

function callCloudActionWithRetry(config, action, code, extraData, maxAttempts) {
  var attempts = maxAttempts || 1
  var current = 0

  function run() {
    current += 1
    return callCloudAction(config, action, code, extraData).then(function(data) {
      if (data && !data.error) return data
      if (current >= attempts) return data
      return delay(450 * current).then(run)
    })
  }

  return run()
}

function delay(ms) {
  return new Promise(function(resolve) {
    setTimeout(resolve, ms)
  })
}


function requestStockDetail(code, config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""

  // Try cloud function first
  if (options.cloudFunctionName && wx.cloud) {
    return callCloudActionWithRetry(options, "stockDetail", code, null, 3).then(function(cloudData) {
      if (cloudData && cloudData.quote) {
        return cloudData
      }
      if (apiBaseUrl) {
        return requestHttpDetail(apiBaseUrl, code)
      }
      return { error: "STOCK_DETAIL_UNAVAILABLE", code: code, quote: null, kline: [] }
    }).catch(function() {
      if (apiBaseUrl) return requestHttpDetail(apiBaseUrl, code)
      return { error: "STOCK_DETAIL_UNAVAILABLE", code: code, quote: null, kline: [] }
    })
  }

  if (!apiBaseUrl) {
    return Promise.resolve({ error: "NO_API_BASE_URL", code: code, quote: null, kline: [] })
  }

  return requestHttpDetail(apiBaseUrl, code)
}

function requestHttpDetail(apiBaseUrl, code) {
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + "/market/stock-detail?code=" + code,
      method: "GET",
      timeout: 8000,
      success: function(res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data && !res.data.error) {
          resolve(res.data)
          return
        }
        resolve({ error: "STOCK_DETAIL_UNAVAILABLE", code: code, quote: null, kline: [] })
      },
      fail: function() {
        resolve({ error: "NETWORK_ERROR", code: code, quote: null, kline: [] })
      }
    })
  })
}

function requestNorthFlow(config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""

  if (options.cloudFunctionName && wx.cloud) {
    return callCloudAction(options, "northFlow").then(function(cloudData) {
      if (cloudData && cloudData.shNetFlow !== undefined) return cloudData
      if (apiBaseUrl) return fetchEndpoint(apiBaseUrl, "/market/north-flow")
      return null
    }).catch(function() {
      if (apiBaseUrl) return fetchEndpoint(apiBaseUrl, "/market/north-flow")
      return null
    })
  }

  return fetchEndpoint(apiBaseUrl, "/market/north-flow")
}

function requestMarketBreadth(config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""

  if (options.cloudFunctionName && wx.cloud) {
    return callCloudAction(options, "marketBreadth").then(function(cloudData) {
      if (cloudData && cloudData.total !== undefined) return cloudData
      if (apiBaseUrl) return fetchEndpoint(apiBaseUrl, "/market/market-breadth")
      return null
    }).catch(function() {
      if (apiBaseUrl) return fetchEndpoint(apiBaseUrl, "/market/market-breadth")
      return null
    })
  }

  return fetchEndpoint(apiBaseUrl, "/market/market-breadth")
}

function fetchEndpoint(apiBaseUrl, path) {
  if (!apiBaseUrl) return Promise.resolve(null)
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + path, method: "GET", timeout: 8000,
      success: function(res) { resolve(res.statusCode === 200 && res.data ? res.data : null) },
      fail: function() { resolve(null) }
    })
  })
}



function requestCompanyProfile(code, config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""

  // Try cloud function first
  if (options.cloudFunctionName && wx.cloud) {
    return callCloudAction(options, "companyProfile", code).then(function(cloudData) {
      if (cloudData && cloudData.mainBusiness) {
        return cloudData
      }
      if (apiBaseUrl) {
        return requestHttpProfile(apiBaseUrl, code)
      }
      return { error: "COMPANY_PROFILE_UNAVAILABLE", code: code }
    }).catch(function() {
      if (apiBaseUrl) return requestHttpProfile(apiBaseUrl, code)
      return { error: "COMPANY_PROFILE_UNAVAILABLE", code: code }
    })
  }

  if (apiBaseUrl) {
    return requestHttpProfile(apiBaseUrl, code)
  }
  return Promise.resolve({ error: "NO_API_BASE_URL", code: code })
}

function requestHttpProfile(apiBaseUrl, code) {
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + "/market/company-profile?code=" + code,
      method: "GET", timeout: 10000,
      success: function(res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data && res.data.mainBusiness) {
          resolve(res.data)
          return
        }
        resolve({ error: "COMPANY_PROFILE_UNAVAILABLE", code: code })
      },
      fail: function() {
        resolve({ error: "NETWORK_ERROR", code: code })
      }
    })
  })
}



function requestStockSearch(keyword, config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""
  var q = (keyword || "").trim()
  if (!q) return Promise.resolve([])

  if (options.cloudFunctionName && wx.cloud) {
    return callCloudAction(options, "search", q, { keyword: q }).then(function(cloudData) {
      if (Array.isArray(cloudData)) return cloudData
      if (cloudData && Array.isArray(cloudData.results)) return cloudData.results
      if (apiBaseUrl) return requestHttpSearch(apiBaseUrl, q)
      return []
    }).catch(function() {
      if (apiBaseUrl) return requestHttpSearch(apiBaseUrl, q)
      return []
    })
  }

  if (apiBaseUrl) return requestHttpSearch(apiBaseUrl, q)
  return Promise.resolve([])
}

function requestBjRank(config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""

  if (options.cloudFunctionName && wx.cloud) {
    return callCloudActionWithRetry(options, "bjRank", "", null, 2).then(function(cloudData) {
      if (cloudData && (Array.isArray(cloudData.topGainers) || Array.isArray(cloudData.topLosers))) {
        return normalizeBjRank(cloudData)
      }
      if (apiBaseUrl) return requestHttpBjRank(apiBaseUrl)
      return normalizeBjRank({})
    }).catch(function() {
      if (apiBaseUrl) return requestHttpBjRank(apiBaseUrl)
      return normalizeBjRank({})
    })
  }

  if (apiBaseUrl) return requestHttpBjRank(apiBaseUrl)
  return Promise.resolve(normalizeBjRank({}))
}

function requestSectorDetail(code, config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""
  var sectorCode = typeof code === "object" && code ? code.code : code
  var sectorName = typeof code === "object" && code ? code.name : ""

  if (options.cloudFunctionName && wx.cloud) {
    return callCloudActionWithRetry(options, "sectorDetail", sectorCode, { keyword: sectorName, name: sectorName }, 2).then(function(cloudData) {
      if (cloudData && (Array.isArray(cloudData.topGainers) || Array.isArray(cloudData.topLosers))) {
        return withSectorDetailCache(normalizeSectorDetail(cloudData), sectorCode, sectorName)
      }
      if (apiBaseUrl) return requestHttpSectorDetail(apiBaseUrl, sectorCode, sectorName)
      return withSectorDetailCache(normalizeSectorDetail({ code: sectorCode, name: sectorName }), sectorCode, sectorName)
    }).catch(function() {
      if (apiBaseUrl) return requestHttpSectorDetail(apiBaseUrl, sectorCode, sectorName)
      return withSectorDetailCache(normalizeSectorDetail({ code: sectorCode, name: sectorName }), sectorCode, sectorName)
    })
  }

  if (apiBaseUrl) return requestHttpSectorDetail(apiBaseUrl, sectorCode, sectorName)
  return Promise.resolve(withSectorDetailCache(normalizeSectorDetail({ code: sectorCode, name: sectorName }), sectorCode, sectorName))
}

function requestSectorRank(config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""

  if (options.cloudFunctionName && wx.cloud) {
    return callCloudActionWithRetry(options, "sectorRank", "", null, 2).then(function(cloudData) {
      if (cloudData && (Array.isArray(cloudData.sectors) || Array.isArray(cloudData.weakSectors))) {
        return withSectorRankCache(normalizeSectorRank(cloudData))
      }
      if (apiBaseUrl) return requestHttpSectorRank(apiBaseUrl)
      return withSectorRankCache(normalizeSectorRank({}))
    }).catch(function() {
      if (apiBaseUrl) return requestHttpSectorRank(apiBaseUrl)
      return withSectorRankCache(normalizeSectorRank({}))
    })
  }

  if (apiBaseUrl) return requestHttpSectorRank(apiBaseUrl)
  return Promise.resolve(withSectorRankCache(normalizeSectorRank({})))
}

function requestDragonTigerRank(config) {
  var options = typeof config === "string" ? { apiBaseUrl: config } : config || {}
  var apiBaseUrl = options.apiBaseUrl || ""

  if (options.cloudFunctionName && wx.cloud) {
    return callCloudActionWithRetry(options, "dragonTiger", "", null, 2).then(function(cloudData) {
      if (cloudData && Array.isArray(cloudData.items)) {
        return withDragonTigerCache(normalizeDragonTigerRank(cloudData))
      }
      if (apiBaseUrl) return requestHttpDragonTigerRank(apiBaseUrl)
      return withDragonTigerCache(normalizeDragonTigerRank({}))
    }).catch(function() {
      if (apiBaseUrl) return requestHttpDragonTigerRank(apiBaseUrl)
      return withDragonTigerCache(normalizeDragonTigerRank({}))
    })
  }

  if (apiBaseUrl) return requestHttpDragonTigerRank(apiBaseUrl)
  return Promise.resolve(withDragonTigerCache(normalizeDragonTigerRank({})))
}

function requestHttpDragonTigerRank(apiBaseUrl) {
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + "/market/dragon-tiger",
      method: "GET",
      timeout: 8000,
      success: function(res) {
        resolve(withDragonTigerCache(normalizeDragonTigerRank(res.statusCode === 200 && res.data ? res.data : {})))
      },
      fail: function() { resolve(withDragonTigerCache(normalizeDragonTigerRank({}))) }
    })
  })
}

function normalizeDragonTigerRank(data) {
  return {
    tradeDate: data.tradeDate || "",
    items: Array.isArray(data.items) ? data.items : [],
    timestamp: data.timestamp || Date.now(),
    source: data.source || "dragon-tiger"
  }
}

function withDragonTigerCache(data) {
  if (data.items && data.items.length) {
    writeStorageCache("dragonTigerCache", data)
    return data
  }
  var cached = readStorageCache("dragonTigerCache", 24 * 60 * 60 * 1000)
  if (!cached) return data
  cached.source = (cached.source || "dragon-tiger") + "-local-cache"
  cached.timestamp = Date.now()
  return cached
}

function requestHttpSectorRank(apiBaseUrl) {
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + "/market/sector-rank",
      method: "GET",
      timeout: 8000,
      success: function(res) {
        resolve(withSectorRankCache(normalizeSectorRank(res.statusCode === 200 && res.data ? res.data : {})))
      },
      fail: function() { resolve(withSectorRankCache(normalizeSectorRank({}))) }
    })
  })
}

function normalizeSectorRank(data) {
  return {
    sectors: Array.isArray(data.sectors) ? data.sectors : [],
    weakSectors: Array.isArray(data.weakSectors) ? data.weakSectors : [],
    fundSectors: Array.isArray(data.fundSectors) ? data.fundSectors : [],
    total: Number(data.total) || 0,
    timestamp: data.timestamp || Date.now(),
    source: data.source || "sector-rank"
  }
}

function withSectorRankCache(data) {
  var hasData = (data.sectors && data.sectors.length) || (data.weakSectors && data.weakSectors.length) || (data.fundSectors && data.fundSectors.length)
  if (hasData) {
    writeStorageCache("sectorRankCache", data)
    return data
  }
  var cached = readStorageCache("sectorRankCache", 15 * 60 * 1000)
  if (!cached) return data
  cached.source = (cached.source || "sector-rank") + "-local-cache"
  cached.timestamp = Date.now()
  return cached
}

function requestHttpSectorDetail(apiBaseUrl, code, name) {
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + "/market/sector-detail?code=" + encodeURIComponent(code) + "&name=" + encodeURIComponent(name || ""),
      method: "GET",
      timeout: 8000,
      success: function(res) {
        resolve(withSectorDetailCache(normalizeSectorDetail(res.statusCode === 200 && res.data ? res.data : { code: code, name: name }), code, name))
      },
      fail: function() { resolve(withSectorDetailCache(normalizeSectorDetail({ code: code, name: name }), code, name)) }
    })
  })
}

function normalizeSectorDetail(data) {
  return {
    code: data.code || "",
    name: data.name || "",
    topGainers: Array.isArray(data.topGainers) ? data.topGainers : [],
    topLosers: Array.isArray(data.topLosers) ? data.topLosers : [],
    timestamp: data.timestamp || Date.now(),
    source: data.source || "sector-detail"
  }
}

function withSectorDetailCache(data, code, name) {
  var key = getSectorDetailCacheKey(code, name || data.name || data.code)
  var hasData = (data.topGainers && data.topGainers.length) || (data.topLosers && data.topLosers.length)
  if (hasData && key) {
    writeStorageCache("sectorDetailCache:" + key, data)
    return data
  }
  var cached = key ? readStorageCache("sectorDetailCache:" + key, 15 * 60 * 1000) : null
  if (!cached) return data
  cached.source = (cached.source || "sector-detail") + "-local-cache"
  cached.timestamp = Date.now()
  return cached
}

function getSectorDetailCacheKey(code, name) {
  var text = String(name || code || "").trim().toLowerCase()
  if (!text || text === "undefined" || text === "null" || text === "--") return ""
  return text
}

function writeStorageCache(key, data) {
  try {
    if (typeof wx === "undefined" || !wx.setStorageSync) return
    wx.setStorageSync(key, {
      savedAt: Date.now(),
      data: data
    })
  } catch (e) {}
}

function readStorageCache(key, maxAge) {
  try {
    if (typeof wx === "undefined" || !wx.getStorageSync) return null
    var item = wx.getStorageSync(key)
    if (!item || !item.data || !item.savedAt) return null
    if (Date.now() - item.savedAt > maxAge) return null
    return item.data
  } catch (e) {
    return null
  }
}

function requestHttpBjRank(apiBaseUrl) {
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + "/market/bj-rank",
      method: "GET",
      timeout: 8000,
      success: function(res) {
        resolve(normalizeBjRank(res.statusCode === 200 && res.data ? res.data : {}))
      },
      fail: function() { resolve(normalizeBjRank({})) }
    })
  })
}

function normalizeBjRank(data) {
  return {
    topGainers: Array.isArray(data.topGainers) ? data.topGainers : [],
    topLosers: Array.isArray(data.topLosers) ? data.topLosers : [],
    timestamp: data.timestamp || Date.now(),
    source: data.source || "bj-rank"
  }
}

function requestHttpSearch(apiBaseUrl, keyword) {
  return new Promise(function(resolve) {
    wx.request({
      url: apiBaseUrl + "/market/search?q=" + encodeURIComponent(keyword),
      method: "GET",
      timeout: 5000,
      success: function(res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && Array.isArray(res.data)) {
          resolve(res.data)
          return
        }
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data && Array.isArray(res.data.results)) {
          resolve(res.data.results)
          return
        }
        resolve([])
      },
      fail: function() { resolve([]) }
    })
  })
}


function normalizeMarket(data) {
  return {
    indices: Array.isArray(data.indices) ? data.indices : [],
    sectors: Array.isArray(data.sectors) ? data.sectors : [],
    weakSectors: Array.isArray(data.weakSectors) ? data.weakSectors : [],
    stocks: Array.isArray(data.stocks) ? data.stocks : [],
    topGainers: Array.isArray(data.topGainers) ? data.topGainers : [],
    topLosers: Array.isArray(data.topLosers) ? data.topLosers : [],
    bjGainers: Array.isArray(data.bjGainers) ? data.bjGainers : [],
    bjLosers: Array.isArray(data.bjLosers) ? data.bjLosers : [],
    breadth: data.breadth || null,
    marketTrend: data.marketTrend || null,
    marketFundFlow: data.marketFundFlow || null,
    marketStats: data.marketStats || null,
    sectorSource: data.sectorSource || "",
    sectorTotal: Number(data.sectorTotal) || 0,
    timestamp: data.timestamp || Date.now(),
    source: data.source || "remote",
    tradeStatus: data.tradeStatus || "",
    errorMessage: data.errorMessage || "",
    warningMessage: data.message || ""
  }
}

function rankSectors(sectors) {
  return sectors
    .map((item) => ({
      ...item,
      score: scoreHotItem(item)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
}

function rankStocks(stocks) {
  return stocks
    .map((item) => ({
      ...item,
      score: scoreHotItem(item)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
}

function scoreHotItem(item) {
  const changeScore = Math.max(Number(item.changePct) || 0, -10) * 12
  const amountScore = Math.log10(Math.max(Number(item.amount) || 1, 1)) * 6
  const heatScore = Number(item.heat) || 0
  return Math.round(changeScore + amountScore + heatScore)
}

function formatAmount(amount) {
  const value = Number(amount) || 0
  if (value >= 100000000) {
    return `${(value / 100000000).toFixed(1)}亿`
  }
  if (value >= 10000) {
    return `${(value / 10000).toFixed(1)}万`
  }
  return `${value.toFixed(0)}`
}

module.exports = {
  requestMarket,
  requestStockDetail,
  requestCompanyProfile,
  requestStockSearch,
  requestBjRank,
  requestSectorRank,
  requestSectorDetail,
  requestDragonTigerRank,
  requestNorthFlow,
  requestMarketBreadth,
  rankSectors,
  rankStocks,
  formatAmount
}
