# Vue 3

加载[独立脚本](web-component.md)，在 Vite Vue 插件 compilerOptions.isCustomElement 中识别 takeflow- 前缀。也可完全用 DOM API，避免 Vue 解析自定义标签。

```vue
<script setup>
import {ref,onMounted,onUnmounted} from "vue"
const mount=ref(null)
function show(id){
 const el=document.createElement(id?"takeflow-editor":"takeflow-library")
 el.config={workspaceId:"vue"}
 if(id) el.setAttribute("project-id",id)
 el.addEventListener("open",e=>show(e.detail))
 el.addEventListener("back",()=>show())
 mount.value.replaceChildren(el)
}
onMounted(()=>show())
onUnmounted(()=>mount.value?.replaceChildren())
</script>
<template><div ref="mount" style="height:640px"></div></template>
```

