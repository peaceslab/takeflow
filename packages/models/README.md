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

