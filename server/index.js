const http = require("http")
const os = require("os")
const { URL } = require("url")

const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || "0.0.0.0"
const EASTMONEY_LIST_URL = "https://push2.eastmoney.com/api/qt/clist/get"
const EASTMONEY_QUOTE_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get"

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
    source: "eastmoney-public"
  }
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
