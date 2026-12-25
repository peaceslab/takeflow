import { useQuery } from "@tanstack/react-query";
import { getSlashCommands } from "@canvas/lib/api/slashCommands";

export function useSlashCommands(
  enabled = true,
  scene: "image" | "text" | "video" = "image",
) {
  return useQuery({
    queryKey: ["slash-commands", scene],
    queryFn: () => getSlashCommands(scene),
    enabled,
    staleTime: 10 * 60_000,
  });
}
