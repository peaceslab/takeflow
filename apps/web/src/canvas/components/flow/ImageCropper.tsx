"use client";

import { useTranslations } from "next-intl";

import { useRef, useCallback, useImperativeHandle, forwardRef, useEffect } from "react";
import Cropper from "react-cropper";
// react-cropper 自带了 cropperjs 依赖，CSS 文件在 react-cropper 的 node_modules 中
// 如果直接导入 cropperjs/dist/cropper.css 失败，可以尝试从 react-cropper 的依赖中导入
import "cropperjs/dist/cropper.css";

export interface ImageCropperRef {
  rotate: (degrees: number) => void;
  rotateCounterClockwise: () => void;
  flipHorizontal: () => void;
  flipVertical: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  reset: () => void;
  getCroppedBlob: () => Promise<Blob>;
}

interface ImageCropperProps {
  /**
   * 图片 URL
   */
  imageUrl: string;
  /**
   * 固定宽高比（可选，如 16/9, 1/1 等）
   */
  aspectRatio?: number;
}

/**
 * 图片裁剪组件（嵌入式）
 * 基于 react-cropper 封装，提供图片裁剪、旋转、翻转等功能
 * 通过 ref 暴露操作方法，工具栏由外部组件提供
 */
export const ImageCropper = forwardRef<ImageCropperRef, ImageCropperProps>(
  ({ imageUrl, aspectRatio }, ref) => {
  const t = useTranslations("flow");
    const cropperRef = useRef<HTMLImageElement>(null);
    const isReadyRef = useRef(false);

    /**
     * 获取 cropper 实例
     */
    const getCropperInstance = () => {
      const imageElement = cropperRef?.current;
      // @ts-expect-error - cropperjs 的类型定义不完整
      const cropper = imageElement?.cropper;
      return cropper;
    };

    /**
     * 旋转图片
     */
    const rotate = useCallback((degrees: number) => {
      const cropper = getCropperInstance();
      if (cropper) {
        cropper.rotate(degrees);
      }
    }, []);

    /**
     * 旋转图片（逆时针）
     */
    const rotateCounterClockwise = useCallback(() => {
      rotate(-90);
    }, [rotate]);

    /**
     * 水平翻转
     */
    const flipHorizontal = useCallback(() => {
      const cropper = getCropperInstance();
      if (cropper) {
        const data = cropper.getData();
        cropper.scaleX(data.scaleX === 1 ? -1 : 1);
      }
    }, []);

    /**
     * 垂直翻转
     */
    const flipVertical = useCallback(() => {
      const cropper = getCropperInstance();
      if (cropper) {
        const data = cropper.getData();
        cropper.scaleY(data.scaleY === 1 ? -1 : 1);
      }
    }, []);

    /**
     * 放大
     */
    const zoomIn = useCallback(() => {
      const cropper = getCropperInstance();
      if (cropper) {
        cropper.zoom(0.1);
      }
    }, []);

    /**
     * 缩小
     */
    const zoomOut = useCallback(() => {
      const cropper = getCropperInstance();
      if (cropper) {
        cropper.zoom(-0.1);
      }
    }, []);

    /**
     * 重置裁剪区域
     */
    const reset = useCallback(() => {
      const cropper = getCropperInstance();
      if (cropper) {
        cropper.reset();
      }
    }, []);

    /**
     * 设置裁剪比例（内部方法）
     */
    const updateAspectRatio = useCallback(() => {
      if (!isReadyRef.current) return;
      
      const cropper = getCropperInstance();
      if (cropper && typeof cropper.setAspectRatio === 'function') {
        try {
          // 使用 cropperjs 的 setAspectRatio 方法更新比例
          // 当 aspectRatio 为 undefined 时，设置为 NaN 表示无限制（自由比例）
          cropper.setAspectRatio(aspectRatio ?? NaN);
          
          // 如果设置了比例，调整裁剪框到最大可用区域（相当于 autoCropArea = 1）
          if (aspectRatio !== undefined) {
            // 保存 aspectRatio 的值，避免在异步回调中闭包问题
            const ratio: number = aspectRatio;
            
            // 先计算好裁剪框位置，然后一次性设置，减少闪烁
            // 使用 requestAnimationFrame 确保在浏览器完成渲染后再调整
            requestAnimationFrame(() => {
              const cropperInstance = getCropperInstance();
              if (!cropperInstance) return;
              
              try {
                // 获取容器和图片数据
                const containerData = cropperInstance.getContainerData();
                const imageData = cropperInstance.getImageData();
                
                // 计算在容器和图片范围内能容纳的最大裁剪框尺寸（保持宽高比）
                let cropWidth: number;
                let cropHeight: number;
                
                // 先按容器尺寸计算
                const containerAspectRatio = containerData.width / containerData.height;
                
                if (ratio > containerAspectRatio) {
                  // 裁剪框比容器更宽，以容器宽度为准
                  cropWidth = containerData.width;
                  cropHeight = cropWidth / ratio;
                } else {
                  // 裁剪框比容器更高，以容器高度为准
                  cropHeight = containerData.height;
                  cropWidth = cropHeight * ratio;
                }
                
                // 再检查是否超出图片范围，如果超出则按图片范围调整
                if (cropWidth > imageData.width) {
                  cropWidth = imageData.width;
                  cropHeight = cropWidth / ratio;
                }
                if (cropHeight > imageData.height) {
                  cropHeight = imageData.height;
                  cropWidth = cropHeight * ratio;
                }
                
                // 计算居中位置（相对于容器）
                const left = (containerData.width - cropWidth) / 2;
                const top = (containerData.height - cropHeight) / 2;
                
                // 设置裁剪框到最大可用区域
                cropperInstance.setCropBoxData({
                  left,
                  top,
                  width: cropWidth,
                  height: cropHeight,
                });
              } catch (error) {
                console.warn("Failed to adjust crop box:", error);
              }
            });
          }
        } catch (error) {
          console.warn("Failed to set aspect ratio:", error);
          // 忽略错误，可能 cropper 还未完全初始化
        }
      }
    }, [aspectRatio]);

    /**
     * 监听 aspectRatio 变化，动态更新裁剪框比例
     */
    useEffect(() => {
      updateAspectRatio();
    }, [updateAspectRatio]);

    /**
     * Cropper 初始化完成的回调
     */
    const handleReady = useCallback(() => {
      isReadyRef.current = true;
      // 初始化完成后立即设置比例
      updateAspectRatio();
    }, [updateAspectRatio]);

    /**
     * 当 imageUrl 变化时，重置 ready 状态
     */
    useEffect(() => {
      isReadyRef.current = false;
    }, [imageUrl]);

    /**
     * 获取裁剪后的 Blob
     */
    const getCroppedBlob = useCallback((): Promise<Blob> => {
      return new Promise((resolve, reject) => {
        const cropper = getCropperInstance();
        if (!cropper) {
          reject(new Error(t("crop.notReady")));
          return;
        }

        try {
          // 获取裁剪后的 Canvas
          const canvas = cropper.getCroppedCanvas({
            width: 1920, // 最大宽度
            height: 1920, // 最大高度
            imageSmoothingEnabled: true,
            imageSmoothingQuality: "high",
          });

          if (!canvas) {
            reject(new Error(t("crop.noImage")));
            return;
          }

          // 将 Canvas 转换为 Blob
          canvas.toBlob(
            (blob: Blob | null) => {
              if (!blob) {
                reject(new Error(t("crop.noFile")));
                return;
              }
              resolve(blob);
            },
            "image/png",
            0.95 // 图片质量
          );
        } catch (error) {
          reject(error);
        }
      });
    }, [t]);

    // 暴露方法给父组件
    useImperativeHandle(ref, () => ({
      rotate,
      rotateCounterClockwise,
      flipHorizontal,
      flipVertical,
      zoomIn,
      zoomOut,
      reset,
      getCroppedBlob,
    }));

    return (
      <div className="w-full h-full">
        <Cropper
          ref={cropperRef}
          src={imageUrl}
          style={{ height: "100%", width: "100%" }}
          aspectRatio={aspectRatio}
          guides={true}
          background={false}
          responsive={true}
          restore={false}
          checkOrientation={false}
          viewMode={1} // 限制裁剪框不能超出图片范围
          dragMode="move" // 默认拖拽模式为移动
          cropBoxMovable={true}
          cropBoxResizable={true}
          toggleDragModeOnDblclick={false}
          autoCropArea={0.8} // 初始裁剪区域占图片的 80%
          minCropBoxWidth={50}
          minCropBoxHeight={50}
          ready={handleReady}
        />
      </div>
    );
  }
);

ImageCropper.displayName = "ImageCropper";

