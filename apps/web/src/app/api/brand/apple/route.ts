import { brandImage } from "@/lib/brand-image";

export const dynamic = "force-static";

export function GET() {
  return brandImage("icon", 180);
}
