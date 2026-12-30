# 事件与控制

```ts
import {createTakeFlow} from "@takeflow/react";
const api=createTakeFlow();
const off=api.on("project:saved",revision=>console.info(revision));
off();
api.destroy();
```

React 使用 config.onReady 获得实例，project:opened 表示数据可用。project:saved 返回版本，node:created、node:updated、node:deleted、asset:created 返回 ID，selection:changed 返回节点 ID 数组。generation:started、generation:progress、generation:completed、generation:failed 返回节点 ID。通过 generation.get 查状态。error 返回错误码。

控制入口包括 projects、nodes.add/update/remove、dispatch、selection.get/set、assets.insert、viewport.fitView、history.undo/redo、generation.generate/resume/cancel、export、import、close 和 destroy。外部传入的 instance 由宿主释放。销毁前等待 close 完成。

