import { createRoot } from "react-dom/client";
import { useState, useEffect, StrictMode } from "react";
import { CanvasEditor, CanvasLibrary, TakeFlowProvider } from "@takeflow/react";
import { config, channel, switchChannel, logo } from "./host.js";
const go = (id) => (location.hash = "boards/" + id);
function Platform() {
  const [route, set] = useState(location.hash.slice(1) || "home"),
    [rows, list] = useState([]);
  const [page, id] = route.split("/");
  useEffect(() => {
    const onHash = () => set(location.hash.slice(1) || "home");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (["assets", "subjects"].includes(page))
      config.adapters[page].list().then((r) => list(r.items));
  }, [page]);
  return (
    <main
      style={{
        height: "100dvh",
        display: "grid",
        gridTemplateColumns: "180px minmax(0,1fr)",
      }}
    >
      <style>
        {
          ".rail{padding:24px;background:#f8f8fc;border-right:1px solid #e4e5ef}.rail a{display:block;text-decoration:none;color:#353953;margin:24px 0}.rail img{width:32px;vertical-align:middle}.host{padding:36px}"
        }
      </style>
      <div className="rail">
        <img src={logo} /> <strong>Prism</strong>
        {Object.entries({
          home: "首页",
          boards: "画布",
          channels: "渠道",
          assets: "资产库",
          subjects: "主体库",
        }).map(([k, v]) => (
          <a href={"#" + k} key={k}>
            {v}
          </a>
        ))}
      </div>
      <TakeFlowProvider config={config}>
        {page === "boards" ? (
          id ? (
            <CanvasEditor
              projectId={id}
              onBack={() => (location.hash = "boards")}
            />
          ) : (
            <CanvasLibrary onOpenProject={go} />
          )
        ) : (
          <div className="host">
            {page === "home" ? (
              <>
                <h1>创意工作室</h1>
                <a href="#boards">打开画布</a>
              </>
            ) : page === "channels" ? (
              <label>
                当前渠道{" "}
                <select
                  defaultValue={channel()}
                  onChange={(e) => switchChannel(e.target.value)}
                >
                  <option>Aurora</option>
                  <option>Lumen</option>
                </select>
              </label>
            ) : (
              rows.map((a) => <p key={a.id}>{a.name}</p>)
            )}
          </div>
        )}
      </TakeFlowProvider>
    </main>
  );
}
createRoot(document.getElementById("app")).render(
  <StrictMode>
    <Platform />
  </StrictMode>,
);
