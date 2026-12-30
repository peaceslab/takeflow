# React 19

```tsx
import { TakeFlow } from "@takeflow/react";
export default function App() { return <TakeFlow />; }
```

根组件填充父容器，默认最小高度 320px。建议给父容器确定高度。样式自动注入，可选导入 @takeflow/react/styles.css。组件不会修改页面标题。编辑器需要已存在的项目 ID。

```tsx
import { useState } from "react";
import { TakeFlowProvider, CanvasEditor, CanvasLibrary } from "@takeflow/react";
export default function Boards(){
 const [id,setId]=useState<string>();
 return <TakeFlowProvider config={{workspaceId:"demo"}}>
   {id ? <CanvasEditor projectId={id} onBack={()=>setId(undefined)}/>
       : <CanvasLibrary onOpenProject={setId}/>}
 </TakeFlowProvider>;
}
```

单独使用任意分支即可。不同实例各自维护焦点、历史与选区。适配器在实例初始化时绑定，换适配器请用不同 key 重建。主题和品牌可直接改 props。


仅需列表或编辑器时可分别使用 @takeflow/react/library 和 @takeflow/react/editor 的同名导出。
