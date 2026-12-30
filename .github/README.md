# SoundDecode

[打开音乐工作室](https://tendourisu.github.io/SoundDecode/) · [下载 FL Studio 工程包](https://github.com/Tendourisu/SoundDecode/releases)

十首歌曲的逐曲精听、分轨对照、MIDI 编辑与 Synthesizer V 调声工作台。

- **逐曲赏析**提供分段听点、和弦与音色分析和同步歌词。页底可展开三组声音对照。
- **钢琴卷帘**支持多声部编辑、独奏、静音、采样与合成音色切换，以及多轨 MIDI 导出。
- **Teto 调声**支持音符、歌词和参数曲线编辑。试听使用已渲染的版本，导出的 SVP 可在 Synthesizer V 中继续渲染。
- **分轨下载**提供校谱素材。将总谱和各声部从同一时间起点导入 FL Studio，关闭自动拉伸。人声弯音设为上下各两个半音。

试听音频按需加载。音高、节奏、分离声部及歌词由录音听写和估计，可能有误。曲目和声库的相关权利归各自权利人所有。

## 选用音频版本

网页版直接播放原曲，分轨试听采用 MP3，钢琴卷帘采样使用无损 FLAC。单轨 WAV 下载由浏览器解码试听音频生成。需要原始 WAV 分轨时，请按曲目编号下载 [FL Studio 导入包](https://github.com/Tendourisu/SoundDecode/releases/tag/studio-v3)。每包内有操作说明、总谱和分轨，第 8 首为器乐曲。

## 本地预览与开发

完整静态网站位于 `gh-pages` 分支，可通过 HTTP 静态服务器打开。源码位于 `main` 分支。两者分开保存，便于只修改界面的开发者跳过音频下载。

使用 Node.js 22.13 或更新版本，运行 `npm ci` 安装依赖。`npm test` 检查谱面、导出、曲库等功能，`npm run build` 构建本机界面。本机曲库和分析服务由 `npm start` 启动，见[本机引擎说明](../docs/engine.md)。公开站点仅提供发布的十首作品。本机账号、播放记录、上传分析和声库渲染环境保留在本地。

在具备本机工程、赏析数据和 FFmpeg 的发布环境中运行 `npm run pages:audio` 生成试听文件，再用 `npm run pages:build` 生成静态站。仅调整界面时可复用已有试听文件。用 `npm run pages:preview` 启动预览，另开终端运行 `npm run pages:smoke`，需要已安装 Chrome。
