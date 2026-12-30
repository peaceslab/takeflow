# 可信节点

```tsx
import {TakeFlow,type NodeExtension} from "@takeflow/react";
const counter:NodeExtension={
 type:"demo:counter",version:"1.0.0",title:"计数",inputs:["in"],outputs:["out"],
 validate:d=>d.count===undefined||typeof d.count==="number",
 component:({data})=><strong>{String(data.count??0)}</strong>,
 execute:async d=>({count:Number(d.count??0)+1})
};
export default function App(){return <TakeFlow config={{extensions:[counter]}}/>}
```

用命名空间和唯一 type 注册。setup 返回清理函数，panel 渲染附加设置，migrate 转换旧版本数据，执行后写回新版本。移除配置卸载。快捷键用 shortcuts，工具栏和菜单走 slots。组件异常由节点边界处理。插件与宿主共享执行权限，只加载可信本地代码。


requires 声明依赖的适配器键，缺少时隐藏该节点的添加按钮。formats 接收 name、accept（带点的文件扩展名）、decode(text) 与 encode(doc)。解码结果按标准文档重新校验，导入时创建副本。
