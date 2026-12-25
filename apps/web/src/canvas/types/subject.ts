export const SUBJECT_CATEGORIES = [
  "character",
  "scene",
  "prop",
  "style",
  "product",
  "video",
  "audio",
  "other",
] as const;

export type SubjectCategory = (typeof SUBJECT_CATEGORIES)[number];

export const SUBJECT_NAME_MAX = 20;
export const SUBJECT_IMAGE_MAX = 4;

export type SubjectImage = {
  id: string;
  url: string;
  fileName: string;
};

export type SubjectAudio = {
  url: string;
  fileName: string;
};

export type SubjectVideo = {
  url: string;
  fileName: string;
};

export type SubjectAsset = {
  id: string;
  name: string;
  category: SubjectCategory;
  images: SubjectImage[];
  audio: SubjectAudio | null;
  video: SubjectVideo | null;
  description: string;
  created_at: string;
  updated_at: string;
};

export type SubjectInput = {
  name: string;
  category: SubjectCategory;
  images: SubjectImage[];
  audio?: SubjectAudio | null;
  video?: SubjectVideo | null;
  description?: string;
};

export function isSubjectCategory(value: unknown): value is SubjectCategory {
  return typeof value === "string" && (SUBJECT_CATEGORIES as readonly string[]).includes(value);
}
