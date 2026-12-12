# 术语点读库（sayterm）

**在线试用：[lioesquieu.github.io/SayTerm](https://lioesquieu.github.io/SayTerm/)** · 无需安装，打开即用

把代码里的英文标识符转换成可朗读的英文文本，集中管理，一键试听、慢速跟读、标记掌握状态的**私人技术术语点读库**。

![术语点读库界面](screenshot.png)

- 完全本地：单个 HTML 文件，双击打开，断网可用；页面自身不发起网络请求，语音是否联网取决于所选音色（默认优先本地音色）
- 录入快：粘贴 `SpriteFrame`，自动建议 `sprite frame`，可手动修正
- 听得快：正常 / 慢速播放、按筛选结果连续播放
- 看得清：每个词条自动显示 IPA 音标（`/ˈspraɪt ˈfreɪm/`），专有词可手填覆盖
- 管得住：搜索、分类与状态筛选、批量录入、JSON 导入导出备份

## 使用

任选其一：

- 在线试用：打开 [lioesquieu.github.io/SayTerm](https://lioesquieu.github.io/SayTerm/) 即用，`main` 分支每次推送后自动发布
- 离线使用：从 [Releases](https://github.com/lioesquieu/SayTerm/releases) 下载 `index.html`，双击打开
- 自行构建：`npm install && npm run build`，然后打开 `dist/index.html`

## 开发

```bash
npm install
npm run dev      # 本地开发服务器
npm run build    # 类型检查 + 打包为单个 dist/index.html
npm run ipa      # 更新音标数据（cmu-pronouncing-dictionary → src/data/ipa.txt）
```

技术栈：Vite + TypeScript，无前端框架；`vite-plugin-singlefile` 把 JS/CSS 内联进一个 HTML。
音标词典一并内联，产物约 2.7MB（本地打开无网络开销）。

## 数据与备份

- 词条与设置保存在浏览器 `localStorage`（键：`dev-term-reader:v1`），刷新、重启不丢
- **换电脑 / 清理浏览器前**：点「导出」得到 `术语点读词库-YYYYMMDD-HHmm.json`，在新机「导入」即可完整恢复（含掌握状态与练习次数）
- 导入支持两种方式：
  - 合并：按 `code` 去重，重复时保留本地版本
  - 替换：清空当前词库后导入（二次确认）
- 本地数据损坏时不会白屏，也不会覆盖原始数据：页面会提示，可导出原始内容或重置
- `samples/示例导入文件.json` 可直接导入体验

## 发音

使用浏览器内置的 Web Speech API（`speechSynthesis`），在「设置」中选择英语语音、正常 / 慢速语速和连续播放的词间停顿。

- 发音为浏览器合成音，仅供参考；品牌名与引擎名以人工确认为准
- 默认优先选本地音色（断网可用）；个别音色是浏览器的在线服务（如 Chrome 的 Google US English），需要联网——系统里没有本地英语音色时才会回退到它
- 浏览器没有英语语音时页面会提示排查方法（macOS：系统设置 → 辅助功能 → 朗读内容 → 系统声音）
- 正常速度播放完成会累计练习次数；慢速播放不计数

## 音标

- 音标数据来自 CMU 发音词典（ARPAbet 转 IPA，约 12.6 万词），构建时内联进单文件，断网可用
- CMU 把非重读音节的弱化元音一律记作 AH0（丢掉 /ɪ/ 与 /ə/ 的区别，`promise` 和 `famous` 同一个符号），构建脚本按拼写还原：`-ed` / `-es` 屈折和 `-ist` / `-ice` / `-age` / `-ace` / `-ise` / `-id` / `-it` 结尾读 `/ɪ/`（`promise` → `/ˈprɑmɪs/`、`image` → `/ˈɪmɪdʒ/`），`-ous` / `-ion` / `-al` / `-en` 等仍读 `/ə/`
- 按朗读文本逐词查表拼接：`Texture2D` → `texture two D` → `/ˈtɛkstʃɚ ˈtu ˈdi/`；缩写逐字母读字母名音（`A P I` → `/eɪ pi aɪ/`）
- CMU 未收录的常见技术词（renderer、frustum、quaternion 等）由 `scripts/build-ipa.mjs` 的补充表提供
- 仍查不到的词（生僻名、自造词）会显示 `?`，编辑词条时在「音标」框手填一次即可，之后优先显示手填值
- 「设置」里可关闭列表音标显示

## 批量录入格式

每行一条，`|` 或 Tab 分隔：`code | speakText | meaning | category`，`speakText` 留空则自动生成。

```text
SpriteFrame | sprite frame | 精灵帧 | Cocos 渲染
RigidBody2D | rigid body two D | 二维刚体 | 物理
```

## 目录结构

```
src/
  types.ts       数据模型与常量
  normalizer.ts  代码写法 → 朗读文本
  phonetic.ts    朗读文本 → IPA 音标（内置 CMU 词典）
  store.ts       本地存储、校验、损坏恢复
  speech.ts      语音列表、播放、连续播放状态机
  importer.ts    批量文本解析、JSON 校验、合并/替换、导出
  seed.ts        内置示例词
  dialogs.ts     新增/编辑、批量添加、导入、设置对话框
  app.ts         状态、渲染与事件
  ui.ts          转义、toast、模态框
  styles.css     样式（无外部字体/CDN）
  data/ipa.txt   生成的音标表（word\tIPA，勿手改）
scripts/
  build-ipa.mjs  CMU 词典 → IPA 数据生成脚本
.github/
  workflows/pages.yml  推送 main 后构建并发布到 GitHub Pages
```

## 许可证

- 代码：[MIT](./LICENSE)
- 音标数据：派生自 [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict)（Copyright © 1993–2015 Carnegie Mellon University，[BSD 2-Clause 许可](https://github.com/cmusphinx/cmudict/blob/master/LICENSE)），经 npm 包 [cmu-pronouncing-dictionary](https://github.com/words/cmu-pronouncing-dictionary)（ISC）读取后转换为 IPA，随构建产物内联分发，版权归 Carnegie Mellon University 所有
