/**
 * Node 的 fetch 不走系统代理。配置了 HTTPS_PROXY / HTTP_PROXY 时，让服务端请求走这个代理；
 * 本机地址（Ollama 等）始终直连。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const proxy =
    process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (!proxy) return;
  process.env.NO_PROXY ||= process.env.no_proxy || "localhost,127.0.0.1,::1";
  const { EnvHttpProxyAgent, setGlobalDispatcher } = await import("undici");
  setGlobalDispatcher(new EnvHttpProxyAgent());
  console.log("[takeflow] 已启用服务端代理");
}
