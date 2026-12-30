"use client";
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type ComponentType,
} from "react";
import type { NodeProps } from "@xyflow/react";
import {
  createTakeFlow,
  type TakeFlowInstance as Instance,
  type HostConfig,
  type TakeFlowAdapters,
  type ModelDescriptor,
  type Data,
} from "./core.js";
import { createPortal } from "react-dom";
import styles from "./styles.js";
export type BrandConfig = {
  name?: string;
  logo?: string;
  logoDark?: string;
  showBranding?: boolean;
  homeUrl?: string;
  supportUrl?: string;
  empty?: string;
  loading?: string;
};
export type NodeExtension = {
  type: `${string}:${string}`;
  title: string;
  version: string;
  requires?: (keyof TakeFlowAdapters)[];
  inputs: string[];
  outputs: string[];
  component: ComponentType<NodeProps>;
  panel?: ComponentType<NodeProps>;
  validate: (data: Data) => boolean;
  migrate?: (data: Data, from: string) => Data;
  execute?: (data: Data) => Promise<Data>;
  setup?: (api: Instance) => void | (() => void);
};
export type Theme = "light" | "dark" | "system" | "custom";
type Slot = ComponentType<{ api: Instance; nodeId?: string }>;
export type TakeFlowConfig = HostConfig & {
  portalContainer?: HTMLElement;
  brand?: BrandConfig;
  theme?: { editor?: Theme; library?: Theme; tokens?: Record<string, string> };
  slots?: Partial<
    Record<
      | "logo"
      | "headerLeft"
      | "headerRight"
      | "toolbar"
      | "assetPicker"
      | "subjectPicker"
      | "modelSelector"
      | "nodeActions"
      | "contextMenu"
      | "loading"
      | "emptyState"
      | "errorFallback",
      Slot
    >
  >;
  extensions?: NodeExtension[];
  formats?: {
    name: string;
    accept: string;
    decode: (text: string) => unknown;
    encode: (doc: import("./contracts.js").TakeFlowDocument) => string;
  }[];
  shortcuts?: Record<string, (api: Instance) => void>;
  onReady?: (api: Instance) => void;
};
const PortalContext = createContext<HTMLElement | null>(null);
export function CanvasPortal({ children }: { children: ReactNode }) {
  const root = useContext(PortalContext);
  return root ? createPortal(children, root) : null;
}
export const Context = createContext<TakeFlowConfig>({});
export function TakeFlowProvider({
  config = {},
  adapters,
  children,
}: {
  config?: TakeFlowConfig;
  adapters?: TakeFlowAdapters;
  children: ReactNode;
}) {
  return (
    <Context.Provider
      value={
        adapters
          ? { ...config, adapters: { ...config.adapters, ...adapters } }
          : config
      }
    >
      {children}
    </Context.Provider>
  );
}
type Runtime = {
  api: Instance;
  config: TakeFlowConfig;
  models: ModelDescriptor[];
};
const RuntimeContext = createContext<Runtime | null>(null);
export function useTakeFlow() {
  const value = useContext(RuntimeContext);
  if (!value) throw Error("Outside canvas");
  return value;
}
export function useSnapshot(api: Instance) {
  return useSyncExternalStore(api.subscribe, api.snapshot, api.snapshot);
}
export function run(api: Instance, action: () => unknown) {
  try {
    Promise.resolve(action()).catch(api.report);
  } catch (e) {
    api.report(e);
  }
}
export class Boundary extends React.Component<
  { children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed
      ? (this.props.fallback ?? <span role="alert">组件加载失败</span>)
      : this.props.children;
  }
}
export function SlotView({
  name,
  nodeId,
  children,
}: {
  name: keyof NonNullable<TakeFlowConfig["slots"]>;
  nodeId?: string;
  children?: ReactNode;
}) {
  const { api, config } = useTakeFlow(),
    C = config.slots?.[name];
  return C ? (
    <Boundary>
      <C api={api} nodeId={nodeId} />
    </Boundary>
  ) : (
    children
  );
}
export function useApi(config: TakeFlowConfig, instance?: Instance) {
  const [api] = useState(() => instance ?? createTakeFlow(config));
  const mounted = useRef(false);
  const ready = useRef(config.onReady);
  useEffect(() => {
    mounted.current = true;
    ready.current?.(api);
    ready.current = undefined;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current && !instance)
          void api
            .close()
            .catch(api.report)
            .finally(() => api.destroy());
      });
    };
  }, [api, instance]);
  return api;
}
export function Frame({
  runtime,
  mode,
  children,
  header,
}: {
  runtime: Runtime;
  mode: "editor" | "library";
  children: ReactNode;
  header: ReactNode;
}) {
  const { api, config: c } = runtime,
    { brand: b = {}, features: f = {}, theme: t = {} } = c;
  const { error } = useSnapshot(api);
  const [root, bindRoot] = useState<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState(false);
  const theme = t[mode] ?? (mode === "library" ? "light" : "dark");
  const logo = theme === "dark" ? (b.logoDark ?? b.logo) : b.logo;
  const tokens = Object.fromEntries(
    Object.entries(t.tokens ?? {}).map(([k, v]) => ["--tf-" + k, v]),
  );
  return (
    <RuntimeContext.Provider value={runtime}>
      <PortalContext.Provider value={root}>
        <section
          tabIndex={0}
          style={tokens}
          className="tf-sdk"
          data-mode={mode}
          data-theme={theme}
          onContextMenu={(e) => {
            if (c.slots?.contextMenu) {
              e.preventDefault();
              setMenu(true);
            }
          }}
          onPointerDown={(e) => {
            if (
              !(e.target as HTMLElement).closest(
                "button,input,select,textarea,a,[contenteditable],.tf-menu",
              )
            ) {
              e.currentTarget.focus({ preventScroll: true });
              setMenu(false);
            }
          }}
          onKeyDown={(e) => {
            if (
              (e.target as HTMLElement).closest(
                "input,textarea,select,[contenteditable]",
              )
            )
              return;
            const command = e.ctrlKey || e.metaKey;
            const fn =
              c.shortcuts?.[e.key] ??
              (command && e.key.toLowerCase() === "z"
                ? e.shiftKey
                  ? api.history.redo
                  : api.history.undo
                : e.key === "Delete"
                  ? () => api.selection.get().forEach(api.nodes.remove)
                  : undefined);
            if (mode === "editor" && api.can() && fn) {
              e.preventDefault();
              e.stopPropagation();
              run(api, () => fn(api));
            }
          }}
        >
          <style>{styles}</style>
          <header>
            <SlotView name="headerLeft" />
            {f.branding !== false && b.showBranding !== false && (
              <SlotView name="logo">
                {logo && <img src={logo} alt="" />}
                <strong>{b.name ?? "TakeFlow"}</strong>
              </SlotView>
            )}
            {b.homeUrl && /^(https?:|\/)/.test(b.homeUrl) && (
              <a href={b.homeUrl}>主页</a>
            )}{" "}
            {header}
            {f.settings && api.adapters.navigation?.openSettings && (
              <button onClick={api.adapters.navigation.openSettings}>
                设置
              </button>
            )}
            {b.supportUrl && /^https?:|^\//.test(b.supportUrl) && (
              <a href={b.supportUrl} target="_blank" rel="noreferrer">
                帮助
              </a>
            )}
            <SlotView name="headerRight" />
          </header>
          {error && (
            <SlotView name="errorFallback">
              <output role="alert">{error}</output>
            </SlotView>
          )}
          {menu && (
            <CanvasPortal>
              <div className="tf-menu" onClick={() => setMenu(false)}>
                <SlotView name="contextMenu" />
              </div>
            </CanvasPortal>
          )}
          {children}
          {c.portalContainer ? (
            createPortal(
              <div
                ref={bindRoot}
                className="tf-sdk tf-portal"
                data-theme={theme}
                style={tokens}
              >
                <style>{styles}</style>
              </div>,
              c.portalContainer,
            )
          ) : (
            <div ref={bindRoot} />
          )}{" "}
        </section>
      </PortalContext.Provider>
    </RuntimeContext.Provider>
  );
}
export type Options = { instance?: Instance; config?: TakeFlowConfig };
export function scope(c: TakeFlowConfig) {
  return JSON.stringify([
    c.userId,
    c.workspaceId,
    c.strictHost,
    c.features?.readOnly,
  ]);
}
