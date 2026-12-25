"use client";

import { createContext, use, type ReactNode } from "react";

const FlowEdgesVisibleContext = createContext(true);

export function FlowEdgesVisibleProvider({
  visible,
  children,
}: {
  visible: boolean;
  children: ReactNode;
}) {
  return (
    <FlowEdgesVisibleContext value={visible}>{children}</FlowEdgesVisibleContext>
  );
}

export function useFlowEdgesVisible() {
  return use(FlowEdgesVisibleContext);
}
