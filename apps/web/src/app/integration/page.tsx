import Link from "next/link";
import { developerCenterUrl } from "@/lib/developer-center";

export const metadata = { title: "SDK 离线资料 · TakeFlow" };

const files = [
  ["React SDK", "/sdk/takeflow-react.tgz"],
  ["模型规格引擎", "/sdk/takeflow-models.tgz"],
  ["Web Component", "/sdk/elements.js"],
  ["AI 接入资料", "/sdk/llms-full.txt"],
  ["版本与 SHA-256 校验清单", "/sdk/manifest.json"],
  ["第三方声明", "/sdk/THIRD-PARTY.txt"],
] as const;

/** Keep old bookmarks useful offline and serve the local build's matching artifacts. */
export default function LocalKit() {
  return (
    <main className="h-dvh overflow-auto bg-zinc-950 px-6 py-16 text-zinc-100">
      <div className="mx-auto max-w-xl">
        <Link href="/" className="text-sm text-zinc-400">
          ← 返回工作站
        </Link>
        <h1 className="mt-10 text-3xl font-semibold">SDK 离线资料</h1>
        <p className="my-5 text-zinc-400">
          以下文件来自当前工作站版本。选择接入框架、复制 AI
          指令或试用画布，请前往官网。
        </p>
        <a
          href={developerCenterUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block rounded-lg bg-white px-4 py-2 text-zinc-950"
        >
          打开开发者中心 ↗
        </a>
        <ul className="mt-8 divide-y divide-white/10">
          {files.map(([label, href]) => (
            <li key={href}>
              <a
                download
                href={href}
                className="flex justify-between py-4 hover:text-blue-200"
              >
                {label}
                <span>↓</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
