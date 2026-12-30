# Next.js App Router

[完整页面](../../examples/nextjs-integration/app/[[...path]]/page.jsx) 与 Prism 共享[宿主实现](../../examples/custom-platform/host.js)。在 app/boards/[[...path]]/page.tsx 也可以直接使用

```tsx
"use client";
import {useParams,useRouter} from "next/navigation";
import {CanvasLibrary,CanvasEditor} from "@takeflow/react";
export default function Page(){
 const router=useRouter();
 const id=useParams<{path?:string[]}>().path?.[0];
 return <div style={{height:680}}>{id
  ? <CanvasEditor projectId={id} onBack={()=>router.push("/boards")}/>
  : <CanvasLibrary onOpenProject={id=>router.push("/boards/"+encodeURIComponent(id))}/>}</div>;
}
```

宿主服务使用 Route Handler 时，保留凭证在服务端。客户端不要导入任何服务器模块。

