/**
 * 通过 HTML5 Audio API 获取音频 URL 对应的时长（秒）。
 * 仅加载元数据，不完整下载文件。
 */
export function getAudioDurationFromUrl(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    audio.crossOrigin = "anonymous";

    audio.onloadedmetadata = () => {
      const dur = audio.duration;
      audio.src = "";
      if (isFinite(dur) && dur > 0) {
        resolve(dur);
      } else {
        reject(new Error("无效的音频时长"));
      }
    };

    audio.onerror = () => reject(new Error("加载音频元数据失败"));
    audio.src = url;
  });
}
