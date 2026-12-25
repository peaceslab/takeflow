import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createSubject, deleteSubject, listSubjects, updateSubject } from "@canvas/lib/api/subjects";
import type { SubjectCategory, SubjectInput } from "@canvas/types/subject";

const SUBJECTS_KEY = "subjects";

export function useSubjects(category?: SubjectCategory) {
  return useQuery({
    queryKey: [SUBJECTS_KEY, category ?? "all"],
    queryFn: () => listSubjects(category),
    staleTime: 0,
    refetchOnMount: "always",
  });
}

export function useCreateSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createSubject,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [SUBJECTS_KEY] }),
  });
}

export function useUpdateSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: SubjectInput }) => updateSubject(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [SUBJECTS_KEY] }),
  });
}

export function useDeleteSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteSubject,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [SUBJECTS_KEY] }),
  });
}
