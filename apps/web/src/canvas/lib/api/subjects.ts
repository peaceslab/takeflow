import { $delete, $get, $post, $put } from "./fetch";
import type { SubjectAsset, SubjectCategory, SubjectInput } from "@canvas/types/subject";

export async function listSubjects(category?: SubjectCategory): Promise<SubjectAsset[]> {
  return $get("/subjects", { params: { category } });
}

export async function getSubject(id: string): Promise<SubjectAsset> {
  return $get(`/subjects/${id}`);
}

export async function createSubject(input: SubjectInput): Promise<SubjectAsset> {
  return $post("/subjects", input);
}

export async function updateSubject(id: string, input: SubjectInput): Promise<SubjectAsset> {
  return $put(`/subjects/${id}`, input);
}

export async function deleteSubject(id: string): Promise<void> {
  return $delete(`/subjects/${id}`);
}
