"use client";

import dynamic from "next/dynamic";
import { CrescentSpinner } from "@/components/crescent-spinner";

const CanvasEditor = dynamic(
  () => import("@canvas/editor-entry").then((mod) => mod.CanvasEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-screen items-center justify-center bg-black">
        <CrescentSpinner size={32} label="正在打开画布" />
      </div>
    ),
  },
);

export default function CanvasPage() {
  return <CanvasEditor />;
}
