# 品牌

```tsx
import {TakeFlow} from "@takeflow/react";
export default function App(){
 return <TakeFlow config={{brand:{name:"Orchid",logo:"/mark.svg",logoDark:"/night.svg",supportUrl:"/help",loading:"载入中",empty:"创建第一张画布"},slots:{headerRight:()=> <a href="/">回首页</a>}}}/>;
}
```

showBranding=false 隐藏标志区。自定义图标可用 slots.logo。页面标题、favicon 与页面导航归宿主所有。请保留 MIT 和第三方许可。

