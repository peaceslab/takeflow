# 视频规格引擎 · @takeflow/models

将接入中心提供的 takeflow-models.tgz 放在宿主项目根目录，运行 `pnpm add ./takeflow-models.tgz`。该包无需 React、Next.js、数据库、密钥或网络。版本与校验值见接入包 manifest.json。

```ts
import { resolveVideoSpec, allowedResolutions, rulesFor, modesFor, videoConstraintError, suggestVideoLimits } from "@takeflow/models";

const spec = resolveVideoSpec({
  channel: "example", id: "sd-2.5", protocol: "ark-video",
  catalog: { resolutions: ["480p", "1080p"], billing: "request" },
  overrides: {
    durations: [5, 10, 30],
    byResolution: {
      "480p": { maxVideos: 2, sound: true },
      "1080p": { durations: [5], maxVideos: 0, sound: false }
    }
  }
});
const sizes = allowedResolutions(spec, { videoCount: 1 });
const options = rulesFor(spec, "480p");
const modes = modesFor(spec, "480p");
const error = videoConstraintError(spec, { resolution: "1080p", duration: 30 });
const hint = suggestVideoLimits("model only supports 480p");
```

sizes 只包含 480p。error 指出时长不兼容。hint 仅返回待确认的候选值，不产生请求。模型系列、标题、内置 Token75 目录、宿主 catalog、人工 overrides 逐字段覆盖。byResolution 内的规则仅作用于对应档位，未填写的字段继承通用规则。spec.sources 提供来源，confidence 表示依据类型，不代表实测成功概率。计费单位只描述计费维度，未推断真实单价或最终账单。

### 宿主边界

在用户切换模型、分辨率或参考素材后重算选项。服务端根据已鉴权的渠道、工作区和模型重新读取可信目录，校验素材数量与模式、分辨率、时长和声音，再创建任务。多租户服务不能信任客户端提交的覆盖规则。Studio 属于本机自带渠道的应用，设置由持有该渠道凭据的用户管理。遇到网络超时或未知扣费状态时先查询原任务，禁止根据提示静默重新提交。

### Studio 操作

在设置中打开渠道，点击视频模型下的规格。单档规则支持离散秒数和范围。参考上限 0 表示禁用。计费方式和时长分别配置。批量管理可筛选、复制模板、预览导入或导出 JSON。导出仅包含渠道 ID、模型 ID 和手动规格。更改前的手动设置与上次同步的目录保留十版。历史不含密钥。只有明确且单一的规格错误会形成七天内有效的本机建议，需用户在模型行中确认。

Token75 目录通过公开价格接口按 ID 匹配。其他兼容渠道支持 supported_resolutions、supported_durations、billing_unit、max_reference_images、max_reference_videos、max_reference_audios、supports_sound 和 by_resolution。未声明的参数使用系列推断，需向渠道确认。SDK 的纯函数不主动访问上游。

### 价格与安全确认

只在渠道提供了明确的线性单价时填写预估单价。按次与按秒均可使用 CNY、USD 或 credits。SDK 的 estimateVideoCost 接受整数微单位的 price.micros（一个单位等于一百万微单位），计费单位必须与 price.unit 相同。按 Token、阶梯计费、会员折扣和复杂混合计价不显示猜测金额。预估仅供创作前参考，不作为结算依据。

视频创建失败后不会自动切换渠道或协议。规格建议只提取明确的单个分辨率或秒数，在本机保留七天，原始错误不会写入建议。确认应用只修改设置，用户自行决定是否再次提交。
