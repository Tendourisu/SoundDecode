# 本地音频分析

在网页中选择自己录制、提供或有权处理的音频。歌单里的歌曲名用于关联资料，无法代替原始录音。分析过程在本机运行，不上传音频、不读取流媒体缓存、不处理加密文件。

## 选择模式

| 想做的事 | 选择 | 得到的文件 |
| --- | --- | --- |
| 快速找出旋律、低音与鼓点 | 快速分析 | 分音区的 MIDI、节拍与和声估计 |
| 单独试听人声或贝斯 | 四轨分离 | 人声、鼓组、贝斯、其他伴奏的 WAV，加上各轨估计 MIDI |

用耳朵核对时，先听原录音，再独听一轨，最后听 MIDI。比如贝斯的位置听起来合适，音色却和原曲相差很大，先看音符起止和八度，再换音色。四轨分离可能串音，吉他、钢琴和合成器一般都会落到其他伴奏。快速模式按中央 C 下方一个八度的 C3 划分高低音，不能据此认定实际乐器。

### 带到 FL Studio

在空工程中用 **File → Import → MIDI file** 导入 `score.mid`，选择按轨建立独立通道。鼓使用通道 10，音符 36、38、42 分别表示底鼓、军鼓和闭镲候选。逐轨指派音色后，将 WAV 的左边缘对齐工程起点，对比各轨节奏与原录音。单轨也可导入对应的 `.mid`。参见 [Image-Line 多轨导入说明](https://support.image-line.com/action/knowledgebase?ans=482) 和 [MIDI 导入选项](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/automation_midiimport.htm)。

### 带到 Synthesizer V Studio

选择四轨分离。需要保留原声时直接用 `vocals.wav`。想改唱法时，将 `vocals.mid` 导入新工程，核对工程速度，选择已安装且获授权的声库，补填歌词和发音。播放时对照 `vocals.wav`，尤其检查尾音、滑音、换气和合唱部分。重叠声部中只保留模型判断较强的一条线，和声可能误入主旋律。没有检出可靠音符的轨道不生成单轨 MIDI。参见 [Dreamtonics 声库选择与音轨说明](https://sv1.docs.dreamtonics.com/en/synthv/basic-usage/tracks)。

目前导出标准 MIDI 和 WAV，不直接写入 FLP、SVP，不自动选择歌手或生成演唱。MIDI 不能保存原录音中的音色、混响或歌手声音。

## 安装与复现

已配置的机器可以直接使用。若从代码重新安装，请在项目根目录打开 PowerShell，确保 `uv` 和支持 `fd` 协议的 FFmpeg 在 PATH 中。此机验证版本为 CPython 3.11 和 FFmpeg 7.1.1。

```powershell
uv venv --python 3.11 .venv
uv pip install --python .venv\Scripts\python.exe -r engine/requirements.txt
.venv\Scripts\python.exe engine/fetch_model.py
```

最后一条只下载公开的分析模型。若 Hugging Face 无法连接，可加 `--mirror` 改用 hf-mirror.com。只做快速分析时，加 `--quick-only` 跳过约 166 MB 的四轨模型。模型保存在 `engine/models/`，下载后及载入前都检查 SHA-256。模型文件不随 Git 提交。

- 音符推断用 [Spotify Basic Pitch](https://github.com/spotify/basic-pitch) 0.4.0 中的 ONNX 权重。安装器从 PyPI 的固定 wheel 提取权重和授权文件。窗口拼接、音符过滤和 MIDI 导出由本项目实现。
- 四轨分离用 [HT-Demucs](https://github.com/facebookresearch/demucs) 的 [StemSplitio ONNX 转换版](https://huggingface.co/StemSplitio/htdemucs-onnx)。以 44.1 kHz、7.8 秒为一块，重叠四分之一并做交叉淡化，输出 16 位立体声 WAV。默认 CPU 推理，每分钟音频会增加约 42 MB 的四轨文件。

### 单独运行

将示例中的输入路径替换为本机录音。建议每次使用独立的输出文件夹，以免覆盖已有结果。

```powershell
.venv\Scripts\python.exe engine/analyze.py --input "D:\录音\练习.wav" --out ".data\practice" --separate
```

去掉 `--separate` 就运行快速分析。输出 `result.json`、`score.mid` 及有音符的单轨 MIDI。输出时间单位为秒，力度范围为 0 至 1。多轨文件使用 SMF Type 1，每拍 480 ticks。无稳定速度时，JSON 中的 `bpm` 为空，MIDI 用 120 BPM 保持原有秒数。遇到变速时，小节线可能与实际拍点错开。

## 如何理解分析值

- 节拍来自起音强度的周期性。速度可能出现倍速或半速歧义。鼓点由瞬态频带估计，拨弦、短促的合成音也可能触发。
- 大小调通过全曲音高类别分布与调性模板比对。和弦以两拍为窗口，速度未知时以一秒为窗口。只标注同时有足够证据的三个和弦音。留白表示证据不足，七和弦与转位要自己核对。
- `beatConfidence` 和 `keyConfidence` 反映算法内的信号强度，不能当作准确率。全曲响度指标为 RMS dBFS。动态范围为有效帧 RMS 分贝的第 95 与第 10 百分位之差。
- 频谱按 22.05 kHz 单声道计算。低频占比对应 200 Hz 以下，高频占比对应 4 kHz 以上。频谱重心反映能量分布的明暗倾向。起音速率是每秒检出的起音数。它们单独都不足以确定曲风。

## 文件与验证

网页接受单个 256 MiB 以内、时长 0.25 秒至 15 分钟的录音。上传使用原始字节，按任务 ID 隔离到 `.data/jobs/`，服务一次处理一个任务。上传和分轨前会检查磁盘可用空间。原文件和结果会保留在本机，重启可读取已完成结果。处理中重启会中断未完成任务，失败任务也可能留下音频副本。需要释放空间时，请关闭服务，确认已备份所需结果后，仅移除对应任务的文件夹。

FFmpeg 只接收已打开的输入文件描述符，输入协议白名单只允许 `fd`，不接收远程 URL。FFmpeg 可解码的部分容器可能无法由浏览器直接播放，遇到这种情况优先使用 WAV。

下列测试只使用生成的纯音、和弦数据和节拍信号。安装四轨模型后，Python 测试还会验证跨窗口分离后的时长及四轨叠加误差。

```powershell
.venv\Scripts\python.exe engine/test_engine.py -v
node --test server/jobs.test.mjs
```
