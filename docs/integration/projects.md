# 项目格式

schemaVersion=1，revision 为并发控制整数。createProject(name) 创建空文档，validateProject 失败抛错。migrateProject、importProject、exportProject 分别迁移、导入副本和导出 JSON。保留未知扩展，副本清除活动任务。JSON 不含文件本体。

```ts
import {createTakeFlow,createProject} from "@takeflow/react/core";
const api=createTakeFlow({userId:"author",workspaceId:"demo"});
const id=await api.projects.create(createProject("镜头"));
await api.projects.open(id);
api.nodes.add({prompt:"咖啡"});
await api.projects.save();
const copy=await api.projects.duplicate(id);
const all=await api.projects.list();
const row=all.find(r=>r.id===copy)!;
await api.projects.delete(copy,row.revision);
await api.close();
api.destroy();
```

350ms 防抖，写入串行化。宿主可实现 patchProject 接收顶层变化字段。冲突时保留本地草稿，导出副本再加载远端版本。不要无条件覆盖。

