const indexSeeds = [
  { code: "000001.SH", name: "上证指数", base: 3125.42 },
  { code: "399001.SZ", name: "深证成指", base: 9860.18 },
  { code: "399006.SZ", name: "创业板指", base: 1928.76 },
  { code: "000300.SH", name: "沪深300", base: 3652.31 }
]

const sectorSeeds = [
  ["半导体", "中芯国际"],
  ["机器人", "埃斯顿"],
  ["算力", "中科曙光"],
  ["低空经济", "万丰奥威"],
  ["创新药", "恒瑞医药"],
  ["新能源车", "比亚迪"],
  ["军工", "中航沈飞"],
  ["白酒", "贵州茅台"]
]

const stockSeeds = [
  ["603986", "兆易创新", "半导体", 86.24],
  ["002747", "埃斯顿", "机器人", 19.62],
  ["603019", "中科曙光", "算力", 45.33],
  ["002085", "万丰奥威", "低空经济", 14.48],
  ["600276", "恒瑞医药", "创新药", 42.67],
  ["002594", "比亚迪", "新能源车", 236.51],
  ["600760", "中航沈飞", "军工", 39.18],
  ["600519", "贵州茅台", "白酒", 1688.8],
  ["300750", "宁德时代", "新能源车", 196.35],
  ["688981", "中芯国际", "半导体", 51.92]
]

function randomBetween(min, max) {
  return min + Math.random() * (max - min)
}

function round(value, digits = 2) {
  const base = Math.pow(10, digits)
  return Math.round(value * base) / base
}

function buildMockMarket() {
  const indices = indexSeeds.map((item) => {
    const changePct = round(randomBetween(-1.2, 1.6))
    return {
      code: item.code,
      name: item.name,
      price: round(item.base * (1 + changePct / 100)),
      changePct,
      amount: Math.round(randomBetween(2800, 6800)) * 100000000
    }
  })

  const sectors = sectorSeeds.map(([name, leadingStock]) => ({
    name,
    leadingStock,
    changePct: round(randomBetween(-1.5, 5.8)),
    amount: Math.round(randomBetween(120, 980)) * 100000000,
    heat: Math.round(randomBetween(55, 98))
  }))

  const stocks = stockSeeds.map(([code, name, sector, base]) => {
    const changePct = round(randomBetween(-3.8, 9.8))
    return {
      code,
      name,
      sector,
      price: round(base * (1 + changePct / 100)),
      changePct,
      amount: Math.round(randomBetween(8, 180)) * 100000000
    }
  })

  return {
    indices,
    sectors,
    stocks,
    timestamp: Date.now(),
    source: "mock"
  }
}

module.exports = {
  buildMockMarket
}
