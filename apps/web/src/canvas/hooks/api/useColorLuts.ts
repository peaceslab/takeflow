import { useQuery } from "@tanstack/react-query";
import { getColorLutCatalog } from "@canvas/lib/api/colorLuts";

export function useColorLuts(enabled = true) {
  return useQuery({
    queryKey: ["color-luts"],
    queryFn: getColorLutCatalog,
    enabled,
    staleTime: 10 * 60_000,
  });
}
