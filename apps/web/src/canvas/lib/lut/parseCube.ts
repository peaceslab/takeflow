export const CUBE_MIN_SIZE = 2;
export const CUBE_MAX_SIZE = 65;

export type CubeParseErrorCode =
  | "EMPTY"
  | "LUT_1D_UNSUPPORTED"
  | "MISSING_SIZE"
  | "SIZE_OUT_OF_RANGE"
  | "INVALID_NUMBER"
  | "DATA_COUNT_MISMATCH"
  | "INVALID_DOMAIN";

export class CubeParseError extends Error {
  readonly code: CubeParseErrorCode;
  readonly line?: number;

  constructor(code: CubeParseErrorCode, message: string, line?: number) {
    super(message);
    this.name = "CubeParseError";
    this.code = code;
    this.line = line;
  }
}

export interface CubeLut {
  title: string | null;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** size³ × 3，R 变化最快 */
  data: Float32Array;
}

/** 只有全大写标识符算关键字 */
const KEYWORD_LINE = /^[A-Z_][A-Z0-9_]*(\s|$)/;

function parseNumbers(parts: string[], count: number, line: number): number[] {
  const values = parts.map(Number);
  if (parts.length !== count || values.some((value) => !Number.isFinite(value))) {
    throw new CubeParseError("INVALID_NUMBER", `Invalid numbers on line ${line}`, line);
  }
  return values;
}

export function parseCube(text: string): CubeLut {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  let size: number | null = null;
  let title: string | null = null;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line || line.startsWith("#")) continue;
    const lineNo = index + 1;

    if (KEYWORD_LINE.test(line)) {
      const [keyword, ...rest] = line.split(/\s+/);
      switch (keyword) {
        case "TITLE":
          title = line.slice("TITLE".length).trim().replace(/^"|"$/g, "") || null;
          break;
        case "LUT_1D_SIZE":
          throw new CubeParseError("LUT_1D_UNSUPPORTED", "1D LUT is not supported", lineNo);
        case "LUT_3D_SIZE": {
          const value = Number(rest[0]);
          if (!Number.isInteger(value) || value < CUBE_MIN_SIZE || value > CUBE_MAX_SIZE) {
            throw new CubeParseError("SIZE_OUT_OF_RANGE", "LUT_3D_SIZE out of range", lineNo);
          }
          size = value;
          break;
        }
        case "DOMAIN_MIN":
          domainMin = parseNumbers(rest, 3, lineNo) as [number, number, number];
          break;
        case "DOMAIN_MAX":
          domainMax = parseNumbers(rest, 3, lineNo) as [number, number, number];
          break;
        case "LUT_3D_INPUT_RANGE": {
          const [min, max] = parseNumbers(rest, 2, lineNo);
          domainMin = [min, min, min];
          domainMax = [max, max, max];
          break;
        }
        default:
          // .cube 关键字只能出现在数据行之前；数据中出现以字母开头的行视为坏数据
          if (values.length > 0) {
            throw new CubeParseError("INVALID_NUMBER", `Invalid numbers on line ${lineNo}`, lineNo);
          }
          break;
      }
      continue;
    }

    values.push(...parseNumbers(line.split(/\s+/), 3, lineNo));
  }

  if (size === null && values.length === 0) {
    throw new CubeParseError("EMPTY", "Empty .cube file");
  }
  if (size === null) {
    throw new CubeParseError("MISSING_SIZE", "Missing LUT_3D_SIZE");
  }
  if (values.length !== size ** 3 * 3) {
    throw new CubeParseError("DATA_COUNT_MISMATCH", `Expected ${size ** 3} rows`);
  }
  if (domainMin.some((min, axis) => !(min < domainMax[axis]))) {
    throw new CubeParseError("INVALID_DOMAIN", "DOMAIN_MIN must be less than DOMAIN_MAX");
  }

  return { title, size, domainMin, domainMax, data: Float32Array.from(values) };
}
