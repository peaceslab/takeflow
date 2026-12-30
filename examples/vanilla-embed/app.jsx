const app = document.getElementById("app");
function render(id) {
  const view = document.createElement(
    id ? "takeflow-editor" : "takeflow-library",
  );
  view.config = { brand: { name: "Orchid" }, workspaceId: "orchid" };
  if (id) view.setAttribute("project-id", id);
  view.addEventListener("open", (event) => render(event.detail));
  view.addEventListener("back", () => render());
  app.replaceChildren(view);
}
render();
