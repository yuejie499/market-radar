const https = require("https")
const http = require("http")
const { URL } = require("url")

const EASTMONEY_LIST_URL = "https://push2.eastmoney.com/api/qt/clist/get"
const EASTMONEY_QUOTE_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get"
const EASTMONEY_SEARCH_URL = "https://searchapi.eastmoney.com/api/suggest/get"
const EASTMONEY_DATACENTER_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
const TENCENT_QUOTE_URL = "https://qt.gtimg.cn/q="
const SINA_RANK_URL = "http://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData"
const SINA_KLINE_URL = "https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData"

const EASTMONEY_KLINE_URL = "https://push2his.eastmoney.com/api/qt/stock/kline/get"
const EASTMONEY_TRENDS_URL = "https://push2his.eastmoney.com/api/qt/stock/trends2/get"
const EASTMONEY_NORTH_FLOW_URL = "https://push2.eastmoney.com/api/qt/kamt.kline/get"

const INDEX_SECIDS = "1.000001,0.399001,0.399006,1.000300"
const MAIN_A_SHARE_FS = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23"
const BJ_A_SHARE_FS = "m:0+t:81+s:2048"
const A_SHARE_FS = MAIN_A_SHARE_FS + "," + BJ_A_SHARE_FS
const SECTOR_FS = "m:90+t:2"
const TENCENT_INDICES = [
  { symbol: "sh000001", code: "000001.SH", name: "上证指数" },
  { symbol: "sz399001", code: "399001.SZ", name: "深证成指" },
  { symbol: "sz399006", code: "399006.SZ", name: "创业板指" },
  { symbol: "sh000300", code: "000300.SH", name: "沪深300" }
]

let lastGoodOverview = null
let lastGoodSectorRank = null
let lastGoodSectorDetails = {}
let lastGoodDragonTiger = null
const OVERVIEW_CACHE_MS = 180000
const SECTOR_CACHE_MS = 900000
const DRAGON_TIGER_CACHE_MS = 24 * 60 * 60 * 1000


async function fetchStockDetail(code) {
  const plainCode = normalizePlainCode(code)
  const emSecid = getEastmoneySecid(plainCode)
  try {
    const [quoteResult, klineResult] = await Promise.allSettled([
      withTimeout(fetchStableStockQuote(plainCode, emSecid), 2600, null),
      withTimeout(fetchSinaKline(plainCode), 2600, [])
    ])
    const quote = quoteResult.status === 'fulfilled' ? quoteResult.value : null
    let kline = klineResult.status === 'fulfilled' ? klineResult.value : []
    if (!quote) return { code: plainCode, name: plainCode, quote: null, kline: [], timestamp: Date.now(), source: 'eastmoney-cloud', error: 'STOCK_QUOTE_UNAVAILABLE' }
    return { code: quote.code, name: quote.name, quote, kline, timestamp: Date.now(), source: 'eastmoney-cloud' }
  } catch (e) {
    return { code: plainCode, name: plainCode, quote: null, kline: [], timestamp: Date.now(), source: 'eastmoney-cloud', error: e.message }
  }
}

async function fetchStableStockQuote(code, emSecid) {
  const eastmoneyQuote = await fetchStockQuoteDetail(emSecid, { timeout: 2300, times: 1 }).catch(function() {
    return null
  })
  if (eastmoneyQuote && eastmoneyQuote.price > 0) return eastmoneyQuote

  const tencentQuote = await fetchTencentStockQuoteDetail(code).catch(function() {
    return null
  })
  if (tencentQuote && tencentQuote.price > 0) return tencentQuote
  return eastmoneyQuote || tencentQuote
}

async function fetchTencentStockQuoteDetail(code) {
  const symbol = getTencentSymbol(code)
  const quotes = await fetchTencentQuotes([symbol])
  const item = quotes[0]
  if (!item || !item.fields || !item.fields.length) return null
  const fields = item.fields
  return {
    code: normalizePlainCode(fields[2] || code),
    name: normalizePlainCode(fields[2] || code),
    price: toNumber(fields[3]),
    change: toNumber(fields[31]),
    changePct: toNumber(fields[32]),
    amount: toNumber(fields[37]) * 10000,
    turnoverRate: toNumber(fields[38]),
    pe: toNumber(fields[39]),
    pb: 0,
    marketCap: toNumber(fields[44]) * 100000000,
    circulatingCap: toNumber(fields[45]) * 100000000,
    high: toNumber(fields[33] || fields[41]),
    low: toNumber(fields[34] || fields[42]),
    open: toNumber(fields[5]),
    preClose: toNumber(fields[4]),
    volume: toNumber(fields[36]),
    volumeRatio: toNumber(fields[43]),
    netInflow: 0,
    netInflowText: formatSignedAmountLocal(0),
    sector: normalizeMarketLabel(symbol)
  }
}

function withTimeout(promise, ms, fallback) {
  return new Promise(function(resolve) {
    var done = false
    var timer = setTimeout(function() {
      if (done) return
      done = true
      resolve(fallback)
    }, ms)
    promise.then(function(value) {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(value)
    }).catch(function() {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(fallback)
    })
  })
}

async function fetchStockQuoteDetail(emSecid, options) {
  const data = await eastmoneyGet(EASTMONEY_QUOTE_URL, {
    fltt: '2', invt: '2', secids: emSecid,
    fields: 'f2,f3,f4,f6,f8,f9,f10,f12,f13,f14,f15,f16,f17,f18,f19,f20,f21,f22,f23,f24,f62,f100'
  }, options)
  const diff = getDiff(data)
  if (!diff.length) return null
  const item = diff[0]
  return {
    code: item.f12, name: item.f14,
    price: toNumber(item.f2), change: toNumber(item.f4), changePct: toNumber(item.f3),
    amount: toNumber(item.f6), turnoverRate: toNumber(item.f8), pe: toNumber(item.f9),
    pb: toNumber(item.f23), marketCap: toNumber(item.f20), circulatingCap: toNumber(item.f21),
    high: toNumber(item.f15), low: toNumber(item.f16), open: toNumber(item.f17),
    preClose: toNumber(item.f18), volume: toNumber(item.f5), volumeRatio: toNumber(item.f10),
    netInflow: toNumber(item.f62),
    netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
    sector: item.f100 || ''
  }
}

async function fetchStockKline(emSecid) {
  const data = await eastmoneyGet(EASTMONEY_KLINE_URL, {
    secid: emSecid, klt: '101', fqt: '1', beg: '', end: '', lmt: '60',
    fields1: 'f1,f2,f3,f4,f5,f6', fields2: 'f51,f52,f53,f54,f55,f56,f57'
  })
  if (!data || !data.data || !data.data.klines) return []
  return data.data.klines.map(function(line) {
    var parts = line.split(',')
    return { date: parts[0], open: Number(parts[1]), close: Number(parts[2]), high: Number(parts[3]), low: Number(parts[4]), volume: Number(parts[5]), amount: Number(parts[6]) }
  })
}

async function fetchSinaKline(code) {
  const plainCode = normalizePlainCode(code)
  const url = new URL(SINA_KLINE_URL)
  Object.entries({
    symbol: getSinaSymbol(plainCode),
    scale: "240",
    ma: "no",
    datalen: "60"
  }).forEach(function(entry) {
    url.searchParams.set(entry[0], entry[1])
  })

  const rows = await requestJsonWithHeaders(url, {
    Referer: "https://finance.sina.com.cn/",
    "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
  }, 1800).catch(function() { return [] })
  if (!Array.isArray(rows)) return []
  return rows.map(function(item) {
    return {
      date: item.day,
      open: Number(item.open),
      close: Number(item.close),
      high: Number(item.high),
      low: Number(item.low),
      volume: Number(item.volume) || 0,
      amount: 0
    }
  }).filter(function(item) {
    return item.date && item.open > 0 && item.close > 0
  })
}

async function fetchNorthFlow() {
  try {
    const data = await eastmoneyGet(EASTMONEY_NORTH_FLOW_URL, {
      klt: '1', lmt: '1', fields1: 'f1,f2,f3,f4', fields2: 'f51,f52,f53,f54,f55,f56,f57'
    })
    if (!data || !data.data || !data.data.klines || !data.data.klines.length) {
      return { shNetFlow: 0, szNetFlow: 0, timestamp: Date.now(), source: 'eastmoney-cloud' }
    }
    var latest = data.data.klines[0]
    var parts = typeof latest === 'string' ? latest.split(',') : []
    return { shNetFlow: toNumber(parts[1]), szNetFlow: toNumber(parts[2]), timestamp: Date.now(), source: 'eastmoney-cloud' }
  } catch (e) {
    return { shNetFlow: 0, szNetFlow: 0, timestamp: Date.now(), source: 'eastmoney-cloud', error: e.message }
  }
}

async function fetchMarketBreadth() {
  try {
    return fetchIndexBreadth()
  } catch (e) {
    return { upCount: 0, downCount: 0, flatCount: 0, total: 0, timestamp: Date.now(), source: 'eastmoney-cloud', error: e.message }
  }
}

async function fetchIndexBreadth() {
  const data = await eastmoneyGet(EASTMONEY_QUOTE_URL, {
    fltt: "2",
    invt: "2",
    secids: "1.000001,0.399001,0.899050",
    fields: "f12,f14,f6,f104,f105,f106"
  }, { timeout: 1800, times: 2 })
  var upCount = 0
  var downCount = 0
  var flatCount = 0
  var totalAmount = 0
  getDiff(data).forEach(function(item) {
    upCount += Number(item.f104) || 0
    downCount += Number(item.f105) || 0
    flatCount += Number(item.f106) || 0
    totalAmount += Number(item.f6) || 0
  })
  return {
    upCount,
    downCount,
    flatCount,
    total: upCount + downCount + flatCount,
    totalAmount,
    totalAmountText: formatAmountLocal(totalAmount),
    timestamp: Date.now(),
    source: "eastmoney-cloud"
  }
}

async function fetchMarketIntraday() {
  const trendResults = await Promise.allSettled([
    fetchIndexIntraday("1.000001", "上证指数"),
    fetchIndexIntraday("0.399001", "深证成指"),
    fetchIndexIntraday("0.399006", "创业板指"),
    fetchIndexIntraday("1.000300", "沪深300")
  ])
  const trends = trendResults
    .filter(function(result) { return result.status === "fulfilled" && result.value && result.value.points.length })
    .map(function(result) { return result.value })
  if (!trends.length) return null
  return buildIntradayReadout(trends)
}

async function fetchIndexIntraday(secid, fallbackName) {
  const data = await eastmoneyGet(EASTMONEY_TRENDS_URL, {
    secid: secid,
    fields1: "f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13",
    fields2: "f51,f52,f53,f54,f55,f56,f57,f58",
    iscr: "0",
    iscca: "0",
    ndays: "1"
  }, { timeout: 2600, times: 2 })
  const raw = data && data.data
  const preClose = Number(raw && raw.prePrice) || 0
  const points = ((raw && raw.trends) || []).map(function(line) {
    const parts = String(line || "").split(",")
    const price = Number(parts[2] || parts[1]) || 0
    return {
      time: parts[0] || "",
      price: price,
      changePct: preClose > 0 ? round(((price - preClose) / preClose) * 100) : 0,
      amount: Number(parts[6]) || 0
    }
  }).filter(function(point) {
    return point.time && point.price > 0
  })
  return {
    name: (raw && raw.name) || fallbackName,
    preClose: preClose,
    points: points
  }
}

function buildIntradayReadout(trends) {
  const primary = trends[0]
  const points = primary.points
  const first = points[0]
  const last = points[points.length - 1]
  const mid = points[Math.floor(points.length / 2)] || first
  const high = points.reduce(function(best, point) {
    return point.price > best.price ? point : best
  }, first)
  const low = points.reduce(function(best, point) {
    return point.price < best.price ? point : best
  }, first)
  const openPct = first.changePct
  const midPct = mid.changePct
  const closePct = last.changePct
  const highPct = high.changePct
  const lowPct = low.changePct
  const reboundPct = round(closePct - lowPct)
  const pullbackPct = round(highPct - closePct)
  const rangePct = round(highPct - lowPct)

  let label = "震荡整理"
  let cssClass = "neutral"
  let desc = "指数全天波动不大，适合观察板块轮动是否清晰。"
  if (closePct > openPct + 0.45 && closePct > midPct + 0.15) {
    label = "低开高走"
    cssClass = "mild-bullish"
    desc = "指数从低位逐步修复，说明盘中承接有所增强。"
  } else if (pullbackPct >= 0.55 && closePct < midPct) {
    label = "冲高回落"
    cssClass = "mild-bearish"
    desc = "盘中拉升后回落，说明追涨资金偏谨慎。"
  } else if (closePct <= lowPct + 0.18 && closePct < -0.3) {
    label = "单边走弱"
    cssClass = "bearish"
    desc = "指数接近日内低位，短线情绪偏谨慎。"
  } else if (closePct >= highPct - 0.18 && closePct > 0.3) {
    label = "单边走强"
    cssClass = "bullish"
    desc = "指数接近日内高位，市场承接和追涨情绪较强。"
  } else if (rangePct <= 0.65) {
    label = "窄幅震荡"
    cssClass = "neutral"
    desc = "指数波动区间较窄，方向暂不明显。"
  }

  return {
    label: label,
    cssClass: cssClass,
    desc: desc,
    openPct: openPct,
    closePct: closePct,
    highPct: highPct,
    lowPct: lowPct,
    rangePct: rangePct,
    reboundPct: reboundPct,
    pullbackPct: pullbackPct,
    pointCount: points.length,
    sourceIndex: primary.name,
    updatedAt: last.time,
    indices: trends.map(function(trend) {
      const trendPoints = trend.points
      const trendFirst = trendPoints[0]
      const trendLast = trendPoints[trendPoints.length - 1]
      return {
        name: trend.name,
        openPct: trendFirst ? trendFirst.changePct : 0,
        closePct: trendLast ? trendLast.changePct : 0,
        pointCount: trendPoints.length
      }
    })
  }
}



async function fetchCompanyProfile(code) {
  try {
    var plainCode = normalizePlainCode(code)
    var prefix = getEastmoneyF10Prefix(plainCode)
    var url = 'https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/CompanySurveyAjax?code=' + prefix + plainCode
    var resp = await new Promise(function(resolve, reject) {
      https.get(url, {
        headers: { Referer: 'https://emweb.securities.eastmoney.com/', 'User-Agent': 'Mozilla/5.0' },
        timeout: 10000
      }, function(res) {
        var body = ''
        res.on('data', function(c) { body += c })
        res.on('end', function() {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(JSON.parse(body)) } catch(e) { reject(e) }
          } else { reject(new Error('HTTP ' + res.statusCode)) }
        })
      }).on('error', reject)
    })
    if (!resp || !resp.jbzl) {
      return buildBasicProfile(plainCode, resp)
    }
    var jb = resp.jbzl
    return {
      code: plainCode, name: jb.gsmc || '', fullName: jb.gsmc || '', englishName: jb.ywmc || '',
      industry: jb.sshy || '', industryDetail: jb.sszjhhy || '',
      mainBusiness: jb.gsjj || '', businessScope: jb.jyfw || '',
      registeredAddress: jb.zcdz || '', officeAddress: jb.bgdz || '',
      legalRep: jb.frdb || '', employees: jb.gyrs || '',
      totalCapital: jb.zczb || '', website: jb.gswz || '',
      listingDate: (resp.fxxg && resp.fxxg.ssrq) || ''
    }
  } catch (e) {
    return { error: e.message, code: normalizePlainCode(code) }
  }
}

function buildBasicProfile(code, resp) {
  return {
    code: code,
    name: "",
    fullName: "",
    englishName: "",
    industry: "",
    industryDetail: "",
    mainBusiness: "暂无完整 F10 主营业务资料，可先查看实时行情、K线走势和核心交易指标。",
    businessScope: "",
    registeredAddress: "",
    officeAddress: "",
    legalRep: "",
    employees: "",
    totalCapital: "",
    website: "",
    listingDate: (resp && resp.fxxg && resp.fxxg.ssrq) || ""
  }
}




async function fetchStockSearch(keyword) {
  try {
    var q = String(keyword || '').trim()
    if (!q) return []
    var results = await Promise.allSettled([
      fetchEastmoneySearch(q),
      withTimeout(fetchAStockListSearch(q), 10000, [])
    ])
    var combined = mergeSearchResults(
      getSettledValue(results[0]).concat(getSettledValue(results[1])),
      q
    )
    if (combined.length) return combined
    return fetchTencentSearch(q)
  } catch (e) {
    return []
  }
}

async function fetchAStockListSearch(keyword) {
  const q = String(keyword || "").trim().toLowerCase()
  if (!q) return []
  const firstData = await fetchAStockListPage(1).catch(function() { return null })
  const firstRows = getDiff(firstData)
  const total = firstData && firstData.data && Number(firstData.data.total) ? Number(firstData.data.total) : firstRows.length
  const pageCount = Math.min(70, Math.ceil(total / 100))
  const pageNumbers = []
  for (let page = 2; page <= pageCount; page += 1) pageNumbers.push(page)

  const pageResults = []
  for (let index = 0; index < pageNumbers.length; index += 12) {
    const batch = pageNumbers.slice(index, index + 12)
    const settled = await Promise.allSettled(batch.map(function(page) {
      return fetchAStockListPage(page)
    }))
    settled.forEach(function(result) {
      if (result.status === "fulfilled") {
        pageResults.push.apply(pageResults, getDiff(result.value))
      }
    })
  }

  return firstRows.concat(pageResults).map(function(item) {
    const code = normalizePlainCode(item.f12)
    const name = item.f14 || ""
    if (!isAStockCode(code)) return null
    const matched = code.indexOf(q) >= 0 || name.toLowerCase().indexOf(q) >= 0
    if (!matched) return null
    const changePct = toNumber(item.f3)
    return {
      code: code,
      name: name || code,
      market: normalizeMarketLabel(normalizeCode(code, item.f13)),
      secid: getEastmoneySecid(code),
      price: toNumber(item.f2),
      change: toNumber(item.f4),
      changePct: changePct,
      changePctText: (changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%",
      amount: toNumber(item.f6),
      amountText: formatAmountLocal(toNumber(item.f6)),
      turnoverRate: toNumber(item.f8),
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
      sector: item.f100 || normalizeMarketLabel(normalizeCode(code, item.f13))
    }
  }).filter(Boolean).sort(function(a, b) {
    const aExact = a.name === keyword || a.code === keyword ? 1 : 0
    const bExact = b.name === keyword || b.code === keyword ? 1 : 0
    if (aExact !== bExact) return bExact - aExact
    return Math.abs(b.changePct) - Math.abs(a.changePct)
  }).slice(0, 100)
}

function fetchAStockListPage(page, fs) {
  return eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: String(page),
    pz: "100",
    po: "1",
    np: "1",
    fltt: "2",
    invt: "2",
    fid: "f3",
    fs: fs || A_SHARE_FS,
    fields: "f2,f3,f4,f6,f8,f12,f13,f14,f62,f100"
  }, { timeout: 2400, times: 2 })
}

function mergeSearchResults(results, keyword) {
  const q = String(keyword || "").trim().toLowerCase()
  const map = {}
  ;(results || []).forEach(function(item) {
    if (!item || !item.code) return
    const code = normalizePlainCode(item.code)
    const existing = map[code] || {}
    map[code] = Object.assign({}, existing, item, { code: code })
  })
  return Object.values(map).sort(function(a, b) {
    const aName = String(a.name || "").toLowerCase()
    const bName = String(b.name || "").toLowerCase()
    const aExact = a.code === q || aName === q ? 1 : 0
    const bExact = b.code === q || bName === q ? 1 : 0
    if (aExact !== bExact) return bExact - aExact
    const aStarts = aName.indexOf(q) === 0 ? 1 : 0
    const bStarts = bName.indexOf(q) === 0 ? 1 : 0
    if (aStarts !== bStarts) return bStarts - aStarts
    return Math.abs(Number(b.changePct) || 0) - Math.abs(Number(a.changePct) || 0)
  }).slice(0, 100)
}

async function fetchEastmoneySearch(keyword) {
  const url = new URL(EASTMONEY_SEARCH_URL)
  Object.entries({
    input: keyword,
    type: "14",
    count: "50",
    token: "44c9d251add88e27b65ed86506f6e5da"
  }).forEach(function(entry) {
    url.searchParams.set(entry[0], entry[1])
  })

  const data = await requestJsonWithHeaders(url, {
    Referer: "https://www.eastmoney.com/",
    "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
  }, 5000).catch(function() { return null })
  const rows = data && data.QuotationCodeTable && Array.isArray(data.QuotationCodeTable.Data)
    ? data.QuotationCodeTable.Data
    : []

  const results = rows.map(function(item) {
    const code = normalizePlainCode(item.Code || item.UnifiedCode || "")
    if (!isAStockCode(code)) return null
    return {
      code: code,
      name: item.Name || code,
      market: normalizeMarketLabel(item.QuoteID || item.SecurityTypeName || item.MktNum),
      secid: item.QuoteID || getEastmoneySecid(code),
      sector: normalizeMarketLabel(item.QuoteID || item.SecurityTypeName || item.MktNum)
    }
  }).filter(Boolean).slice(0, 50)
  return enrichSearchQuotes(results)
}

async function enrichSearchQuotes(results) {
  if (!results.length) return results
  const secids = results.map(function(item) {
    return item.secid || getEastmoneySecid(item.code)
  }).join(",")
  const data = await eastmoneyGet(EASTMONEY_QUOTE_URL, {
    fltt: "2",
    invt: "2",
    secids: secids,
    fields: "f2,f3,f4,f6,f8,f12,f14,f62,f100"
  }, { timeout: 1800, times: 1 }).catch(function() { return null })
  const quoteMap = getDiff(data).reduce(function(map, item) {
    map[item.f12] = item
    return map
  }, {})

  return results.map(function(result) {
    const quote = quoteMap[result.code]
    if (!quote) return result
    const changePct = toNumber(quote.f3)
    return Object.assign({}, result, {
      name: quote.f14 || result.name,
      price: toNumber(quote.f2),
      change: toNumber(quote.f4),
      changePct: changePct,
      changePctText: (changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%",
      amount: toNumber(quote.f6),
      amountText: formatAmountLocal(toNumber(quote.f6)),
      turnoverRate: toNumber(quote.f8),
      netInflow: toNumber(quote.f62),
      netInflowText: formatSignedAmountLocal(toNumber(quote.f62)),
      sector: quote.f100 || result.sector || result.market
    })
  })
}

async function fetchTencentSearch(keyword) {
  var encoded = encodeURIComponent(keyword)
  var url = new URL('https://smartbox.gtimg.cn/s3/?v=2&q=' + encoded + '&t=all')
  var body = await requestText(url, {
    Referer: 'https://gu.qq.com/',
    'User-Agent': 'Mozilla/5.0 MarketRadarCloud/1.0'
  }, 5000).catch(function() { return "" })
  if (!body) return []
  var m = body.match(/="((?:[^"]|\\.)*)"/)
  if (!m || !m[1]) return []
  return m[1].split('^').map(function(s) {
    var parts = s.split('~')
    if (parts.length < 5) return null
    var code = normalizePlainCode(parts[1])
    if (!isAStockCode(code)) return null
    return {
      code: code,
      name: decodeUnicodeEscapes(parts[2]) || code,
      market: normalizeMarketLabel(parts[0]),
      secid: getEastmoneySecid(code)
    }
  }).filter(Boolean).slice(0, 20)
}


const handlers = {
  stockDetail: fetchStockDetail,
  northFlow: fetchNorthFlow,
  marketBreadth: fetchMarketBreadth,
  companyProfile: fetchCompanyProfile,
  search: fetchStockSearch,
  sectorRank: fetchSectorRank,
  sectorDetail: fetchSectorDetail,
  dragonTiger: fetchDragonTigerRank,
  bjRank: fetchBeijingRank
}

exports.main = async (event) => {
  const action = (event && event.action) || ''
  if (action && handlers[action]) {
    try {
      if (action === "sectorDetail") {
        return await fetchSectorDetail(event.code || event.keyword || "", event.keyword || event.name || "")
      }
      const result = await handlers[action](event.keyword || event.code || '')
      return result
    } catch (e) {
      return { error: 'CLOUD_FUNCTION_FAILED', message: e.message }
    }
  }
  return getOverview()
}


async function fetchBeijingRank() {
  const [emGainersResult, emLosersResult, sinaGainersResult, sinaLosersResult] = await Promise.allSettled([
    fetchRankedStocks("1", "100", "1", BJ_A_SHARE_FS),
    fetchRankedStocks("1", "100", "0", BJ_A_SHARE_FS),
    fetchSinaRank(0, "hs_bjs"),
    fetchSinaRank(1, "hs_bjs")
  ])
  const emGainers = getSettledValue(emGainersResult)
  const emLosers = getSettledValue(emLosersResult)
  return {
    topGainers: emGainers.length ? emGainers : getSettledValue(sinaGainersResult),
    topLosers: emLosers.length ? emLosers : getSettledValue(sinaLosersResult),
    timestamp: Date.now(),
    source: emGainers.length || emLosers.length ? "eastmoney-bj-cloud" : "sina-bj-cloud"
  }
}

async function fetchDragonTigerRank() {
  const dates = getRecentDateStrings(10)
  for (let index = 0; index < dates.length; index += 1) {
    const date = dates[index]
    const rows = await fetchDragonTigerByDate(date).catch(function() { return [] })
    if (rows.length) {
      const result = {
        tradeDate: date,
        items: rows,
        timestamp: Date.now(),
        source: "eastmoney-dragon-tiger"
      }
      lastGoodDragonTiger = {
        savedAt: Date.now(),
        data: JSON.parse(JSON.stringify(result))
      }
      return result
    }
  }
  const cached = getCachedDragonTiger()
  if (cached) return cached
  return {
    tradeDate: "",
    items: [],
    timestamp: Date.now(),
    source: "eastmoney-dragon-tiger",
    message: "龙虎榜数据暂不可用"
  }
}

function getCachedDragonTiger() {
  if (!lastGoodDragonTiger || !lastGoodDragonTiger.data) return null
  const age = Date.now() - lastGoodDragonTiger.savedAt
  if (age > DRAGON_TIGER_CACHE_MS) return null
  const cached = JSON.parse(JSON.stringify(lastGoodDragonTiger.data))
  cached.timestamp = Date.now()
  cached.source = (cached.source || "eastmoney-dragon-tiger") + "-cloud-cache"
  return cached
}

async function fetchDragonTigerByDate(date) {
  const url = new URL(EASTMONEY_DATACENTER_URL)
  Object.entries({
    sortColumns: "BILLBOARD_NET_AMT",
    sortTypes: "-1",
    pageSize: "80",
    pageNumber: "1",
    reportName: "RPT_DAILYBILLBOARD_DETAILSNEW",
    columns: "SECURITY_CODE,SECUCODE,SECURITY_NAME_ABBR,TRADE_DATE,EXPLAIN,CLOSE_PRICE,CHANGE_RATE,BILLBOARD_NET_AMT,BILLBOARD_BUY_AMT,BILLBOARD_SELL_AMT,BILLBOARD_DEAL_AMT,ACCUM_AMOUNT,DEAL_NET_RATIO,DEAL_AMOUNT_RATIO,TURNOVERRATE,FREE_MARKET_CAP,EXPLANATION,D1_CLOSE_ADJCHRATE,D2_CLOSE_ADJCHRATE,D5_CLOSE_ADJCHRATE,D10_CLOSE_ADJCHRATE,SECURITY_TYPE_CODE",
    source: "WEB",
    client: "WEB",
    filter: "(TRADE_DATE<='" + date + "')(TRADE_DATE>='" + date + "')"
  }).forEach(function(entry) {
    url.searchParams.set(entry[0], entry[1])
  })

  const data = await requestJsonWithHeaders(url, {
    Referer: "https://data.eastmoney.com/stock/tradedetail.html",
    "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
  }, 4500)
  const rows = data && data.result && Array.isArray(data.result.data) ? data.result.data : []
  return rows.map(function(item) {
    const netAmount = toNumber(item.BILLBOARD_NET_AMT)
    const changePct = toNumber(item.CHANGE_RATE)
    return {
      code: item.SECURITY_CODE || "",
      secucode: item.SECUCODE || "",
      name: item.SECURITY_NAME_ABBR || item.SECURITY_CODE || "",
      tradeDate: String(item.TRADE_DATE || date).slice(0, 10),
      reason: item.EXPLANATION || item.EXPLAIN || "",
      explain: item.EXPLAIN || "",
      price: toNumber(item.CLOSE_PRICE),
      changePct: changePct,
      changePctText: (changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%",
      netAmount: netAmount,
      netAmountText: formatSignedAmountLocal(netAmount),
      buyAmount: toNumber(item.BILLBOARD_BUY_AMT),
      buyAmountText: formatAmountLocal(toNumber(item.BILLBOARD_BUY_AMT)),
      sellAmount: toNumber(item.BILLBOARD_SELL_AMT),
      sellAmountText: formatAmountLocal(toNumber(item.BILLBOARD_SELL_AMT)),
      dealAmount: toNumber(item.BILLBOARD_DEAL_AMT),
      dealAmountText: formatAmountLocal(toNumber(item.BILLBOARD_DEAL_AMT)),
      turnoverRate: toNumber(item.TURNOVERRATE),
      trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat",
      flowClass: netAmount > 0 ? "rise" : netAmount < 0 ? "fall" : "flat"
    }
  }).filter(function(item) {
    return item.code && item.name
  })
}

function getRecentDateStrings(days) {
  const result = []
  const chinaNow = new Date(Date.now() + 8 * 60 * 60 * 1000)
  for (let index = 0; index < days; index += 1) {
    const date = new Date(chinaNow.getTime() - index * 24 * 60 * 60 * 1000)
    result.push([
      date.getUTCFullYear(),
      String(date.getUTCMonth() + 1).padStart(2, "0"),
      String(date.getUTCDate()).padStart(2, "0")
    ].join("-"))
  }
  return result
}

async function fetchSectorRank() {
  const [hotResult, weakResult, fundResult] = await Promise.allSettled([
    fetchSectors("1", "100"),
    fetchSectors("0", "100"),
    fetchSectorsByFund("100")
  ])
  const hotSectors = getSettledValue(hotResult)
  const weakSectors = getSettledValue(weakResult)
  const fundSectors = getSettledValue(fundResult)
  if (!hotSectors.length && !weakSectors.length && !fundSectors.length) {
    return fetchSectorRankFallback()
  }
  const sectorSides = ensureSectorSides(hotSectors.length ? hotSectors : fundSectors, weakSectors.length ? weakSectors : fundSectors)
  const result = {
    sectors: sectorSides.hotSectors,
    weakSectors: sectorSides.weakSectors,
    fundSectors: fundSectors.length ? fundSectors : mergeSectorLists(sectorSides.hotSectors, sectorSides.weakSectors).sort(function(a, b) {
      return (Number(b.netInflow) || 0) - (Number(a.netInflow) || 0)
    }),
    total: sectorSides.total || fundSectors.length,
    timestamp: Date.now(),
    source: sectorSides.hotSectors.length ? "eastmoney-sector-rank" : "sector-rank-unavailable"
  }
  return finalizeSectorRank(result)
}

async function fetchSectorRankFallback() {
  const [emGainersResult, emLosersResult, sinaGainersResult, sinaLosersResult] = await Promise.allSettled([
    fetchRankedStocks("1", "100", "1", MAIN_A_SHARE_FS),
    fetchRankedStocks("1", "100", "0", MAIN_A_SHARE_FS),
    fetchSinaRankPages(0, "hs_a", 3),
    fetchSinaRankPages(1, "hs_a", 3)
  ])
  const topGainersRaw = filterMainBoardRank(mergeRankLists(getSettledValue(emGainersResult), getSettledValue(sinaGainersResult)))
  const topLosersRaw = filterMainBoardRank(mergeRankLists(getSettledValue(emLosersResult), getSettledValue(sinaLosersResult)))
  const topGainers = await withTimeout(enrichStocksWithQuoteData(topGainersRaw), 5000, topGainersRaw)
  const topLosers = await withTimeout(enrichStocksWithQuoteData(topLosersRaw), 5000, topLosersRaw)
  const sectorPack = await withTimeout(buildDerivedSectorPack(topGainers, topLosers, 100), 5500, { hotSectors: [], weakSectors: [], total: 0 })
  const sectorSides = ensureSectorSides(sectorPack.hotSectors, sectorPack.weakSectors)
  const hotSectors = sectorSides.hotSectors
  const weakSectors = sectorSides.weakSectors
  const fundSectors = mergeSectorLists(hotSectors, weakSectors).sort(function(a, b) {
    return (Number(b.netInflow) || 0) - (Number(a.netInflow) || 0)
  })
  return finalizeSectorRank({
    sectors: hotSectors,
    weakSectors: weakSectors,
    fundSectors: fundSectors,
    total: sectorSides.total,
    timestamp: Date.now(),
    source: "rank-derived-sector-rank"
  })
}

async function fetchSectorDetail(code, fallbackName) {
  const input = String(code || "").trim()
  const sectorName = String(fallbackName || "").trim()
  const boardCode = normalizeSectorCode(input)
  if (boardCode) {
    const [gainersResult, losersResult] = await Promise.allSettled([
      fetchSectorStocks(boardCode, "1"),
      fetchSectorStocks(boardCode, "0")
    ])
    const movers = splitSectorMovers(mergeRankLists(getSettledValue(gainersResult), getSettledValue(losersResult)))
    if (movers.topGainers.length || movers.topLosers.length) {
      return finalizeSectorDetail(sectorName || boardCode, {
        code: boardCode,
        name: sectorName || boardCode,
        topGainers: movers.topGainers,
        topLosers: movers.topLosers,
        timestamp: Date.now(),
        source: "eastmoney-sector-detail"
      })
    }
  }

  let detailSource = "eastmoney-sector-name-scan"
  const lookupName = sectorName || input
  let stocks = await fetchSectorStocksByName(lookupName)
  if (!stocks.length) {
    stocks = await fetchSectorStocksFromOverview(lookupName)
    detailSource = "overview-rank-sector-fallback"
  }
  const movers = splitSectorMovers(stocks)
  return finalizeSectorDetail(lookupName || input, {
    code: "",
    name: lookupName,
    topGainers: movers.topGainers,
    topLosers: movers.topLosers,
    timestamp: Date.now(),
    source: detailSource
  })
}

function splitSectorMovers(stocks) {
  const validStocks = mergeRankLists(stocks || []).filter(function(stock) {
    return stock && stock.name && stock.price > 0
  })
  return {
    topGainers: validStocks.filter(function(stock) {
      return Number(stock.changePct) > 0
    }).sort(function(a, b) {
      return (Number(b.changePct) || 0) - (Number(a.changePct) || 0)
    }).slice(0, 60),
    topLosers: validStocks.filter(function(stock) {
      return Number(stock.changePct) < 0
    }).sort(function(a, b) {
      return (Number(a.changePct) || 0) - (Number(b.changePct) || 0)
    }).slice(0, 60)
  }
}

function finalizeSectorRank(result) {
  const data = result || {}
  const hasData = (data.sectors && data.sectors.length) || (data.weakSectors && data.weakSectors.length) || (data.fundSectors && data.fundSectors.length)
  if (hasData) {
    lastGoodSectorRank = {
      savedAt: Date.now(),
      data: JSON.parse(JSON.stringify(data))
    }
    return data
  }
  const cached = getCachedSectorRank()
  return cached || data
}

function getCachedSectorRank() {
  if (!lastGoodSectorRank || !lastGoodSectorRank.data) return null
  const age = Date.now() - lastGoodSectorRank.savedAt
  if (age > SECTOR_CACHE_MS) return null
  const cached = JSON.parse(JSON.stringify(lastGoodSectorRank.data))
  cached.timestamp = Date.now()
  cached.cacheAgeSeconds = Math.round(age / 1000)
  cached.source = (cached.source || "sector-rank") + "-cache"
  cached.message = "板块接口波动，已使用上一份健康板块缓存（约" + cached.cacheAgeSeconds + "秒前）"
  return cached
}

function finalizeSectorDetail(cacheKey, result) {
  const key = normalizeSectorCacheKey(cacheKey || (result && (result.name || result.code)))
  const data = result || {}
  const hasData = (data.topGainers && data.topGainers.length) || (data.topLosers && data.topLosers.length)
  if (hasData && key) {
    lastGoodSectorDetails[key] = {
      savedAt: Date.now(),
      data: JSON.parse(JSON.stringify(data))
    }
    return data
  }
  const cached = getCachedSectorDetail(key)
  return cached || data
}

function getCachedSectorDetail(key) {
  const cacheKey = normalizeSectorCacheKey(key)
  const cachedItem = cacheKey ? lastGoodSectorDetails[cacheKey] : null
  if (!cachedItem || !cachedItem.data) return null
  const age = Date.now() - cachedItem.savedAt
  if (age > SECTOR_CACHE_MS) return null
  const cached = JSON.parse(JSON.stringify(cachedItem.data))
  cached.timestamp = Date.now()
  cached.cacheAgeSeconds = Math.round(age / 1000)
  cached.source = (cached.source || "sector-detail") + "-cache"
  cached.message = "板块成分股接口波动，已使用上一份健康缓存（约" + cached.cacheAgeSeconds + "秒前）"
  return cached
}

function normalizeSectorCacheKey(value) {
  return String(value || "").trim().toLowerCase()
}

async function fetchSectorStocks(boardCode, po) {
  const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: "1",
    pz: "80",
    po: po,
    np: "1",
    fltt: "2",
    invt: "2",
    fid: "f3",
    fs: "b:" + boardCode,
    fields: "f2,f3,f4,f6,f8,f12,f13,f14,f62,f100"
  }, { timeout: 3000, times: 2 })
  return getDiff(data).map(function(item) {
    var cp = toNumber(item.f3)
    return {
      code: item.f12,
      name: item.f14,
      price: toNumber(item.f2),
      change: toNumber(item.f4),
      changePct: cp,
      changePctText: (cp > 0 ? "+" : "") + cp.toFixed(2) + "%",
      amount: toNumber(item.f6),
      amountText: formatAmountLocal(toNumber(item.f6)),
      turnoverRate: toNumber(item.f8),
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
      sector: item.f100 || boardCode,
      trendClass: cp > 0 ? "rise" : cp < 0 ? "fall" : "flat"
    }
  }).filter(function(item) {
    return item.name && item.price > 0
  })
}

function normalizeSectorCode(code) {
  const value = String(code || "").trim().toUpperCase()
  const match = value.match(/BK\d+/)
  return match ? match[0] : ""
}

async function fetchSectorStocksByName(name) {
  const q = String(name || "").trim()
  if (!q) return []
  const firstData = await fetchAStockListPage(1, MAIN_A_SHARE_FS).catch(function() { return null })
  const firstRows = getDiff(firstData)
  const total = firstData && firstData.data && Number(firstData.data.total) ? Number(firstData.data.total) : firstRows.length
  const pageCount = Math.min(70, Math.ceil(total / 100))
  const rows = firstRows.slice()
  for (let page = 2; page <= pageCount; page += 10) {
    const batch = []
    for (let current = page; current < page + 10 && current <= pageCount; current += 1) {
      batch.push(fetchAStockListPage(current, MAIN_A_SHARE_FS))
    }
    const settled = await Promise.allSettled(batch)
    settled.forEach(function(result) {
      if (result.status === "fulfilled") rows.push.apply(rows, getDiff(result.value))
    })
  }
  return rows.map(function(item) {
    const sector = item.f100 || ""
    if (sector !== q && sector.indexOf(q) < 0 && q.indexOf(sector) < 0) return null
    var cp = toNumber(item.f3)
    return {
      code: item.f12,
      name: item.f14,
      price: toNumber(item.f2),
      change: toNumber(item.f4),
      changePct: cp,
      changePctText: (cp > 0 ? "+" : "") + cp.toFixed(2) + "%",
      amount: toNumber(item.f6),
      amountText: formatAmountLocal(toNumber(item.f6)),
      turnoverRate: toNumber(item.f8),
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
      sector: sector || q,
      trendClass: cp > 0 ? "rise" : cp < 0 ? "fall" : "flat"
    }
  }).filter(function(item) {
    return item && item.name && item.price > 0
  })
}

async function fetchSectorStocksFromOverview(name) {
  const q = String(name || "").trim()
  if (!q) return []
  const overview = await getOverview().catch(function() { return null })
  if (!overview) return []
  return mergeRankLists(overview.topGainers, overview.topLosers, overview.stocks).filter(function(stock) {
    const sector = String(stock && stock.sector || "")
    return sector === q || sector.indexOf(q) >= 0 || q.indexOf(sector) >= 0
  })
}

async function fetchRankedStocks(pn, pz, po, fs) {
  const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: pn,
    pz: pz,
    po: po,
    np: '1',
    fltt: '2',
    invt: '2',
    fid: 'f3',
    fs: fs || MAIN_A_SHARE_FS,
    fields: 'f2,f3,f4,f6,f8,f12,f13,f14,f62,f100'
  }, { timeout: 3000, times: 2 })
  return getDiff(data).map(function(item) {
    var cp = toNumber(item.f3)
    return {
      code: item.f12,
      name: item.f14,
      price: toNumber(item.f2),
      change: toNumber(item.f4),
      changePct: cp,
      changePctText: (cp > 0 ? '+' : '') + cp.toFixed(2) + '%',
      amount: toNumber(item.f6),
      amountText: formatAmountLocal(toNumber(item.f6)),
      turnoverRate: toNumber(item.f8),
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
      sector: item.f100 || 'A股',
      trendClass: cp > 0 ? 'rise' : cp < 0 ? 'fall' : 'flat'
    }
  }).filter(function(s) { return s.name && s.price > 0 })
}

function formatAmountLocal(amount) {
  var value = Number(amount) || 0
  if (value >= 100000000) return (value / 100000000).toFixed(1) + '亿'
  if (value >= 10000) return (value / 10000).toFixed(1) + '万'
  return value.toFixed(0)
}

function formatSignedAmountLocal(amount) {
  var value = Number(amount) || 0
  var prefix = value > 0 ? "+" : value < 0 ? "-" : ""
  var abs = Math.abs(value)
  if (abs >= 100000000) return prefix + (abs / 100000000).toFixed(2) + "亿"
  if (abs >= 10000) return prefix + (abs / 10000).toFixed(1) + "万"
  return prefix + abs.toFixed(0)
}

function buildMarketFundFlow(stocks, sectors) {
  var stockFlow = (stocks || []).reduce(function(sum, item) {
    return sum + (Number(item.netInflow) || 0)
  }, 0)
  var sectorFlow = (sectors || []).reduce(function(sum, item) {
    return sum + (Number(item.netInflow) || 0)
  }, 0)
  var netInflow = stockFlow || sectorFlow || 0
  return {
    netInflow: netInflow,
    netInflowText: formatSignedAmountLocal(netInflow),
    direction: netInflow > 0 ? "in" : netInflow < 0 ? "out" : "flat"
  }
}

async function fetchMarketFundFlow() {
  const stats = await fetchMarketStats()
  return [{
    netInflow: stats.netInflow,
    netInflowText: stats.fundAvailable ? formatSignedAmountLocal(stats.netInflow) : "--",
    direction: stats.fundAvailable ? (stats.netInflow > 0 ? "in" : stats.netInflow < 0 ? "out" : "flat") : "unavailable",
    fundAvailable: stats.fundAvailable,
    upCount: stats.upCount,
    downCount: stats.downCount,
    flatCount: stats.flatCount,
    total: stats.total,
    totalAmount: stats.totalAmount,
    totalAmountText: formatAmountLocal(stats.totalAmount),
    strongUpCount: stats.strongUpCount,
    strongDownCount: stats.strongDownCount
  }]
}

async function fetchMarketStats() {
  const [breadth, sectorFunds] = await Promise.all([
    fetchIndexBreadth().catch(function() { return null }),
    fetchSectorFundStats().catch(function() { return null })
  ])
  return {
    upCount: breadth ? breadth.upCount : 0,
    downCount: breadth ? breadth.downCount : 0,
    flatCount: breadth ? breadth.flatCount : 0,
    total: breadth ? breadth.total : 0,
    totalAmount: breadth ? breadth.totalAmount : 0,
    netInflow: sectorFunds ? sectorFunds.netInflow : null,
    fundAvailable: !!sectorFunds,
    sectorFundCount: sectorFunds ? sectorFunds.count : 0
  }
}

async function fetchSectorFundStats() {
  const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: "1",
    pz: "100",
    po: "1",
    np: "1",
    fltt: "2",
    invt: "2",
    fid: "f62",
    fs: SECTOR_FS,
    fields: "f12,f14,f62"
  }, { timeout: 1800, times: 2 })
  const rows = getDiff(data)
  return {
    count: rows.length,
    netInflow: rows.reduce(function(sum, item) {
      return sum + (Number(item.f62) || 0)
    }, 0)
  }
}


async function getOverview() {
  try {
    const [indicesResult, sectorsResult, weakSectorsResult, stocksResult, breadthResult, intradayResult, marketFundResult, emGainersResult, emLosersResult, bjGainersResult, bjLosersResult, sinaBjGainersResult, sinaBjLosersResult, gainersResult, losersResult] = await Promise.allSettled([
      fetchIndices(),
      fetchSectors("1", "100"),
      fetchSectors("0", "100"),
      fetchStocks(),
      fetchMarketBreadth(),
      fetchMarketIntraday(),
      fetchMarketFundFlow(),
      fetchRankedStocks("1", "100", "1", MAIN_A_SHARE_FS),
      fetchRankedStocks("1", "100", "0", MAIN_A_SHARE_FS),
      fetchRankedStocks("1", "100", "1", BJ_A_SHARE_FS),
      fetchRankedStocks("1", "100", "0", BJ_A_SHARE_FS),
      fetchSinaRank(0, "hs_bjs"),
      fetchSinaRank(1, "hs_bjs"),
      fetchSinaRankPages(0, "hs_a", 3),
      fetchSinaRankPages(1, "hs_a", 3)
    ])

    const indices = getSettledValue(indicesResult)
    const sectors = getSettledValue(sectorsResult)
    const weakSectors = getSettledValue(weakSectorsResult)
    const stocks = getSettledValue(stocksResult)
    const breadthValues = getBreadthSettledValue(breadthResult)
    const marketTrend = getObjectSettledValue(intradayResult)
    const marketFundFlows = getSettledValue(marketFundResult)
    const emGainers = getSettledValue(emGainersResult)
    const emLosers = getSettledValue(emLosersResult)
    const bjGainersRaw = getSettledValue(bjGainersResult)
    const bjLosersRaw = getSettledValue(bjLosersResult)
    const bjGainers = bjGainersRaw.length ? bjGainersRaw : getSettledValue(sinaBjGainersResult)
    const bjLosers = bjLosersRaw.length ? bjLosersRaw : getSettledValue(sinaBjLosersResult)
    const topGainersRaw = filterMainBoardRank(mergeRankLists(emGainers, getSettledValue(gainersResult)))
    const topLosersRaw = filterMainBoardRank(mergeRankLists(emLosers, getSettledValue(losersResult)))
    const topGainers = await withTimeout(enrichStocksWithQuoteData(topGainersRaw), 1500, topGainersRaw)
    const topLosers = await withTimeout(enrichStocksWithQuoteData(topLosersRaw), 1500, topLosersRaw)

    if (!topGainers.length && !stocks.length) {
      const cached = getCachedOverview("当前个股排行接口暂不可用")
      if (cached) return cached
      return fetchTencentOverview(buildPartialMessage(indicesResult, sectorsResult, stocksResult, breadthResult, marketFundResult, emGainersResult, emLosersResult, gainersResult, losersResult))
    }

    const finalIndices = indices.length ? indices : await fetchTencentIndices()
    const derivedPack = sectors.length && weakSectors.length
      ? { hotSectors: [], weakSectors: [], total: 0 }
      : await withTimeout(buildDerivedSectorPack(topGainers, topLosers, 100), 5500, { hotSectors: [], weakSectors: [], total: 0 })
    const derivedSectors = sectors.length ? [] : derivedPack.hotSectors
    const derivedWeakSectors = weakSectors.length ? [] : derivedPack.weakSectors
    const sectorSides = ensureSectorSides(sectors.length ? sectors : derivedSectors, weakSectors.length ? weakSectors : derivedWeakSectors)
    const finalSectors = sectorSides.hotSectors
    const finalWeakSectors = sectorSides.weakSectors
    const sectorSource = sectors.length ? "eastmoney-sector" : "rank-derived"
    const sectorTotal = sectors.length || weakSectors.length
      ? sectorSides.total
      : derivedPack.total || sectorSides.total
    const rankedStocks = topGainers.length ? topGainers : stocks

    const marketStats = marketFundFlows[0] || null
    const marketFundFlow = marketStats && marketStats.fundAvailable ? marketStats : null

    const overview = {
      indices: finalIndices,
      sectors: finalSectors,
      weakSectors: finalWeakSectors,
      sectorSource: sectorSource,
      sectorTotal: sectorTotal,
      stocks: rankedStocks,
      topGainers,
      topLosers,
      bjGainers,
      bjLosers,
      breadth: breadthValues || null,
      marketTrend: marketTrend || null,
      marketFundFlow: marketFundFlow,
      marketStats: marketStats,
      timestamp: Date.now(),
      source: topGainers.length ? "sina-cloud" : "eastmoney-cloud",
      message: buildOverviewMessage(finalIndices, finalSectors, topGainers, topLosers, breadthValues, indicesResult, sectorsResult, weakSectorsResult, breadthResult, intradayResult, emGainersResult, emLosersResult, bjGainersResult, bjLosersResult, sinaBjGainersResult, sinaBjLosersResult, gainersResult, losersResult)
    }

    storeOverviewCache(overview)
    return overview
  } catch (error) {
    const cached = getCachedOverview(error.message)
    if (cached) return cached
    return fetchTencentOverview(error.message)
      .catch((fallbackError) => ({
        error: "MARKET_DATA_UNAVAILABLE",
        message: `${error.message}; ${fallbackError.message}`,
        timestamp: Date.now()
      }))
  }
}

async function enrichStocksWithQuoteData(stocks) {
  if (!stocks || !stocks.length) return []
  const secids = stocks.map(function(item) {
    return getEastmoneySecid(item.code)
  }).join(",")
  const data = await eastmoneyGet(EASTMONEY_QUOTE_URL, {
    fltt: "2",
    invt: "2",
    secids: secids,
    fields: "f2,f3,f4,f6,f8,f12,f14,f62,f100"
  }, { timeout: 1200, times: 1 }).catch(function() { return null })
  const quoteMap = getDiff(data).reduce(function(map, item) {
    map[item.f12] = item
    return map
  }, {})
  return stocks.map(function(stock) {
    const quote = quoteMap[stock.code]
    if (!quote) return stock
    const changePct = toNumber(quote.f3)
    return Object.assign({}, stock, {
      name: quote.f14 || stock.name,
      price: toNumber(quote.f2) || stock.price,
      change: toNumber(quote.f4),
      changePct: changePct || stock.changePct,
      changePctText: (changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%",
      amount: toNumber(quote.f6) || stock.amount,
      amountText: formatAmountLocal(toNumber(quote.f6) || stock.amount),
      turnoverRate: toNumber(quote.f8) || stock.turnoverRate,
      netInflow: toNumber(quote.f62),
      netInflowText: formatSignedAmountLocal(toNumber(quote.f62)),
      sector: quote.f100 || stock.sector
    })
  })
}

async function fetchSinaRankPages(asc, node, pages) {
  const tasks = []
  for (var page = 1; page <= pages; page += 1) {
    tasks.push(fetchSinaRank(asc, node, page))
  }
  const results = await Promise.allSettled(tasks)
  return mergeRankLists.apply(null, results.map(getSettledValue))
}

async function fetchSinaRank(asc, node, page) {
  const url = new URL(SINA_RANK_URL)
  Object.entries({
    page: String(page || 1),
    num: "100",
    sort: "changepercent",
    asc: String(asc),
    node: node || "hs_a",
    symbol: "",
    _s_r_a: "page"
  }).forEach(([key, value]) => {
    url.searchParams.set(key, value)
  })

  const text = await retry(() => requestText(url, {
    Referer: "https://finance.sina.com.cn/realstock/index.shtml",
    "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
  }, 3500), 3)
  const rows = JSON.parse(text)

  return rows.map((item) => {
    const changePct = toNumber(item.changepercent)
    return {
      code: item.code,
      name: item.name,
      price: toNumber(item.trade),
      changePct,
      changePctText: (changePct > 0 ? "+" : "") + changePct.toFixed(2) + "%",
      amount: toNumber(item.amount),
      amountText: formatAmountLocal(toNumber(item.amount)),
      netInflow: 0,
      netInflowText: formatSignedAmountLocal(0),
      turnoverRate: toNumber(item.turnoverratio),
      sector: normalizeSinaMarket(item.symbol),
      trendClass: changePct > 0 ? "rise" : changePct < 0 ? "fall" : "flat",
      heat: buildSinaHeat(item)
    }
  }).filter((item) => item.name && item.price > 0)
}

function normalizeSinaMarket(symbol) {
  if (!symbol) return "A股"
  if (symbol.indexOf("bj") === 0) return "北交所"
  if (symbol.indexOf("sh") === 0) return "沪市"
  if (symbol.indexOf("sz") === 0) return "深市"
  return "A股"
}

function buildSinaHeat(item) {
  const changeScore = Math.abs(toNumber(item.changepercent)) * 8
  const amountScore = Math.log10(Math.max(toNumber(item.amount), 1)) * 5
  return Math.round(changeScore + amountScore)
}

function getSettledValue(result) {
  return result.status === "fulfilled" && Array.isArray(result.value) ? result.value : []
}

function getObjectSettledValue(result) {
  return result.status === "fulfilled" && result.value && !Array.isArray(result.value) ? result.value : null
}

function getBreadthSettledValue(result) {
  if (result.status !== "fulfilled" || !result.value || Array.isArray(result.value)) return null
  return Number(result.value.total) > 0 ? result.value : null
}

function buildPartialMessage(...results) {
  const failed = results.filter((result) => result.status === "rejected")
  if (!failed.length) {
    return ""
  }
  return `部分行情源暂不可用：${failed.map((item) => item.reason.message).join("; ")}`
}

function buildOverviewMessage(indices, sectors, topGainers, topLosers, breadth, ...results) {
  if (indices.length && sectors.length && topGainers.length && topLosers.length && breadth && breadth.total) {
    return ""
  }
  return buildPartialMessage(...results)
}

function mergeRankLists() {
  const seen = {}
  const lists = Array.prototype.slice.call(arguments)
  return [].concat.apply([], lists.map(function(list) {
    return list || []
  })).filter(function(stock) {
    const code = normalizePlainCode(stock && stock.code)
    if (!code || seen[code]) return false
    seen[code] = true
    return true
  })
}

function filterMainBoardRank(stocks) {
  return (stocks || []).filter(function(stock) {
    return !isBeijingStockCode(stock.code)
  }).slice(0, 100)
}

function isBeijingStockCode(code) {
  const plainCode = normalizePlainCode(code)
  return /^[489]/.test(plainCode)
}

function storeOverviewCache(overview) {
  if (!overview || !overview.indices || !overview.indices.length || !overview.topGainers || !overview.topGainers.length) return
  lastGoodOverview = {
    savedAt: Date.now(),
    data: JSON.parse(JSON.stringify(overview))
  }
}

function getCachedOverview(reason) {
  if (!lastGoodOverview || !lastGoodOverview.data) return null
  const age = Date.now() - lastGoodOverview.savedAt
  if (age > OVERVIEW_CACHE_MS) return null
  const cached = JSON.parse(JSON.stringify(lastGoodOverview.data))
  cached.timestamp = Date.now()
  cached.source = cached.source ? cached.source + "-cache" : "cache"
  cached.cacheAgeSeconds = Math.round(age / 1000)
  cached.message = "实时接口短暂波动，已使用上一份健康行情缓存（约" + cached.cacheAgeSeconds + "秒前）" + (reason ? "：" + reason : "")
  return cached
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

async function fetchSectors(po, pz) {
  const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: "1",
    pz: pz || "20",
    po: po || "1",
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
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
      leadingStock: item.f128 || item.f140 || "--",
      heat: buildHeat(item)
    }))
    .filter((item) => item.name)
}

async function fetchSectorsByFund(pz) {
  const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
    pn: "1",
    pz: pz || "100",
    po: "1",
    np: "1",
    fltt: "2",
    invt: "2",
    fid: "f62",
    fs: SECTOR_FS,
    fields: "f12,f14,f3,f6,f62,f128,f136,f140"
  }, { timeout: 3000, times: 2 })

  return getDiff(data)
    .map((item) => ({
      code: item.f12,
      name: item.f14,
      changePct: toNumber(item.f3),
      amount: toNumber(item.f6),
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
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
    fields: "f12,f13,f14,f2,f3,f6,f8,f62,f100"
  })

  return getDiff(data)
    .map((item) => ({
      code: item.f12,
      name: item.f14,
      price: toNumber(item.f2),
      changePct: toNumber(item.f3),
      amount: toNumber(item.f6),
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
      sector: item.f100 || "A股",
        turnoverRate: toNumber(item.f8),
      heat: buildHeat(item)
    }))
    .filter((item) => item.name && item.price > 0)
}

async function fetchTencentOverview(previousMessage) {
  const quotes = await fetchTencentQuotes(TENCENT_INDICES.map((item) => item.symbol))

  const quoteMap = quotes.reduce((map, quote) => {
    map[quote.symbol] = quote
    return map
  }, {})

  const indices = TENCENT_INDICES.map((item) => ({
    code: item.code,
    name: item.name,
    price: getTencentNumber(quoteMap[item.symbol], 3),
    changePct: getTencentNumber(quoteMap[item.symbol], 32),
    amount: getTencentNumber(quoteMap[item.symbol], 37) * 10000,
    netInflow: 0,
    netInflowText: formatSignedAmountLocal(0)
  })).filter((item) => item.price > 0)

  return {
    indices,
    sectors: [],
    weakSectors: [],
    stocks: [],
    topGainers: [],
    topLosers: [],
    bjGainers: [],
    bjLosers: [],
    breadth: null,
    marketTrend: null,
    marketFundFlow: null,
    marketStats: null,
    timestamp: Date.now(),
    source: "tencent-cloud",
    message: previousMessage ? `主要指数使用备用行情源，个股排行暂不可用：${previousMessage}` : "主要指数使用备用行情源，个股排行暂不可用"
  }
}

async function fetchTencentIndices() {
  const quotes = await fetchTencentQuotes(TENCENT_INDICES.map((item) => item.symbol))
  const quoteMap = quotes.reduce((map, quote) => {
    map[quote.symbol] = quote
    return map
  }, {})

  return TENCENT_INDICES.map((item) => ({
    code: item.code,
    name: item.name,
    price: getTencentNumber(quoteMap[item.symbol], 3),
    changePct: getTencentNumber(quoteMap[item.symbol], 32),
    amount: getTencentNumber(quoteMap[item.symbol], 37) * 10000
  })).filter((item) => item.price > 0)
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

function requestText(url, headers, timeout) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "http:" ? http : https
    const req = client.get(url, {
      headers,
      timeout
    }, (res) => {
      const chunks = []

      res.on("data", (chunk) => {
        chunks.push(chunk)
      })

      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`Request failed: ${res.statusCode}`))
          return
        }
        resolve(Buffer.concat(chunks).toString("utf8"))
      })
    })

    req.on("timeout", () => {
      req.destroy(new Error("Request timeout"))
    })
    req.on("error", reject)
  })
}

function requestJsonWithHeaders(url, headers, timeout) {
  return requestText(url, headers, timeout).then(function(text) {
    return JSON.parse(text)
  })
}

function normalizePlainCode(code) {
  const matched = String(code || "").match(/\d{6}/)
  return matched ? matched[0] : String(code || "").trim()
}

function isAStockCode(code) {
  return /^\d{6}$/.test(code) && /^[036849]/.test(code)
}

function getEastmoneySecid(code) {
  const plainCode = normalizePlainCode(code)
  return (plainCode.startsWith("6") || plainCode.startsWith("5"))
    ? "1." + plainCode
    : "0." + plainCode
}

function getEastmoneyF10Prefix(code) {
  const plainCode = normalizePlainCode(code)
  if (plainCode.startsWith("6") || plainCode.startsWith("5")) return "SH"
  if (plainCode.startsWith("8") || plainCode.startsWith("4") || plainCode.startsWith("9")) return "BJ"
  return "SZ"
}

function getSinaSymbol(code) {
  const plainCode = normalizePlainCode(code)
  if (plainCode.startsWith("6") || plainCode.startsWith("5")) return "sh" + plainCode
  if (plainCode.startsWith("8") || plainCode.startsWith("4") || plainCode.startsWith("9")) return "bj" + plainCode
  return "sz" + plainCode
}

function getTencentSymbol(code) {
  const plainCode = normalizePlainCode(code)
  if (plainCode.startsWith("6") || plainCode.startsWith("5")) return "sh" + plainCode
  if (plainCode.startsWith("8") || plainCode.startsWith("4") || plainCode.startsWith("9")) return "bj" + plainCode
  return "sz" + plainCode
}

function normalizeMarketLabel(value) {
  const text = String(value || "")
  if (text.indexOf("京") >= 0 || text.indexOf("bj") === 0 || text.indexOf("0.9") >= 0) return "北交所"
  if (text.indexOf("沪") >= 0 || text.indexOf("sh") === 0 || text.indexOf("1.") === 0) return "沪市"
  if (text.indexOf("深") >= 0 || text.indexOf("sz") === 0 || text.indexOf("0.") === 0) return "深市"
  return "A股"
}

function decodeUnicodeEscapes(text) {
  return String(text || "").replace(/\\u([\dA-Fa-f]{4})/g, function(_, code) {
    return String.fromCharCode(parseInt(code, 16))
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
    const netInflow = items.reduce((sum, item) => sum + (Number(item.netInflow) || 0), 0)
    const changePct = items.reduce((sum, item) => sum + item.changePct, 0) / items.length
    const leading = items.slice().sort((a, b) => b.changePct - a.changePct)[0]
    return {
      name,
      changePct: round(changePct),
      amount,
      netInflow,
      netInflowText: formatSignedAmountLocal(netInflow),
      leadingStock: leading ? leading.name : "--",
      heat: Math.max(0, Math.round(changePct * 8 + Math.log10(Math.max(amount, 1)) * 5))
    }
  }).sort((a, b) => b.heat - a.heat)
}

function buildSectorsFromRankedStocks(stocks, direction, limit) {
  const filtered = (stocks || []).filter(function(stock) {
    const pct = Math.abs(Number(stock.changePct) || 0)
    if (!isUsefulSectorName(stock.sector)) return false
    if (pct > 60) return false
    if (/^[NC]/.test(String(stock.name || "")) && pct > 30) return false
    return true
  })
  const grouped = filtered.reduce(function(map, stock) {
    if (!map[stock.sector]) map[stock.sector] = []
    map[stock.sector].push(stock)
    return map
  }, {})

  return Object.entries(grouped).map(function(entry) {
    const name = entry[0]
    const items = entry[1]
    const amount = items.reduce(function(sum, item) { return sum + (Number(item.amount) || 0) }, 0)
    const netInflow = items.reduce(function(sum, item) { return sum + (Number(item.netInflow) || 0) }, 0)
    const changePct = items.reduce(function(sum, item) { return sum + (Number(item.changePct) || 0) }, 0) / items.length
    const leading = items.slice().sort(function(a, b) {
      return direction === "weak"
        ? (Number(a.changePct) || 0) - (Number(b.changePct) || 0)
        : (Number(b.changePct) || 0) - (Number(a.changePct) || 0)
    })[0]
    const heat = Math.round(Math.abs(changePct) * 10 + items.length * 8 + Math.log10(Math.max(amount, 1)) * 4)
    return {
      name: name,
      changePct: round(changePct),
      amount: amount,
      netInflow: netInflow,
      netInflowText: formatSignedAmountLocal(netInflow),
      leadingStock: leading ? leading.name : "--",
      heat: heat
    }
  }).sort(function(a, b) {
    if (direction === "weak") return a.changePct - b.changePct
    return b.changePct - a.changePct
  }).slice(0, limit || 12)
}

async function buildDerivedSectorPack(topGainers, topLosers, limit) {
  let hotSectors = buildSectorsFromRankedStocks(topGainers, "hot", limit)
  let weakSectors = buildSectorsFromRankedStocks(topLosers, "weak", limit)
  if (hotSectors.length >= 6 || weakSectors.length >= 6) {
    return {
      hotSectors: hotSectors,
      weakSectors: weakSectors,
      total: mergeSectorLists(hotSectors, weakSectors).length
    }
  }

  const scanned = await withTimeout(fetchSectorScanStocks(), 4500, [])
  if (scanned.length) {
    hotSectors = hotSectors.length >= 6 ? hotSectors : buildSectorsFromRankedStocks(scanned, "hot", limit)
    weakSectors = weakSectors.length >= 6 ? weakSectors : buildSectorsFromRankedStocks(scanned, "weak", limit)
  }

  return {
    hotSectors: hotSectors,
    weakSectors: weakSectors,
    total: mergeSectorLists(hotSectors, weakSectors).length
  }
}

function ensureSectorSides(hotSectors, weakSectors) {
  const merged = mergeSectorLists(hotSectors, weakSectors).filter(function(item) {
    return item && item.name
  })
  let hot = (hotSectors || []).filter(function(item) { return item && item.name })
  let weak = (weakSectors || []).filter(function(item) { return item && item.name })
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
    hotSectors: hot.slice(0, 100),
    weakSectors: weak.slice(0, 100),
    total: merged.length
  }
}

async function fetchSectorScanStocks() {
  const pages = [1, 2, 3, 4, 5]
  const settled = await Promise.allSettled(pages.map(function(page) {
    return fetchAStockListPage(page, MAIN_A_SHARE_FS)
  }))
  const rows = []
  settled.forEach(function(result) {
    if (result.status === "fulfilled") rows.push.apply(rows, getDiff(result.value))
  })
  return rows.map(function(item) {
    const cp = toNumber(item.f3)
    return {
      code: item.f12,
      name: item.f14,
      price: toNumber(item.f2),
      change: toNumber(item.f4),
      changePct: cp,
      changePctText: (cp > 0 ? "+" : "") + cp.toFixed(2) + "%",
      amount: toNumber(item.f6),
      amountText: formatAmountLocal(toNumber(item.f6)),
      turnoverRate: toNumber(item.f8),
      netInflow: toNumber(item.f62),
      netInflowText: formatSignedAmountLocal(toNumber(item.f62)),
      sector: item.f100 || "",
      trendClass: cp > 0 ? "rise" : cp < 0 ? "fall" : "flat"
    }
  }).filter(function(item) {
    return item.name && item.price > 0 && isUsefulSectorName(item.sector)
  })
}

function isUsefulSectorName(sector) {
  const name = String(sector || "").trim()
  if (!name || name === "-" || name === "A股" || name === "沪市" || name === "深市" || name === "北交所") return false
  return true
}

function mergeSectorLists() {
  const lists = Array.prototype.slice.call(arguments)
  const map = {}
  lists.forEach(function(list) {
    ;(list || []).forEach(function(item) {
      if (!item || !item.name) return
      const existing = map[item.name]
      if (!existing) {
        map[item.name] = Object.assign({}, item)
        return
      }
      existing.amount = Math.max(Number(existing.amount) || 0, Number(item.amount) || 0)
      existing.netInflow = (Number(existing.netInflow) || 0) || (Number(item.netInflow) || 0)
      existing.netInflowText = formatSignedAmountLocal(existing.netInflow)
      existing.heat = Math.max(Number(existing.heat) || 0, Number(item.heat) || 0)
      if (!existing.leadingStock || existing.leadingStock === "--") existing.leadingStock = item.leadingStock
    })
  })
  return Object.values(map)
}

function eastmoneyGet(baseUrl, params, options) {
  const requestOptions = options || {}
  const url = new URL(baseUrl)
  Object.entries({
    ut: "bd1d9ddb04089700cf9c27f6f7426281",
    ...params
  }).forEach(([key, value]) => {
    url.searchParams.set(key, value)
  })

  return retry(() => {
    if (typeof fetch === "function") {
      return fetchJson(url, requestOptions.timeout).catch(function() {
        return requestJson(url, requestOptions.timeout)
      })
    }

    return requestJson(url, requestOptions.timeout)
  }, requestOptions.times || 2)
}

async function fetchJson(url, timeout) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null
  const timer = controller && timeout ? setTimeout(function() {
    controller.abort()
  }, timeout) : null
  const response = await fetch(url, {
    headers: {
      Referer: "https://quote.eastmoney.com/",
      "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
    },
    signal: controller ? controller.signal : undefined
  })
  if (timer) clearTimeout(timer)

  if (!response.ok) {
    throw new Error(`Eastmoney request failed: ${response.status}`)
  }

  return response.json()
}

function requestJson(url, timeout) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        Referer: "https://quote.eastmoney.com/",
        "User-Agent": "Mozilla/5.0 MarketRadarCloud/1.0"
      },
      timeout: timeout || 8000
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
