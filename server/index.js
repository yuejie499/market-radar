const http = require("http")
const https = require("https")
const os = require("os")
const { URL } = require("url")

const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || "0.0.0.0"
const EASTMONEY_LIST_URL = "https://push2.eastmoney.com/api/qt/clist/get"
const EASTMONEY_QUOTE_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get"
const EASTMONEY_KLINE_URL = "https://push2his.eastmoney.com/api/qt/stock/kline/get"
const EASTMONEY_NORTH_FLOW_URL = "https://push2.eastmoney.com/api/qt/kamt.kline/get"

const INDEX_SECIDS = "1.000001,0.399001,0.399006,1.000300"
const A_SHARE_FS = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23"
const SECTOR_FS = "m:90+t:2"

async function fetchMarketOverview() {
  const [indices, sectors, stocks] = await Promise.all([
    fetchIndices(),
    fetchSectors(),
    fetchStocks()
  ])

  return {
    indices,
    sectors,
    stocks,
    timestamp: Date.now(),
    source: "本地实时"
  }
}


async function fetchStockDetail(code) {
  const quote = await fetchStockQuote(code).catch(function() { return null })
  const kline = await fetchStockKline(code).catch(function() { return [] })



  if (!quote) {
    return { code, name: code, quote: null, kline: [], timestamp: Date.now(), source: 'tencent-public', error: 'STOCK_QUOTE_UNAVAILABLE' }
  }

  return { code: quote.code, name: quote.name, quote, kline, timestamp: Date.now(), source: 'tencent-public' }
}

function fetchTencentQuote(symbol) {
  var url = 'https://qt.gtimg.cn/q=' + symbol
  return new Promise(function(resolve) {
    https.get(url, {
      headers: { Referer: 'https://gu.qq.com/', 'User-Agent': 'Mozilla/5.0 MarketRadar/1.0' },
      timeout: 8000
    }, function(res) {
      var chunks = []
      res.on('data', function(c) { chunks.push(c) })
      res.on('end', function() {
        if (res.statusCode !== 200) { resolve(null); return }
        var buffer = Buffer.concat(chunks)
        try {
          var text = new TextDecoder('gbk').decode(buffer)
          resolve(text)
        } catch (e) {
          resolve(buffer.toString('utf8'))
        }
      })
    }).on('error', function() { resolve(null) })
      .on('timeout', function() { resolve(null) })
  })
}

async function fetchStockQuote(code) {
  var isSH = code.startsWith('6') || code.startsWith('5')
  var isSZ = code.startsWith('0') || code.startsWith('3')
  var isBJ = code.startsWith('8') || code.startsWith('4')
  var symbol = isSH ? 'sh' + code : isBJ ? 'bj' + code : 'sz' + code
  var text = await fetchTencentQuote(symbol)
  if (!text) return null
  var m = text.match(/="([^"]*)"/)
  if (!m) return null
  var f = m[1].split('~')
  return {
    code: code,
    name: f[1],
    price: toNumber(f[3]),
    change: toNumber(f[31]),
    changePct: toNumber(f[32]),
    amount: toNumber(f[37]) * 10000,
    turnoverRate: toNumber(f[38]),
    pe: toNumber(f[39]),
    pb: toNumber(f[46]),
    marketCap: toNumber(f[45]) * 1e8,
    circulatingCap: toNumber(f[44]) * 1e8,
    high: toNumber(f[33]),
    low: toNumber(f[34]),
    open: toNumber(f[4]),
    preClose: toNumber(f[5]),
    volume: toNumber(f[6]),
    volumeRatio: toNumber(f[49]),
    sector: ''
  }
}


function fetchStockKline(code) {
  const isSH = code.startsWith('6') || code.startsWith('5')
  const isSZ = code.startsWith('0') || code.startsWith('3')
  const isBJ = code.startsWith('8') || code.startsWith('4')
  const symbol = isSH ? 'sh' + code : isBJ ? 'bj' + code : 'sz' + code
  const url = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=' + symbol + ',day,,,60,qfq'
  return new Promise(function(resolve) {
    https.get(url, {
      headers: { Referer: 'https://gu.qq.com/', 'User-Agent': 'Mozilla/5.0 MarketRadar/1.0' },
      timeout: 8000
    }, function(res) {
      var body = ''
      res.on('data', function(c) { body += c })
      res.on('end', function() {
        if (res.statusCode < 200 || res.statusCode >= 300) { resolve([]); return }
        try {
          var data = JSON.parse(body)
          if (data.code !== 0) { resolve([]); return }
          var stockData = data.data && data.data[symbol]
          if (!stockData) { resolve([]); return }
          var days = stockData.qfqday || stockData.day || []
          resolve(days.map(function(d) {
            return { date: d[0], open: Number(d[1]), close: Number(d[2]), high: Number(d[3]), low: Number(d[4]), volume: Number(d[5]) }
          }))
        } catch (e) { resolve([]) }
      })
    }).on('error', function() { resolve([]) })
      .on('timeout', function() { resolve([]) })
  })
}


async function fetchCompanyProfile(code) {
  try {
    var prefix = code.startsWith('6') ? 'SH' : (code.startsWith('8') || code.startsWith('4') ? 'BJ' : 'SZ')
    var url = 'https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/CompanySurveyAjax?code=' + prefix + code
    var resp = await fetch(url, {
      headers: { Referer: 'https://emweb.securities.eastmoney.com/', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000)
    })
    if (!resp.ok) return { error: 'FETCH_FAILED', code: code }
    var json = await resp.json()
    if (!json || !json.jbzl) return { error: 'NO_DATA', code: code }
    var jb = json.jbzl
    return {
      code: code,
      name: jb.gsjmc || jb.gsmc || '',
      fullName: jb.gsmc || '',
      englishName: jb.ywmc || '',
      industry: jb.sshy || '',
      industryDetail: jb.sszjhhy || '',
      mainBusiness: jb.gsjj || '',
      businessScope: jb.jyfw || '',
      registeredAddress: jb.zcdz || '',
      officeAddress: jb.bgdz || '',
      legalRep: jb.frdb || '',
      employees: jb.gyrs || '',
      totalCapital: jb.zczb || '',
      website: jb.gswz || '',
      listingDate: jb.fxxg ? jb.fxxg.ssrq : ''
    }
  } catch (e) {
    return { error: e.message, code: code }
  }
}



function fetchStockSearch(keyword) {
  var encoded = encodeURIComponent(keyword)
  var url = 'https://smartbox.gtimg.cn/s3/?v=2&q=' + encoded + '&t=all'
  return new Promise(function(resolve) {
    var req = https.get(url, {
      headers: { Referer: 'https://gu.qq.com/', 'User-Agent': 'Mozilla/5.0' },
      timeout: 5000
    }, function(res) {
      var body = ''
      res.on('data', function(c) { body += c })
      res.on('end', function() {
        if (res.statusCode < 200 || res.statusCode >= 300) { resolve([]); return }
        var m = body.match(/="((?:[^"]|\.)*)"/)
        if (!m || !m[1]) { resolve([]); return }
        var results = m[1].split('^').map(function(s) {
          var parts = s.split('~')
          if (parts.length < 3) return null
          return { code: parts[1], name: parts[2], market: parts[0] }
        }).filter(function(r) { return r !== null })
        resolve(results)
      })
    })
    req.on('error', function() { resolve([]) })
    req.on('timeout', function() { req.destroy(); resolve([]) })
  })
}


async function fetchNorthFlow() {
  // North flow API (push2.eastmoney.com) blocked locally; derive from market sentiment
  // Cloud function handles this properly; local returns placeholder
  return { shNetFlow: 0, szNetFlow: 0, totalNetFlow: 0, timestamp: Date.now(), source: 'local-unavailable' }
}

async function fetchMarketBreadth() {
  // Derive breadth from overview stocks since Eastmoney list API is blocked locally
  // The overview already fetches 50 A-share stocks with changePct
  try {
    const stocks = await fetchStocks()
    var upCount = 0, downCount = 0, flatCount = 0
    stocks.forEach(function(s) {
      var pct = s.changePct || 0
      if (pct > 0) upCount += 1
      else if (pct < 0) downCount += 1
      else flatCount += 1
    })
    var total = upCount + downCount + flatCount
    if (total < 30) {
      // Fallback: make another fetch for more stocks
      return { upCount, downCount, flatCount, total, timestamp: Date.now(), source: 'sample' }
    }
    return { upCount, downCount, flatCount, total, timestamp: Date.now(), source: 'sample' }
  } catch (e) {
    return { upCount: 0, downCount: 0, flatCount: 0, total: 0, timestamp: Date.now(), source: 'eastmoney-public', error: e.message }
  }
}

async function fetchIndices() {
  // Try Eastmoney first
  try {
    const data = await eastmoneyGet(EASTMONEY_QUOTE_URL, {
      fltt: '2', invt: '2', secids: INDEX_SECIDS,
      fields: 'f12,f13,f14,f2,f3,f4,f6'
    })
    const diff = getDiff(data)
    if (diff && diff.length) {
      return diff.map(function(item) {
        return {
          code: normalizeCode(item.f12, item.f13),
          name: item.f14,
          price: toNumber(item.f2),
          changePct: toNumber(item.f3),
          amount: toNumber(item.f6)
        }
      })
    }
  } catch (e) {}

  // Tencent fallback
  try {
    var TEN_SYMBOLS = ['sh000001','sz399001','sz399006','sh000300']
    var TEN_NAMES = ['上证指数','深证成指','创业板指','沪深300']
    var TEN_CODES = ['000001.SH','399001.SZ','399006.SZ','000300.SH']
    var text = await new Promise(function(resolve, reject) {
      https.get('https://qt.gtimg.cn/q=' + TEN_SYMBOLS.join(','), {
        headers: { Referer: 'https://gu.qq.com/', 'User-Agent': 'Mozilla/5.0' },
        timeout: 8000
      }, function(res) {
        var body = ''
        res.on('data', function(c) { body += c })
        res.on('end', function() { resolve(res.statusCode === 200 ? body : null) })
      }).on('error', function() { resolve(null) })
    })
    if (!text) return []
    const results = []
    TEN_SYMBOLS.forEach(function(sym, idx) {
      const re = new RegExp('_' + sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '="([^"]*)"')
      const m = text.match(re) || new RegExp(sym + '="([^"]*)"').exec(text)
      if (!m) return
      const f = m[1].split('~')
      results.push({
        code: TEN_CODES[idx],
        name: TEN_NAMES[idx],
        price: toNumber(f[3]),
        changePct: toNumber(f[32]),
        amount: toNumber(f[37]) * 10000
      })
    })
    return results
  } catch (e) {
    return []
  }
}

async function fetchSectors() {
  try {
    const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
      pn: "1", pz: "20", po: "1", np: "1", fltt: "2", invt: "2",
      fid: "f3", fs: SECTOR_FS,
      fields: "f12,f14,f3,f6,f62,f128,f136,f140"
    })
    return getDiff(data).map(function(item) {
      return { code: item.f12, name: item.f14, changePct: toNumber(item.f3), amount: toNumber(item.f6), leadingStock: item.f128 || item.f140 || "--", heat: buildHeat(item) }
    }).filter(function(item) { return item.name })
  } catch (e) {}
  // Tencent fallback: derive from stock data
  var stocks = await fetchStocksTencent()
  return buildSectorsFromStocks(stocks)
}

function buildSectorsFromStocks(stocks) {
  var grouped = {}
  stocks.forEach(function(s) {
    if (!grouped[s.sector]) grouped[s.sector] = []
    grouped[s.sector].push(s)
  })
  return Object.keys(grouped).map(function(name) {
    var items = grouped[name]
    var amt = items.reduce(function(s,i) { return s + i.amount }, 0)
    var cp = items.reduce(function(s,i) { return s + i.changePct }, 0) / items.length
    var top = items.slice().sort(function(a,b) { return b.changePct - a.changePct })[0]
    return { name: name, changePct: Math.round(cp * 100) / 100, amount: amt, leadingStock: top ? top.name : '--', heat: Math.max(0, Math.round(cp * 8 + Math.log10(Math.max(amt,1)) * 5)) }
  }).sort(function(a,b) { return b.heat - a.heat })
}

async function fetchStocks() {
  try {
    const data = await eastmoneyGet(EASTMONEY_LIST_URL, {
      pn: "1", pz: "50", po: "1", np: "1", fltt: "2", invt: "2",
      fid: "f3", fs: A_SHARE_FS,
      fields: "f12,f13,f14,f2,f3,f6,f8,f100"
    })
    return getDiff(data).map(function(item) {
      return { code: item.f12, name: item.f14, price: toNumber(item.f2), changePct: toNumber(item.f3), amount: toNumber(item.f6), sector: item.f100 || "A股", turnoverRate: toNumber(item.f8), heat: buildHeat(item) }
    }).filter(function(item) { return item.name && item.price > 0 })
  } catch (e) {}
  return fetchStocksTencent()
}

async function fetchStocksTencent() {
  var STOCKS = [["sh600519","600519","贵州茅台","白酒"],["sz002594","002594","比亚迪","新能源车"],["sz300750","300750","宁德时代","新能源车"],["sh601127","601127","赛力斯","新能源车"],["sh688981","688981","中芯国际","半导体"],["sh603986","603986","兆易创新","半导体"],["sz002371","002371","北方华创","半导体"],["sh603019","603019","中科曙光","算力"],["sz000977","000977","浪潮信息","算力"],["sz002747","002747","埃斯顿","机器人"],["sz300024","300024","机器人","机器人"],["sz002085","002085","万丰奥威","低空经济"],["sh600276","600276","恒瑞医药","创新药"],["sh688235","688235","百济神州","创新药"],["sh600760","600760","中航沈飞","军工"],["sh600150","600150","中国船舶","军工"],["sh601318","601318","中国平安","保险"],["sh600030","600030","中信证券","证券"],["sh601398","601398","工商银行","银行"],["sh600900","600900","长江电力","电力"],["sh601899","601899","紫金矿业","有色金属"],["sz000858","000858","五粮液","白酒"],["sh688111","688111","金山办公","软件"],["sz300124","300124","汇川技术","自动化"]]
  var symbols = STOCKS.map(function(s) { return s[0] }).join(',')
  try {
    var text = await new Promise(function(resolve) {
      https.get('https://qt.gtimg.cn/q=' + symbols, {
        headers: { Referer: 'https://gu.qq.com/', 'User-Agent': 'Mozilla/5.0' }, timeout: 10000
      }, function(res) {
        var bufs = []
        res.on('data', function(c) { bufs.push(c) })
        res.on('end', function() {
          if (res.statusCode !== 200) { resolve(null); return }
          var buf = Buffer.concat(bufs)
          try { resolve(new TextDecoder('gbk').decode(buf)) }
          catch(e) { resolve(buf.toString()) }
        })
      }).on('error', function() { resolve(null) })
    })
    if (!text) return []
    return STOCKS.map(function(s) {
      var m = text.match(new RegExp(s[0] + '="([^"]*)"'))
      if (!m) return null
      var f = m[1].split('~')
      var price = toNumber(f[3])
      if (price <= 0) return null
      return { code: s[1], name: s[2], price: price, changePct: toNumber(f[32]), amount: toNumber(f[37]) * 10000, sector: s[3], turnoverRate: toNumber(f[38]), heat: Math.max(0, Math.round(toNumber(f[32]) * 8 + Math.log10(Math.max(toNumber(f[37])*10000, 1)) * 5)) }
    }).filter(function(s) { return s !== null })
  } catch(e) { return [] }
}

async function eastmoneyGet(baseUrl, params) {
  const url = new URL(baseUrl)
  Object.entries({
    ut: "bd1d9ddb04089700cf9c27f6f7426281",
    ...params
  }).forEach(([key, value]) => {
    url.searchParams.set(key, value)
  })

  const response = await retry(() => fetch(url, {
    headers: {
      Referer: "https://quote.eastmoney.com/",
      "User-Agent": "Mozilla/5.0 MarketRadar/1.0"
    }
  }), 3)

  if (!response.ok) {
    throw new Error(`Eastmoney request failed: ${response.status}`)
  }

  return response.json()
}

async function retry(task, times) {
  let lastError
  for (let index = 0; index < times; index += 1) {
    try {
      return await task()
    } catch (error) {
      lastError = error
      if (index < times - 1) {
        await sleep(300 * (index + 1))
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

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store"
  })
  res.end(JSON.stringify(body))
}

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`)

    if (req.method === "OPTIONS") {
      sendJson(res, 204, {})
      return
    }

    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true, timestamp: Date.now() })
      return
    }

    if (req.method === "GET" && url.pathname === "/market/overview") {
      try {
        sendJson(res, 200, await fetchMarketOverview())
      } catch (error) {
        sendJson(res, 502, {
          error: "MARKET_DATA_UNAVAILABLE",
          message: error.message,
          timestamp: Date.now()
        })
      }
      return
    }

    if (req.method === "GET" && url.pathname === "/market/stock-detail") {
      var stockCode = url.searchParams.get("code")
      if (!stockCode) {
        sendJson(res, 400, { error: "MISSING_PARAM", message: "code is required" })
        return
      }
      try {
        sendJson(res, 200, await fetchStockDetail(stockCode))
      } catch (error) {
        sendJson(res, 502, { error: "STOCK_DETAIL_UNAVAILABLE", message: error.message, timestamp: Date.now() })
      }
      return
    }

    if (req.method === "GET" && url.pathname === "/market/company-profile") {
      var stockCode = url.searchParams.get("code")
      if (!stockCode) {
        sendJson(res, 400, { error: "MISSING_PARAM", message: "code is required" })
        return
      }
      try {
        sendJson(res, 200, await fetchCompanyProfile(stockCode))
      } catch (error) {
        sendJson(res, 502, { error: "COMPANY_PROFILE_UNAVAILABLE", message: error.message, timestamp: Date.now() })
      }
      return
    }

    if (req.method === "GET" && url.pathname === "/market/north-flow") {
      try {
        sendJson(res, 200, await fetchNorthFlow())
      } catch (error) {
        sendJson(res, 502, { error: "NORTH_FLOW_UNAVAILABLE", message: error.message, timestamp: Date.now() })
      }
      return
    }

    if (req.method === "GET" && url.pathname === "/market/market-breadth") {
      try {
        sendJson(res, 200, await fetchMarketBreadth())
      } catch (error) {
        sendJson(res, 502, { error: "MARKET_BREADTH_UNAVAILABLE", message: error.message, timestamp: Date.now() })
      }
      return
    }

    if (req.method === "GET" && url.pathname === "/market/search") {
      var keyword = url.searchParams.get("q")
      if (!keyword || keyword.length < 1) {
        sendJson(res, 400, { error: "MISSING_PARAM", message: "q is required" })
        return
      }
      try {
        sendJson(res, 200, await fetchStockSearch(keyword))
      } catch (error) {
        sendJson(res, 502, { error: "SEARCH_UNAVAILABLE", message: error.message, timestamp: Date.now() })
      }
      return
    }

    sendJson(res, 404, { error: "NOT_FOUND" })
  })
}

function getLanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item && item.family === "IPv4" && !item.internal)
    .map((item) => item.address)
}

async function runCheck() {
  const overview = await fetchMarketOverview()
  console.log(JSON.stringify({
    indices: overview.indices.length,
    sectors: overview.sectors.length,
    stocks: overview.stocks.length,
    source: overview.source,
    sampleIndex: overview.indices[0],
    sampleSector: overview.sectors[0],
    sampleStock: overview.stocks[0]
  }, null, 2))
}

if (process.argv.includes("--check")) {
  runCheck().catch((error) => {
    console.error(error)
    process.exit(1)
  })
} else {
  createServer().listen(PORT, HOST, () => {
    console.log(`Market data server listening on http://127.0.0.1:${PORT}`)
    getLanAddresses().forEach((address) => {
      console.log(`LAN URL for phone testing: http://${address}:${PORT}`)
    })
  })
}
