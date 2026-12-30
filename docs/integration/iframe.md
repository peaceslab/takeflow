# iframe

Studio 提供 /embed、/embed/library 和 /embed/editor/项目ID。默认同源。跨源需在 Studio 服务端配置 TAKEFLOW_EMBED_ORIGINS 为逗号分隔的完整可信源，包含协议和端口。每个列出的源均可请求全部能力，共用 iframe 站点的 embed 工作区。多租户请独立部署或自行挂载 serveFrame 并限制 allowed。不要直接把本地工作站暴露到公网。

```ts
import {connectFrame} from "@takeflow/react/embed";
const frame=document.createElement("iframe");
frame.src="/embed";
frame.style.cssText="width:100%;height:640px";
document.body.append(frame);
const bridge=connectFrame(frame,location.origin);
const off=bridge.on((name)=>{if(name==="project:opened")console.info("画布已打开")});
await bridge.init(["open","save","selection","theme"]);
await bridge.call("theme",{library:"light",editor:"dark"});
// 离开页面时调用 off() 和 bridge.destroy()
```

协议 takeflow/1。双方检查源及窗口。请求与响应共享 id，type 为 request、response 或 event，错误返回 error.code。init 协商能力，默认 8 秒超时，仅握手自动重发。open 接受 ID，save、selection、export 传 undefined，import 传 JSON 字符串返回新 ID，insert 传已有资产记录，task 传节点 ID，brand 和 theme 接受扁平配置。内置页面没有外部生成渠道。不要在 URL 或消息里传令牌。

