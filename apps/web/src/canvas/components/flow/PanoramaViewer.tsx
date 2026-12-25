"use client";

import { useTranslations } from "next-intl";

import { useEffect, useRef, useImperativeHandle, forwardRef } from "react";

interface PanoramaViewerProps {
  /** 全景图 URL，任意宽高比均可 */
  src: string;
  /** FOV 变化时回调（供父组件同步滑块位置） */
  onFovChange?: (fov: number) => void;
  className?: string;
}

/** 通过 ref 暴露给父组件的方法 */
export interface PanoramaViewerRef {
  /** 截取当前可视视角为 Blob，失败返回 null */
  takeScreenshot: () => Promise<Blob | null>;
  /** 设置摄像机 FOV（供缩放滑块调用） */
  setFov: (fov: number) => void;
  /** 以当前镜头朝向为基准，水平旋转 4 次（0/90/180/270°），保持当前俯仰角，截取 4 张面图 */
  captureFourFaces: () => Promise<{ name: string; blob: Blob }[]>;
}

/** FOV 常量，供父组件滑块使用 */
export const PANORAMA_FOV_MIN = 20;
export const PANORAMA_FOV_MAX = 100;
export const PANORAMA_FOV_INITIAL = 65;

export const PanoramaViewer = forwardRef<PanoramaViewerRef, PanoramaViewerProps>(
  function PanoramaViewer({ src, onFovChange, className = "w-full h-full" }, ref) {
  const t = useTranslations("flow");
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const threeRef = useRef<any>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cameraRef = useRef<any>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rendererRef = useRef<any>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sceneRef = useRef<any>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const controlsRef = useRef<any>(null);
    /** 截图期间为 true，暂停动画循环避免用户看到中间帧 */
    const isCapturingRef = useRef(false);
    const onFovChangeRef = useRef(onFovChange);
    onFovChangeRef.current = onFovChange;

    useImperativeHandle(ref, () => ({
      takeScreenshot: () => {
        return new Promise<Blob | null>((resolve) => {
          const canvas = canvasRef.current;
          if (!canvas) return resolve(null);
          requestAnimationFrame(() => {
            canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.92);
          });
        });
      },
      setFov: (fov: number) => {
        const camera = cameraRef.current;
        if (!camera) return;
        camera.fov = Math.min(PANORAMA_FOV_MAX, Math.max(PANORAMA_FOV_MIN, fov));
        camera.updateProjectionMatrix();
      },
      captureFourFaces: async () => {
        const camera = cameraRef.current;
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const controls = controlsRef.current;
        const canvas = canvasRef.current;
        if (!camera || !renderer || !scene || !controls || !canvas) return [];

        const THREE = await import("three");

        // 保存当前状态
        const savedFov = camera.fov;
        const savedQuaternion = camera.quaternion.clone();

        // 读取当前摄像机姿态（YXZ 顺序：y=偏航/水平，x=俯仰/垂直）
        const euler = new THREE.Euler();
        euler.setFromQuaternion(camera.quaternion, "YXZ");
        const currentYaw = euler.y;
        const currentPitch = euler.x;

        // 冻结动画循环（防止用户看到中间帧导致画面跳动）
        isCapturingRef.current = true;
        controls.enabled = false;
        camera.fov = 90; // 每面用 90° FOV，4 面刚好覆盖完整 360°
        camera.updateProjectionMatrix();

        const faceNames = [t("pano.front"), t("pano.right"), t("pano.back"), t("pano.left")];
        const results: { name: string; blob: Blob }[] = [];

        try {
          for (let i = 0; i < 4; i++) {
            // 球体用了 scale(-1,1,1) 翻转 + rotateSpeed=-0.5 补偿，
            // 编程旋转时需用减法（负方向）才与用户视角一致
            const faceEuler = new THREE.Euler(
              currentPitch,                          // 保持当前俯仰角
              currentYaw - (i * Math.PI) / 2,        // 每次向右转 90°（负方向）
              0,
              "YXZ",
            );
            camera.quaternion.setFromEuler(faceEuler);
            renderer.render(scene, camera);

            const blob = await new Promise<Blob | null>((resolve) => {
              canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92);
            });
            if (blob) results.push({ name: faceNames[i], blob });
          }
        } finally {
          // 恢复原始状态，并重新激活动画循环
          camera.fov = savedFov;
          camera.quaternion.copy(savedQuaternion);
          camera.updateProjectionMatrix();
          controls.enabled = true;
          isCapturingRef.current = false;
          // 主动渲染一帧以恢复正常显示
          renderer.render(scene, camera);
        }

        return results;
      },
    }));

    useEffect(() => {
      if (!containerRef.current || !canvasRef.current || !src) return;

      let destroyed = false;
      let animationId = 0;

      const init = async () => {
        try {
          const [THREE, { OrbitControls }] = await Promise.all([
            import("three"),
            import("three/examples/jsm/controls/OrbitControls.js"),
          ]);

          if (destroyed || !containerRef.current || !canvasRef.current) return;

          const container = containerRef.current;
          const canvas = canvasRef.current;
          const w = container.clientWidth || 480;
          const h = container.clientHeight || 270;

          // ── 场景 + 摄像机 ────────────────────────────────────────────
          const scene = new THREE.Scene();
          const camera = new THREE.PerspectiveCamera(PANORAMA_FOV_INITIAL, w / h, 0.1, 1000);
          camera.position.set(0, 0, 0.1);
          cameraRef.current = camera;

          // ── 渲染器 ───────────────────────────────────────────────────
          const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
          rendererRef.current = renderer;
          sceneRef.current = scene;
          renderer.setSize(w, h);
          renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

          // ── 全景球（翻转到内面）──────────────────────────────────────
          const geometry = new THREE.SphereGeometry(500, 64, 40);
          geometry.scale(-1, 1, 1);

          // ── 纹理 ─────────────────────────────────────────────────────
          const textureLoader = new THREE.TextureLoader();
          const texture = textureLoader.load(src);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.flipY = false;
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.repeat.set(1, -1);
          texture.offset.set(0, 1);
          texture.minFilter = THREE.LinearFilter;
          texture.generateMipmaps = false;

          const material = new THREE.MeshBasicMaterial({ map: texture });
          const sphere = new THREE.Mesh(geometry, material);
          scene.add(sphere);

          // ── 轨道控制器 ───────────────────────────────────────────────
          const controls = new OrbitControls(camera, canvas);
          controls.enableDamping = true;
          controls.dampingFactor = 0.05;
          controls.rotateSpeed = -0.5;
          controls.enableZoom = false; // 禁用距离缩放，改用 FOV 缩放
          controls.enablePan = false;
          controlsRef.current = controls;

          // ── FOV 缩放（滚轮 + 通知父组件同步滑块）────────────────────
          // 使用 capture:true 在捕获阶段运行，早于 XYFlow d3-zoom 的冒泡监听器
          const handleWheel = (e: WheelEvent) => {
            e.preventDefault();              // 阻止浏览器默认滚动
            e.stopImmediatePropagation();    // 阻止同元素其他 listener + 阻止冒泡，彻底隔绝 d3-zoom
            const delta = e.deltaY * 0.05;
            camera.fov = Math.min(PANORAMA_FOV_MAX, Math.max(PANORAMA_FOV_MIN, camera.fov + delta));
            camera.updateProjectionMatrix();
            onFovChangeRef.current?.(camera.fov);
          };
          // capture:true = 捕获阶段触发，比 d3-zoom 的冒泡阶段 listener 更早执行
          canvas.addEventListener("wheel", handleWheel, { passive: false, capture: true });

          // ── 动画循环 ─────────────────────────────────────────────────
          const animate = () => {
            if (destroyed) return;
            animationId = requestAnimationFrame(animate);
            // 截图期间暂停渲染，避免用户看到摄像机中间态
            if (!isCapturingRef.current) {
              controls.update();
              renderer.render(scene, camera);
            }
          };
          animate();

          // ── 响应容器尺寸变化 ──────────────────────────────────────────
          const resizeObserver = new ResizeObserver(() => {
            if (destroyed || !container) return;
            const nw = container.clientWidth;
            const nh = container.clientHeight;
            if (!nw || !nh) return;
            camera.aspect = nw / nh;
            camera.updateProjectionMatrix();
            renderer.setSize(nw, nh);
          });
          resizeObserver.observe(container);

          // ── 清理 ─────────────────────────────────────────────────────
          threeRef.current = () => {
            cancelAnimationFrame(animationId);
            resizeObserver.disconnect();
            canvas.removeEventListener("wheel", handleWheel, { capture: true });
            controls.dispose();
            geometry.dispose();
            material.dispose();
            texture.dispose();
            renderer.dispose();
            cameraRef.current = null;
            rendererRef.current = null;
            sceneRef.current = null;
            controlsRef.current = null;
            threeRef.current = null;
          };
        } catch (err) {
          console.error("[PanoramaViewer] init failed:", err);
        }
      };

      void init();

      return () => {
        destroyed = true;
        cancelAnimationFrame(animationId);
        threeRef.current?.();
      };
    }, [src]);

    return (
      <div
        ref={containerRef}
        className={className}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => {
          e.stopPropagation();  // 阻止 React Flow 的合成 wheel 事件处理（画布缩放/平移）
          e.preventDefault();   // 阻止浏览器默认行为
        }}
      >
        <canvas
          ref={canvasRef}
          style={{ width: "100%", height: "100%", display: "block" }}
          className="prevent-zoom cursor-grab active:cursor-grabbing"
        />
      </div>
    );
  }
);
