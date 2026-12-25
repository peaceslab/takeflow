/**
 * 通过 HTML5 Video API 获取视频 URL 对应的时长（秒）。
 * 仅加载元数据，不下载视频内容，网络开销极小。
 */
export function getVideoDurationFromUrl(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.crossOrigin = "anonymous";

    video.onloadedmetadata = () => {
      const dur = video.duration;
      video.src = "";
      if (isFinite(dur) && dur > 0) {
        resolve(dur);
      } else {
        reject(new Error("无效的视频时长"));
      }
    };

    video.onerror = () => reject(new Error("加载视频元数据失败"));
    video.src = url;
  });
}

/**
 * 并行获取多个视频 URL 的时长并求和（秒，向下取整）。
 * 任意一个失败时抛出错误，由调用方决定是否 fallback。
 */
export async function getTotalVideoDuration(urls: string[]): Promise<number> {
  const durations = await Promise.all(urls.map(getVideoDurationFromUrl));
  return Math.floor(durations.reduce((sum, d) => sum + d, 0));
}
