# 宿主接口

全部类型从 @takeflow/react 导入。projects 负责文档及并发版本，storage 负责二进制文件，assets 管目录和授权解析，subjects 与 prompts 提供内容库。models 描述渠道和能力，generation 负责提交与查询，tasks 可覆盖查询、订阅和取消。billing.confirm 在提交前调用。permissions.can 控制界面与编辑命令。navigation 接管打开和返回。clipboard、agent、notifications、i18n 提供可选 UI 能力。auth.getAccessToken 可由宿主传给 HTTP 工厂。只启用已实现接口，参见 [Prism](../../examples/custom-platform/host.js)。

```ts
import {createHttpAdapter} from "@takeflow/react";
export const adapters=createHttpAdapter({baseUrl:"/api/takeflow"});
```

[OpenAPI 3.1](../openapi/takeflow-host.yaml) 为可选协议。示例请求

```http
POST /api/takeflow/tasks HTTP/1.1
Content-Type: application/json
Idempotency-Key: abc

{"projectId":"p","nodeId":"n","kind":"image","providerId":"studio","modelId":"poster","prompt":"湖","parameters":{},"references":[],"idempotencyKey":"abc"}
```

响应 200 和 `{"id":"t1","status":"queued"}`。随后 GET /tasks?key=abc&provider=studio&id=t1 。提交回执丢失时 id 缺省。以租户、渠道、幂等键唯一约束原子登记，同键不同参数拒绝。404 缺失，401 会话过期，403 无权限，409/412 版本冲突，429 限流，5xx 服务异常。错误体含 code、message。客户端只显示状态码或 CONFLICT。PUT /projects/{id} 携带 If-Match 的引号数字，创建用 "0"，返回递增整数。素材上传用 multipart/form-data 的 file 字段，服务端校验内容、大小、租户和权限。集合列表接受 search、kind、limit、cursor，返回 items 和可选下一页 cursor。v1 新字段保持可选，破坏性变更使用新 baseUrl。

