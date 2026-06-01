const https = require("https")
const { URL } = require("url")

const EASTMONEY_LIST_URL = "https://push2.eastmoney.com/api/qt/clist/get"
const EASTMONEY_QUOTE_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get"
const TENCENT_QUOTE_URL = "https://qt.gtimg.cn/q="

const INDEX_SECIDS = "1.000001,0.399001,0.399006,1.000300"
const A_SHARE_FS = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23"
const SECTOR_FS = "m:90+t:2"
const TENCENT_INDICES = [
  { symbol: "sh000001", code: "000001.SH", name: "上证指数" },
  { symbol: "sz399001", code: "399001.SZ", name: "深证成指" },
  { symbol: "sz399006", code: "399006.SZ", name: "创业板指" },
  { symbol: "sh000300", code: "000300.SH", name: "沪深300" }
]
const TENCENT_STOCKS = [
  ["sh600519", "600519", "贵州茅台", "白酒"],
  ["sz000858", "000858", "五粮液", "白酒"],
  ["sz002594", "002594", "比亚迪", "新能源车"],
  ["sz300750", "300750", "宁德时代", "新能源车"],
  ["sh601127", "601127", "赛力斯", "新能源车"],
  ["sh688981", "688981", "中芯国际", "半导体"],
  ["sh603986", "603986", "兆易创新", "半导体"],
  ["sz002371", "002371", "北方华创", "半导体"],
  ["sh603019", "603019", "中科曙光", "算力"],
  ["sh601360", "601360", "三六零", "算力"],
  ["sz000977", "000977", "浪潮信息", "算力"],
  ["sz002747", "002747", "埃斯顿", "机器人"],
  ["sz300024", "300024", "机器人", "机器人"],
  ["sz002085", "002085", "万丰奥威", "低空经济"],
  ["sh600316", "600316", "洪都航空", "低空经济"],
  ["sh600276", "600276", "恒瑞医药", "创新药"],
  ["sh688235", "688235", "百济神州", "创新药"],
  ["sh600760", "600760", "中航沈飞", "军工"],
  ["sh600150", "600150", "中国船舶", "军工"],
  ["sh601318", "601318", "中国平安", "保险"],
  ["sh600030", "600030", "中信证券", "证券"],
  ["sh601398", "601398", "工商银行", "银行"],
  ["sh600900", "600900", "长江电力", "电力"],
  ["sh601899", "601899", "紫金矿业", "有色金属"]
].map(([symbol, code, name, sector]) => ({ symbol, code, name, sector }))

exports.main = async () => {
  try {
    const [indicesResult, sectorsResult, stocksResult] = await Promise.allSettled([
      fetchIndices(),
      fetchSectors(),
      fetchStocks()
    ])

    const indices = getSettledValue(indicesResult)
    const sectors = getSettledValue(sectorsResult)
    const stocks = getSettledValue(stocksResult)

    const overview = {
      indices,
      sectors,
      stocks,
      timestamp: Date.now(),
      source: "eastmoney-cloud",
      message: buildPartialMessage(indicesResult, sectorsResult, stocksResult)
    }

    if (!indices.length || !stocks.length) {
      return fetchTencentOverview(overview.message)
    }

    return overview
  } catch (error) {
    return fetchTencentOverview(error.message)
      .catch((fallbackError) => ({
        error: "MARKET_DATA_UNAVAILABLE",
        message: `${error.message}; ${fallbackError.message}`,
        timestamp: Date.now()
      }))
  }
}

function getSettledValue(result) {
  return result.status === "fulfilled" && Array.isArray(result.value) ? result.value : []
}

function buildPartialMessage(...results) {
  const failed = results.filter((result) => result.status === "rejected")
  if (!failed.length) {
    return ""
  }
  return `部分行情源暂不可用：${failed.map((item) => item.reason.message).join("; ")}`
}

async function fetchIndices() {
  const data = await eastmoneyGet(EASTMONEY_QUOTE_URL, {
    fltt: "2",
    invt: "2",
    secids: INDEX_SECIDS,
    fields: "f12,f13,f14,f2,f3,f4,f6"
  })

  return getDiff(data).map((item) => ({
    code: normalizeCode(item.f12, item.f13),
    name: item.f14,
    price: toNumber(item.f2),
    changePct: toNumber(item.f3),
    amount: toNumber(item.f6)
  }))
}

async function fetchSectors() {
  const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: "1",
    pz: "20",
    po: "1",
    np: "1",
    fltt: "2",
    invt: "2",
    fid: "f3",
    fs: SECTOR_FS,
    fields: "f12,f14,f3,f6,f62,f128,f136,f140"
  })

  return getDiff(data)
    .map((item) => ({
      code: item.f12,
      name: item.f14,
      changePct: toNumber(item.f3),
      amount: toNumber(item.f6),
      leadingStock: item.f128 || item.f140 || "--",
      heat: buildHeat(item)
    }))
    .filter((item) => item.name)
}

async function fetchStocks() {
  const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: "1",
    pz: "50",
    po: "1",
    np: "1",
    fltt: "2",
    invt: "2",
    fid: "f3",
    fs: A_SHARE_FS,
    fields: "f12,f13,f14,f2,f3,f6,f100"
  })

  return getDiff(data)
    .map((item) => ({
      code: item.f12,
      name: item.f14,
      price: toNumber(item.f2),
      changePct: toNumber(item.f3),
      amount: toNumber(item.f6),
      sector: item.f100 || "A股",
      heat: buildHeat(item)
    }))
    .filter((item) => item.name && item.price > 0)
}

async function fetchTencentOverview(previousMessage) {
  const quotes = await fetchTencentQuotes([
    ...TENCENT_INDICES.map((item) => item.symbol),
    ...TENCENT_STOCKS.map((item) => item.symbol)
  ])

  const quoteMap = quotes.reduce((map, quote) => {
    map[quote.symbol] = quote
    return map
  }, {})

  const indices = TENCENT_INDICES.map((item) => ({
    code: item.code,
    name: item.name,
    price: getTencentNumber(quoteMap[item.symbol], 3),
    changePct: getTencentNumber(quoteMap[item.symbol], 32),
    amount: getTencentNumber(quoteMap[item.symbol], 37) * 10000
  })).filter((item) => item.price > 0)

  const stocks = TENCENT_STOCKS.map((item) => ({
    code: item.code,
    name: item.name,
    sector: item.sector,
    price: getTencentNumber(quoteMap[item.symbol], 3),
    changePct: getTencentNumber(quoteMap[item.symbol], 32),
    amount: getTencentNumber(quoteMap[item.symbol], 37) * 10000
  })).filter((item) => item.price > 0)

  return {
    indices,
    sectors: buildSectorsFromStocks(stocks),
    stocks,
    timestamp: Date.now(),
    source: "tencent-cloud",
    message: previousMessage ? `已切换备用行情源：${previousMessage}` : ""
  }
}

async function fetchTencentQuotes(symbols) {
  const url = `${TENCENT_QUOTE_URL}${symbols.join(",")}`
  const buffer = await requestBuffer(new URL(url), {
    Referer: "https://gu.qq.com/",
    "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
  })
  const text = buffer.toString("utf8")
  return text
    .split(";")
    .map((line) => {
      const matched = line.trim().match(/^v_([^=]+)="(.*)"$/)
      if (!matched) {
        return null
      }
      return {
        symbol: matched[1],
        fields: matched[2].split("~")
      }
    })
    .filter(Boolean)
}

function requestBuffer(url, headers) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers,
      timeout: 2500
    }, (res) => {
      const chunks = []

      res.on("data", (chunk) => {
        chunks.push(chunk)
      })

      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`Tencent quote request failed: ${res.statusCode}`))
          return
        }
        resolve(Buffer.concat(chunks))
      })
    })

    req.on("timeout", () => {
      req.destroy(new Error("Tencent quote request timeout"))
    })
    req.on("error", reject)
  })
}

function getTencentNumber(quote, index) {
  if (!quote || !quote.fields[index]) {
    return 0
  }
  return Number(quote.fields[index]) || 0
}

function buildSectorsFromStocks(stocks) {
  const grouped = stocks.reduce((map, stock) => {
    if (!map[stock.sector]) {
      map[stock.sector] = []
    }
    map[stock.sector].push(stock)
    return map
  }, {})

  return Object.entries(grouped).map(([name, items]) => {
    const amount = items.reduce((sum, item) => sum + item.amount, 0)
    const changePct = items.reduce((sum, item) => sum + item.changePct, 0) / items.length
    const leading = items.slice().sort((a, b) => b.changePct - a.changePct)[0]
    return {
      name,
      changePct: round(changePct),
      amount,
      leadingStock: leading ? leading.name : "--",
      heat: Math.max(0, Math.round(changePct * 8 + Math.log10(Math.max(amount, 1)) * 5))
    }
  }).sort((a, b) => b.heat - a.heat)
}

function eastmoneyGet(baseUrl, params) {
  const url = new URL(baseUrl)
  Object.entries({
    ut: "bd1d9ddb04089700cf9c27f6f7426281",
    ...params
  }).forEach(([key, value]) => {
    url.searchParams.set(key, value)
  })

  return retry(() => {
    if (typeof fetch === "function") {
      return fetchJson(url)
    }

    return requestJson(url)
  }, 2)
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      Referer: "https://quote.eastmoney.com/",
      "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
    }
  })

  if (!response.ok) {
    throw new Error(`Eastmoney request failed: ${response.status}`)
  }

  return response.json()
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        Referer: "https://quote.eastmoney.com/",
        "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
      },
      timeout: 8000
    }, (res) => {
      let body = ""

      res.on("data", (chunk) => {
        body += chunk
      })

      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`Eastmoney request failed: ${res.statusCode}`))
          return
        }

        try {
          resolve(JSON.parse(body))
        } catch (error) {
          reject(error)
        }
      })
    })

    req.on("timeout", () => {
      req.destroy(new Error("Eastmoney request timeout"))
    })
    req.on("error", reject)
  })
}

async function retry(task, times) {
  let lastError
  for (let index = 0; index < times; index += 1) {
    try {
      return await task()
    } catch (error) {
      lastError = error
      if (index < times - 1) {
        await sleep(120 * (index + 1))
      }
    }
  }
  throw lastError
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getDiff(data) {
  return data && data.data && Array.isArray(data.data.diff) ? data.data.diff : []
}

function normalizeCode(code, market) {
  if (market === 1) {
    return `${code}.SH`
  }
  if (market === 0) {
    return `${code}.SZ`
  }
  return code
}

function toNumber(value) {
  if (value === "-" || value === null || value === undefined) {
    return 0
  }
  return Number(value) || 0
}

function buildHeat(item) {
  const changeScore = Math.max(toNumber(item.f3), -10) * 8
  const amountScore = Math.log10(Math.max(toNumber(item.f6), 1)) * 5
  const netInflowScore = Math.max(toNumber(item.f62), 0) > 0 ? 8 : 0
  return Math.max(0, Math.round(changeScore + amountScore + netInflowScore))
}

function round(value) {
  return Math.round(value * 100) / 100
}
