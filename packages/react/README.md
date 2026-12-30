# @takeflow/react

React 19 canvas SDK Alpha. Install the verified local tarball with `pnpm add ./takeflow-react.tgz`. Use `createLazyStorage` from `@takeflow/react/storage` to initialize authenticated file access once per workspace. Keep credentials on your server. The host owns AI credentials, billing and user identity. With no adapters the canvas uses browser IndexedDB, with generation disabled.

```tsx
"use client";
import { TakeFlow } from "@takeflow/react";
export default function App() {
  return <div style={{height:640}}><TakeFlow /></div>;
}
```

Use the root ESM entry for React, /core for headless editing, /adapters for HTTP and IndexedDB, /embed for iframe controls and /elements.js for autonomous custom elements. Styles are included. Keep LICENSE and dist/THIRD-PARTY.txt with redistributions.

