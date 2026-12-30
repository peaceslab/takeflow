import { Embedded } from "./embedded";
import { notFound } from "next/navigation";
export default async function Page({
  params,
}: PageProps<"/embed/[[...path]]">) {
  const { path = [] } = await params;
  if (
    path.length &&
    !(path.length === 1 && path[0] === "library") &&
    !(path.length === 2 && path[0] === "editor")
  )
    notFound();
  const origins = (process.env.TAKEFLOW_EMBED_ORIGINS ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  return <Embedded initial={path[1]} origins={origins} />;
}
