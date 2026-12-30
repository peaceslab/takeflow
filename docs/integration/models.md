# 模型与任务

models.list 返回 ModelDescriptor 数组。providerId 与 id 联合标识模型。enabled=false 隐藏。渠道改变通过 subscribe 通知重查，宿主可在 list 过滤当前渠道。JSON Schema 子集为单层 object、properties、required、string、number、integer、boolean、enum、default、minimum、maximum。dependsOn 是按字段相等判断的扩展。界面使用参数描述渲染。capabilities.maxReferences 限制引用数量，stream 控制流式提交。其余能力由宿主映射成参数并在提交时验证。

generation.submit 接受标准请求及 AbortSignal。可同步完成或返回 queued、running，由 getTask 查询，subscribe 可推送快照。stream 返回累计 GenerationTask 快照。终态为 succeeded、failed、cancelled。网络中断只重查。默认超时十分钟，按查询继续。取消必须由宿主回报终态。存储故障、无回执和明确失败要分开处理，不要对未知状态再次扣费。示例见[模拟渠道](../../examples/custom-platform/host.js)。

