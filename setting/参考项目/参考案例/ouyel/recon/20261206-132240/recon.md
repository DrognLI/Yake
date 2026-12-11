# 抓包定位与初步分析

- 入口：https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50
- 最终地址：https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=0&pageSize=50
- 标题：搜全站-欧冶
- 目标：queryCommodityResult（data）
- 生成时间：2026-12-06T13:23:12.030875+00:00

## 来源判断
- **[low] unknown**：浏览器层没有拿到明确来源；可能需要交互、登录，或属于原生桥/扩展
  - 触发：unknown

## 探针结果
- 存储：0 处命中 · IndexedDB 1
- 静态脚本命中：1
  - https://cdn-ng.ouyeel.com/statics/home-x/assets/querySearch-59-ZuuC3.js：0 个媒体地址

## 证据目录
- 目录：`/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/recon/20261206-132240`
- 结构化结果：`/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/recon/20261206-132240/result.json`
- 全量请求：`/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/recon/20261206-132240/traffic.jsonl`
- 正文目录：`/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/recon/20261206-132240/bodies`

> 这是采集器自动生成的初稿；最终结论由模型结合证据判断。