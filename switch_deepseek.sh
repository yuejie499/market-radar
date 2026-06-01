#!/bin/bash
# DeepSeek 模型切换脚本
# 用法: bash switch_deepseek.sh

CONFIG="/Users/hwx/.codex/config.toml"

CURRENT=$(grep '^model_provider = ' "$CONFIG" | sed 's/model_provider = "//;s/"//')

echo "当前模型: $CURRENT"

if [ "$CURRENT" = "deepseek-flash" ]; then
    sed -i '' 's/^model_provider = "deepseek-flash"/model_provider = "deepseek-pro"/' "$CONFIG"
    sed -i '' 's/^model = "deepseek-v4-flash"/model = "deepseek-v4-pro"/' "$CONFIG"
    echo "已切换到: DeepSeek V4 Pro"
elif [ "$CURRENT" = "deepseek-pro" ]; then
    sed -i '' 's/^model_provider = "deepseek-pro"/model_provider = "deepseek-flash"/' "$CONFIG"
    sed -i '' 's/^model = "deepseek-v4-pro"/model = "deepseek-v4-flash"/' "$CONFIG"
    echo "已切换到: DeepSeek V4 Flash"
else
    echo "当前配置无法识别，请检查 config.toml: model_provider = $CURRENT"
    exit 1
fi

echo "修改完成！重启 Codex 后生效。"
