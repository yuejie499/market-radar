const { buildMockMarket } = require("./mockMarket")

function requestMarket(config) {
  const options = typeof config === "string" ? { apiBaseUrl: config } : config || {}

  if (options.cloudFunctionName && wx.cloud) {
    return requestCloudMarket(options.cloudFunctionName)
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
    return Promise.resolve(buildMockMarket())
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
        resolve(buildMockMarket())
      },
      fail() {
        resolve(buildMockMarket())
      }
    })
  })
}

function normalizeMarket(data) {
  return {
    indices: Array.isArray(data.indices) ? data.indices : [],
    sectors: Array.isArray(data.sectors) ? data.sectors : [],
    stocks: Array.isArray(data.stocks) ? data.stocks : [],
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
  rankSectors,
  rankStocks,
  formatAmount
}
