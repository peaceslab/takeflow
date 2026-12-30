# 存储与私有素材

Studio 在首页与画布按需加载同一份本机配置。私有对象只保存稳定的文件标识，每次读取按当前桶配置签名。桶需允许应用来源的 GET、PUT、HEAD、Range 和签名请求头，并暴露 Content-Range、Content-Length。切换存储前请在原配置下导出备份。上传失败后保存在本地并提示，可在存储设置重试。清理前请保存并关闭其他编辑页。正在编辑的未保存内容无法通过数据库检查。

SDK 不读取 Studio 的账号、密钥或数据库。React 19 宿主可在客户端按用户与工作区创建一次适配器。使用自有鉴权文件服务，下面的 files 接口由宿主提供，GET 返回文件，PUT 保存文件。服务端校验当前会话与对象归属。

```tsx
"use client";
import { TakeFlow } from "@takeflow/react";
import { createLazyStorage } from "@takeflow/react/storage";
import { useMemo } from "react";

export default function Boards({userId, workspaceId}: {userId: string, workspaceId: string}) {
  const config = useMemo(() => {
    const storage = createLazyStorage(async () => {
      const request = async (id: string, body?: Blob) => {
        const url = "/files/" + encodeURIComponent(workspaceId) + "/" + encodeURIComponent(id);
        const response = await fetch(url, {method: body ? "PUT" : "GET", body});
        if (!response.ok) throw new Error("文件请求失败");
        return response;
      };
      return {
        async get(id) { return (await request(id)).blob(); },
        async put(id, file) { await request(id, file); }
      };
    });
    return {userId, workspaceId, adapters: {storage}};
  }, [userId, workspaceId]);
  return <TakeFlow config={config} />;
}
```

该示例的项目元数据仍在本机。多端产品请在 strictHost 下提供 projects 和 assets，通过 assets.resolve 返回 Blob 或新签发的短期地址。项目中只保存稳定 ID。服务端可从 @takeflow/react/storage 导入 createS3StorageAdapter，按租户配置 prefix 并限制桶权限。禁止将平台长期密钥打入客户端。生产环境按账号或租户切换重新创建配置，使用模拟渠道验收刷新、失效和权限拒绝。
