import { createRoot, type Root } from "react-dom/client";
import {
  CanvasEditor,
  CanvasLibrary,
  type TakeFlowConfig,
  type TakeFlowInstance,
} from "./index.js";
class CanvasElement extends HTMLElement {
  static observedAttributes = ["project-id"];
  private root?: Root;
  private options: TakeFlowConfig = {};
  private clean: (() => void)[] = [];
  private generation = 0;
  private host = this.attachShadow({ mode: "open" });
  get config() {
    return this.options;
  }
  set config(value: TakeFlowConfig) {
    const reset =
      this.options.adapters !== value.adapters ||
      this.options.strictHost !== value.strictHost ||
      this.options.userId !== value.userId ||
      this.options.workspaceId !== value.workspaceId;
    this.options = value;
    if (reset) this.generation++;
    this.renderView();
  }
  connectedCallback() {
    this.root ??= createRoot(this.host);
    this.renderView();
  }
  attributeChangedCallback() {
    this.renderView();
  }
  disconnectedCallback() {
    this.destroy();
  }
  destroy() {
    this.clean.splice(0).forEach((fn) => fn());
    this.root?.unmount();
    this.root = undefined;
  }
  private fire = (type: string, detail?: unknown) => {
    this.dispatchEvent(
      new CustomEvent(type, { detail, bubbles: true, composed: true }),
    );
  };
  private ready = (api: TakeFlowInstance) => {
    this.clean.splice(0).forEach((fn) => fn());
    for (const name of [
      "project:opened",
      "project:saved",
      "selection:changed",
      "node:created",
      "node:updated",
      "node:deleted",
      "asset:created",
      "generation:started",
      "generation:completed",
      "generation:progress",
      "generation:failed",
      "error",
    ] as const)
      this.clean.push(api.on(name, (v) => this.fire(name, v)));
    this.options.onReady?.(api);
    this.fire("ready");
  };
  private renderView() {
    const id = this.getAttribute("project-id"),
      config = { ...this.options, onReady: this.ready };
    this.root?.render(
      <>
        <style>{":host{display:block;height:100%}"}</style>
        {this.localName === "takeflow-library" ? (
          <CanvasLibrary
            key={this.generation}
            config={config}
            onOpenProject={(id) => this.fire("open", id)}
          />
        ) : id ? (
          <CanvasEditor
            key={this.generation}
            projectId={id}
            config={config}
            onBack={() => this.fire("back")}
          />
        ) : (
          <p>需要 project-id</p>
        )}
      </>,
    );
  }
}
for (const name of ["takeflow-library", "takeflow-editor"])
  if (!customElements.get(name))
    customElements.define(name, class extends CanvasElement {});
