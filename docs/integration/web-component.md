# Web Component

把公开导出 @takeflow/react/elements.js 对应的独立构建文件放在宿主静态目录。它自带 React，React 宿主优先直接使用组件。保留许可文件。

```html
<script src="/elements.js"></script>
<div id="root" style="height:600px"></div>
<script>
const root=document.getElementById("root");
function show(id){
 const view=document.createElement(id?"takeflow-editor":"takeflow-library");
 view.config={brand:{name:"Prism"}};
 if(id)view.setAttribute("project-id",id);
 view.addEventListener("open",e=>show(e.detail));
 view.addEventListener("back",()=>show());
 root.replaceChildren(view);
}
show();
</script>
```

开放 Shadow DOM。属性 config 可带 adapters。事件 ready、open、back 和[变更事件](events.md)通过 CustomEvent.detail 传值。更换 project-id 会重建详情。移除元素自动卸载，也可调用 destroy()。不要用 HTML 属性传密钥。

