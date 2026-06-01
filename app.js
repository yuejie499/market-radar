App({
  onLaunch() {
    const { cloudEnvId } = this.globalData
    if (wx.cloud) {
      const cloudConfig = { traceUser: true }
      if (cloudEnvId) {
        cloudConfig.env = cloudEnvId
      }
      wx.cloud.init(cloudConfig)
    }
  },

  globalData: {
    cloudEnvId: "cloud1-d0g3frg665c75ce0e",
    cloudFunctionName: "marketOverview",
    apiBaseUrl: "",
    refreshIntervalMs: 30000
  }
})
