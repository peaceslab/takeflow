"use client";
import { useState, useContext } from "react";
import { CanvasEditor, type EditorProps } from "./editor.js";
import { CanvasLibrary } from "./library.js";
import { Context, TakeFlowProvider, scope } from "./runtime.js";
export { CanvasEditor, CanvasLibrary, TakeFlowProvider };
export {
  CanvasPortal,
  useTakeFlow,
  type TakeFlowConfig,
  type BrandConfig,
  type NodeExtension,
  type Theme,
} from "./runtime.js";
export * from "./core.js";
export * from "./adapters.js";
export * from "./storage.js";
export function TakeFlow(props: EditorPropsPartial = {}) {
  const inherited = useContext(Context);
  return <Workspace key={scope(props.config ?? inherited)} {...props} />;
}
function Workspace({
  config,
  projectId,
  onOpenProject,
  onBack,
}: EditorPropsPartial = {}) {
  const inherited = useContext(Context),
    c = config ?? inherited;
  const [local, open] = useState<string>();
  const id = projectId ?? local;
  return (
    <TakeFlowProvider config={c}>
      {id ? (
        <CanvasEditor
          projectId={id}
          onBack={
            onBack ??
            c.adapters?.navigation?.backToLibrary ??
            (() => open(undefined))
          }
        />
      ) : (
        <CanvasLibrary
          onOpenProject={
            onOpenProject ?? c.adapters?.navigation?.openProject ?? open
          }
        />
      )}
    </TakeFlowProvider>
  );
}
type EditorPropsPartial = Partial<Omit<EditorProps, "instance">> & {
  onOpenProject?: (id: string) => void;
};
