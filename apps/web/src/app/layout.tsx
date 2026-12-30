import type { Metadata } from "next";
import "./globals.css";
import { StorageNotice } from "@/components/storage-notice";

export const metadata: Metadata = {
  title: "TakeFlow",
  description: "本地 AI 工作站。自备渠道和密钥，在浏览器里对话、生图、生视频、做节点画布。",
  applicationName: "TakeFlow",
  icons: {
    icon: { url: "/takeflow-icon.svg", type: "image/svg+xml", sizes: "any" },
    apple: { url: "/api/brand/apple", type: "image/png", sizes: "180x180" },
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="zh-CN"
      className="dark h-full antialiased"
    >
      <body className="h-full overflow-hidden bg-black text-zinc-100">
        {children}
        <StorageNotice />
      </body>
    </html>
  );
}
