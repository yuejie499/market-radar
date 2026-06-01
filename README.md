# 大盘雷达微信小程序

一个原生微信小程序示例，用于轮询监测 A 股主要指数、热门板块和热门个股排名。项目支持微信云函数行情服务，会从东方财富公开网页接口获取行情并转换成小程序可用的数据格式；发布后普通用户可以直接在微信里使用。

## 功能

- 沪深主要指数概览和涨跌状态
- 热门板块排名
- 热门个股排名
- 每 30 秒自动刷新，可手动刷新
- 优先调用微信云函数 `marketOverview`
- 本地开发可使用 `/market/overview` 行情聚合接口
- 云函数和本地接口都不可用时才回落到 mock 数据

## 运行

### 方式一：微信云开发，适合发布给所有用户

1. 用微信开发者工具导入当前目录。
2. 使用你的正式小程序 AppID。
3. 点击工具栏「云开发」，按提示开通云开发环境。
4. 如果微信开发者工具提示环境 ID，请把 `app.js` 里的 `cloudEnvId` 改成你的环境 ID；如果没有提示，可保持为空使用默认环境。
5. 在左侧找到 `cloudfunctions/marketOverview`，右键选择「上传并部署：云端安装依赖」。
6. 点击编译，小程序顶部数据源应显示「云端实时」。
7. 点击「上传」，到微信公众平台提交审核并发布。

### 方式二：本地开发调试

1. 安装 Node.js 18 或更高版本。
2. 双击 `start-market-server.command` 启动本地行情服务，或者在当前目录运行：

```bash
npm run server
```

3. 用微信开发者工具导入当前目录。
4. AppID 可先使用测试号或修改 `project.config.json`。
5. 在微信开发者工具中打开「详情」->「本地设置」，勾选「不校验合法域名、web-view、TLS 版本以及 HTTPS 证书」。
6. 点击编译运行。

本地行情服务地址默认是：

```text
http://127.0.0.1:8787/market/overview
```

如果要在手机微信真机调试中查看，启动脚本会打印类似下面的局域网地址：

```text
LAN URL for phone testing: http://192.168.1.23:8787
```

把 `app.js` 里的 `apiBaseUrl` 临时改成这个局域网地址，并确保手机和电脑在同一个 Wi-Fi 下。

你也可以先验证数据服务：

```bash
npm run check
```

## 接入真实数据

当前 `app.js` 默认优先使用云函数：

```js
globalData: {
  cloudEnvId: "",
  cloudFunctionName: "marketOverview",
  apiBaseUrl: "",
  refreshIntervalMs: 30000
}
```

如果只是本地调试，也可以临时把 `apiBaseUrl` 改成本地服务地址。

接口返回：

```json
{
  "indices": [
    { "code": "000001.SH", "name": "上证指数", "price": 3120.55, "changePct": 0.8, "amount": 456700000000 }
  ],
  "sectors": [
    { "name": "半导体", "changePct": 3.2, "amount": 98400000000, "leadingStock": "中芯国际", "heat": 92 }
  ],
  "stocks": [
    { "code": "600519", "name": "贵州茅台", "price": 1688.88, "changePct": 2.1, "amount": 12000000000, "sector": "白酒" }
  ]
}
```

如果你使用微信云函数，不需要额外配置 `request` 合法域名；如果改用自建 HTTPS 后端，则需要在微信公众平台配置 `request` 合法域名。

## 说明

页面展示的是行情监测和排名工具，不构成投资建议。公开网页行情接口可能存在延迟、限流、字段变动或不可用；如果你要追求交易级实时和长期稳定，需要接入有授权的数据商。
