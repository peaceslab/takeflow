import { useState, useRef } from "react";
import { Handle, Position, type HandleProps, useReactFlow, useNodeId } from "@xyflow/react";
import { CirclePlus } from "lucide-react";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import type { NodeType } from "@canvas/lib/flow/constants";

type CustomHandleProps = Omit<HandleProps, "children"> & {
  menuOptions?: NodeType[];
  /** 隐藏两侧加号图标（仍保留 Handle 以维持连线） */
  hideIcon?: boolean;
};

export function CustomHandle({
  type,
  position,
  id,
  className = "top-1/2!",
  style,
  menuOptions = [],
  hideIcon = false,
  ...props
}: CustomHandleProps) {
  const isLeft = position === Position.Left;
  const [iconPosition, setIconPosition] = useState({ x: 0, y: 0 });
  const [isHovering, setIsHovering] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { showHandleMenu } = useFlowContext();
  const { screenToFlowPosition } = useReactFlow();
  const nodeId = useNodeId(); // 获取当前节点 ID

  // 计算图标应该移动到的位置（相对于容器中心）
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const containerCenterX = rect.width / 2;
    const containerCenterY = rect.height / 2;

    // 鼠标相对于容器的位置
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    // 计算相对于中心的偏移（限制在容器范围内）
    const maxOffset = 20; // 最大偏移距离（像素）
    const offsetX = Math.max(
      -maxOffset,
      Math.min(maxOffset, mouseX - containerCenterX)
    );
    const offsetY = Math.max(
      -maxOffset,
      Math.min(maxOffset, mouseY - containerCenterY)
    );

    setIconPosition({ x: offsetX, y: offsetY });
  };

  const handleMouseEnter = () => {
    setIsHovering(true);
  };

  const handleMouseLeave = () => {
    setIsHovering(false);
    // 鼠标离开时，图标回到中心位置
    setIconPosition({ x: 0, y: 0 });
  };

  const handleIconClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    
    // 优化：提前检查所有必要条件，避免不必要的计算
    if (
      menuOptions.length > 0 && 
      showHandleMenu && 
      containerRef.current && 
      nodeId && 
      (type === "source" || type === "target")
    ) {
      // 获取图标在屏幕上的位置
      const rect = containerRef.current.getBoundingClientRect();
      const screenX = rect.left + rect.width / 2;
      const screenY = rect.top + rect.height / 2;

      // 转换为画布坐标
      const flowPosition = screenToFlowPosition({
        x: screenX,
        y: screenY,
      });

      // 显示菜单（传递Handle类型用于决定连线方向）
      showHandleMenu(flowPosition, menuOptions, nodeId, type, (_nodeType) => {
        // 这个回调会在父组件中处理
      });
    }
  };

  return (
    <Handle
      type={type}
      position={position}
      id={id}
      className={className}
      style={{
        zIndex: 100,
        background: "transparent",
        border: "none",
        ...(hideIcon ? { pointerEvents: "none" as const } : null),
        ...style,
      }}
      {...props}
    >
      {!hideIcon && (
        <div
          ref={containerRef}
          className={`custom-handle-icon absolute w-20 h-20 top-1/2 -translate-y-1/2 flex items-center justify-center ${
            isLeft ? "right-1/2 custom-handle-left" : "left-1/2 custom-handle-right"
          }`}
          style={{ zIndex: 101, pointerEvents: "auto" }}
          onMouseMove={handleMouseMove}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          <CirclePlus
            className="w-6 h-6 text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
            style={{
              transform: `translate(${iconPosition.x}px, ${iconPosition.y}px)`,
              transition: isHovering ? "none" : "transform 0.3s ease",
            }}
            onClick={handleIconClick}
          />
        </div>
      )}
    </Handle>
  );
}
