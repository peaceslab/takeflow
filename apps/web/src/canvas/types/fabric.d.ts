declare module "fabric" {
  interface FabricObjectOptions {
    [key: string]: unknown;
  }

  class FabricCanvas {
    constructor(element: HTMLCanvasElement, options?: FabricObjectOptions);
    add(...objects: FabricObject[]): void;
    remove(...objects: FabricObject[]): void;
    renderAll(): void;
    getObjects(): FabricObject[];
    getPointer(e: MouseEvent | TouchEvent): { x: number; y: number };
    setDimensions(options: { width: number; height: number }): void;
    toDataURL(options?: { format?: string; quality?: number; multiplier?: number }): string;
    dispose(): void;
    upperCanvasEl?: HTMLElement;
    backgroundImage?: FabricImage;
  }

  class FabricObject {
    set(options: FabricObjectOptions): void;
    width?: number;
    height?: number;
  }

  class FabricPath extends FabricObject {
    constructor(path: string, options?: FabricObjectOptions);
  }

  class FabricRect extends FabricObject {
    constructor(options?: FabricObjectOptions);
  }

  class FabricCircle extends FabricObject {
    constructor(options?: FabricObjectOptions);
  }

  class FabricImage extends FabricObject {
    static fromURL(url: string, options?: FabricObjectOptions): Promise<FabricImage>;
    scaleToWidth(width: number): void;
    scaleToHeight(height: number): void;
    selectable?: boolean;
    evented?: boolean;
  }

  interface FabricNamespace {
    Canvas: typeof FabricCanvas;
    Path: typeof FabricPath;
    Rect: typeof FabricRect;
    Circle: typeof FabricCircle;
    Image: typeof FabricImage;
  }

  const fabric: FabricNamespace;
  export default fabric;
  export { FabricCanvas as Canvas, FabricPath as Path, FabricRect as Rect, FabricCircle as Circle, FabricImage as Image };
}

