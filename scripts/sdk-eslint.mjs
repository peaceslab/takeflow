import { createRequire } from "node:module";
const require = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
export default [
  ...require("eslint-config-next/typescript"),
  { files: ["packages/models/src/**/*.ts", "packages/react/src/**/*.ts", "packages/react/src/**/*.tsx"] },
];
