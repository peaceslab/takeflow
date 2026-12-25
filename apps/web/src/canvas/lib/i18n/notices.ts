import { createTranslator } from "use-intl/core";

const zh = {
  downloadSuccess: "下载成功",
  downloadStarted: "开始下载: {name}",
  downloadNone: "没有可下载的文件",
  downloading: "正在下载 {count} 个文件...",
  downloaded: "成功下载 {count} 个文件",
  packing: "正在打包 {count} 个文件...",
  packed: "已下载压缩包（{count} 个文件）",
  downloadFailed: "下载失败，请重试",
  downloadFailedLater: "下载失败，请稍后重试",
  downloadStarting: "开始下载 {count} 个文件",
  zipPrefix: "批量下载",
  noPreview: "没有可预览的{type}",
  noDownload: "没有可下载的{type}",
  typeImage: "图片",
  typeVideo: "视频",
  typeAudio: "音频",
  typeMedia: "媒体",
  typeFile: "文件",
  teamAvatarUpdated: "团队头像已更新",
  teamNameUpdated: "团队名称已更新",
  teamUpdateFailed: "更新团队失败",
  teamAllocateFailed: "批量分配失败",
  teamRoleUpdated: "角色已更新",
  teamRoleUpdateFailed: "更新角色失败",
  teamMemberRemoved: "已移除成员",
  teamMemberRemoveFailed: "移除成员失败",
  otpInvalid: "验证码不正确或已过期，请重新获取",
  otpInvalidRetry: "验证码不正确或已失效，请重新获取",
  rateLimit: "请求过于频繁，请稍后再试",
  phoneLoginDisabled: "当前暂不支持手机号验证登录，请换用其他方式或联系客服",
  otpDisabled: "短信验证暂不可用，请稍后再试或联系客服",
  smsFailed: "短信发送失败，请稍后再试",
  captchaFailed: "验证未通过，请重试",
  serviceUnavailable: "服务暂时不可用，请稍后再试",
  actionFailed: "操作失败，请重试",
  phoneInvalid: "请输入有效的中国大陆手机号",
  otpDigits: "请输入 6 位数字验证码",
  otpSessionMissing: "验证成功但未返回会话，请重试",
  captchaBrowserOnly: "验证码仅可在浏览器中使用",
  captchaScriptFailed: "人机验证脚本加载失败",
  captchaNotConfigured: "人机验证未配置，请联系管理员",
  captchaInitFailed: "人机验证初始化失败",
  captchaInitTimeout: "人机验证初始化超时，请重试",
  captchaCancelled: "人机验证已取消或超时，请重试",
  captchaLoadFailed: "人机验证加载失败，请重试",
  captchaOpenFailed: "无法打开人机验证",
  captchaInitError: "人机验证初始化异常",
  sessionExpired: "认证已失效，请重新登录",
  requestFailed: "请求失败，请稍后重试",
  unsupportedFile: "不支持的文件类型",
  docUnsupported: "暂不支持旧版 .doc 格式，请在 Word 中另存为 .docx 后导入",
  scriptContentFailed: "获取剧本正文失败",
  uploadFailedDetail: "上传失败: {status} - {detail}",
};

export type NoticeKey = keyof typeof zh;

export const noticeMessages = { zh };

/** 非 React 模块里的提示。文案与 messages 的 notices 保持一致。 */
export function notice(key: NoticeKey, values?: Record<string, string | number>): string {
  const t = createTranslator({
    locale: "zh",
    messages: { notices: zh },
    namespace: "notices",
  });
  return t(key, values);
}