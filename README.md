# 空中之城 · Castle in the Sky

**在线观看：<https://ryangallager0323-jpg.github.io/sky-city/>**

![空中之城预览](preview.jpg)

星空、银河与云海之上，一座亮着灯的浮空城；山丘上，一个大人和一个孩子牵着手仰望，孩子指着天上的城，脚边放着一盏小灯笼。

全部画面由 Three.js 程序化 3D 建模与着色：天空/银河为 Shader，星星与银河星尘为粒子，浮空城、塔楼窗灯、桥、浮岛、瀑布、人物、树、草丛、灯笼、飞鸟与云海皆由代码生成，后期为 UnrealBloom + ACES 色调映射 + 暗角/颗粒/分离色调。

## 操作

- 单指拖动旋转视角，双指 / 滚轮缩放
- 「回到初见」重置视角
- 「保存画面」导出 2880 × 1920 无界面 PNG
- 手机竖屏 / 横屏自动切换构图
- 打开网页即尝试自动播放原创配乐《星河渐起》；右上角「星河渐起」可暂停 / 继续

## 原创配乐 ·《星河渐起 / Where the Stars Rise》

为这座浮空城原创的 2 分 40 秒氛围管弦乐：D 小调、72 BPM，以八分音符的毛毡钢琴固定音型为呼吸，层层叠加弦乐、法国号、无词合唱、玻璃钟琴、低音脉冲与定音鼓。全曲 48 小节，和声与脉冲循环推进，安静起奏，中段留一口气，后半推向全奏高潮，再回到开头钢琴的星夜。结尾淡出回静夜，与开头相接，可循环播放。

- 网页音轨：`assets/audio/sky-city-music.m4a`（AAC-LC、48 kHz 立体声、约 192 kbps、约 3.7 MB）
- 高规格母带：`assets/audio/sky-city-music.wav`（24-bit / 48 kHz 无损，本地母带；网页只加载轻量 AAC 版本）
- 音乐数据：`assets/audio/sky-city-music.report.json`；编曲与渲染源码：`scripts/render-music.mjs`（纯 Node.js 合成，无外部采样、无第三方音频依赖）
- 重新生成：`node scripts/render-music.mjs && afconvert -f m4af -d aac -b 192000 assets/audio/sky-city-music.wav assets/audio/sky-city-music.m4a`

### 自动播放与降级

页面加载时立即请求有声自动播放，所有设备均不默认静音。若浏览器允许自动播放（如 Safari 或 Chrome 的允许媒体自动播放设置），打开即可听见；若现代浏览器的自动激活策略拦截了首次有声播放，页面右上角会显示「点一下听配乐」，此后第一次点击、触摸或按键即开始播放，并以「星河渐起」及金色跳动音柱显示正在播放。配乐开关、系统媒体键与页面导出模式都已接入，旋动 3D 场景或保存画面不会打断音乐。

## 技术

纯静态站点，无外部依赖；Three.js 与后处理模块随仓库一同托管，页面按屏幕像素比渲染，手机端约 804 × 1748。

- `index.html`、`style.css` — 页面与 HUD
- `music.js` — 配乐自动播放、降级解锁、开关与媒体会话控制
- `assets/audio/` — 原创配乐音轨与响度报告；`scripts/render-music.mjs` — 配乐合成脚本
- `main.js` — 场景、相机、灯光、后处理与导出
- `sky.js` — 天穹、银河、星星、月牙、流星
- `city.js` — 浮空岛、草地广场、塔楼与窗灯、桥、浮岛、瀑布、灯笼、飞鸟
- `land.js` — 山丘、草叶风动、树、人物、灯笼、流萤
- `clouds.js` — 程序化云朵贴图与多层云海
- `three.module.js`、`OrbitControls.js`、`UnrealBloomPass.js` 等 — Three.js r160 及后处理模块

50MP 成图（8664 × 5776）可通过 4×4 重叠分块渲染后拼接得到；网页本身保持 2K/3K 级别的清晰度。
