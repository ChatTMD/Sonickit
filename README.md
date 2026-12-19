# SonicKit Web

[浏览全部应用](https://www.sonickit.top/) · Windows 10 / 11 x64

| 应用 | 用途 | 发行版 |
| --- | --- | --- |
| [SonicKit](https://www.sonickit.top/sonickit) | 整理文案、AI 配音、音频剪辑、字幕识别和 CapCut 草稿管理 | [安装版与便携版](https://github.com/ChatTMD/Sonickit/releases/latest) |
| [Apollo](https://www.sonickit.top/apollo) | 从系统托盘调节多台显示器的亮度和刷新率 | [下载 ZIP](https://github.com/ChatTMD/Apollo/releases/latest) |
| [Barrox](https://www.sonickit.top/barrox) | 在文件资源管理器中预览图片和视频缩略图 | [下载 ZIP](https://github.com/ChatTMD/Barrox/releases/latest) |
| [Stele](https://www.sonickit.top/stele) | 管理软件和自启动项，按面积查看大文件和文件夹 | [下载 EXE](https://github.com/ChatTMD/Stele/releases/latest/download/Stele.exe) |

## Stele

<img src="https://raw.githubusercontent.com/ChatTMD/Stele/HEAD/assets/folders.png" width="600" alt="Stele 大文件夹分析示例">

直接运行 `Stele.exe`，在「软件卸载」切换至「详情」，选择磁盘。点击「其余文件」查看大文件夹。盾牌表示系统目录，删除普通目录前请核对完整路径。

## Apollo

<img src="https://raw.githubusercontent.com/ChatTMD/Apollo/HEAD/assets/brightness.png" width="224" alt="Apollo 亮度调节">

解压后运行 `Apollo.exe`，点击托盘图标调节亮度，右键更改设置。外接显示器需支持并开启 DDC/CI。

[刷新率](https://raw.githubusercontent.com/ChatTMD/Apollo/HEAD/assets/refresh-rate.png) · [托盘菜单](https://raw.githubusercontent.com/ChatTMD/Apollo/HEAD/assets/tray-menu.png)

## Barrox

<img src="https://raw.githubusercontent.com/ChatTMD/Barrox/HEAD/assets/settings.png" width="600" alt="Barrox 缩略图设置">

将 ZIP 解压到固定目录，运行 `barrox.exe`，勾选格式后点击「应用」。移动或删除程序前先点击「取消」恢复原有设置。

[视频格式](https://raw.githubusercontent.com/ChatTMD/Barrox/HEAD/assets/settings-video.png) · [缓存设置](https://raw.githubusercontent.com/ChatTMD/Barrox/HEAD/assets/settings-cache.png) · [应用效果](https://raw.githubusercontent.com/ChatTMD/Barrox/HEAD/assets/settings-applied.png)

## SonicKit

### 两种 CapCut 配音方式

- **用 SonicKit 生成的音频自带时间线字幕**，可连同字幕直接导入 CapCut，无需再次识别字幕。
- 也可以**在 CapCut 内生成配音**。SonicKit 会自动分段导入每篇文案，默认每段最多 500 个字符。如果配音的气口过长，可用 SonicKit 的「气口剪辑」缩短停顿。

### 快速开始

1. 在 Windows x64 上运行安装版 EXE，或将便携版 ZIP 完整解压后打开 `SonicKit.exe`。
2. 首次配音或识别字幕时，在「组件管理」中下载所需模型和运行环境。
3. 后续可在「系统设置 → 软件更新」中直接升级。编辑 CapCut 草稿前，建议先备份。

### 界面截图

| 音频处理 | 文案处理 | AI 配音 |
| --- | --- | --- |
| ![音频处理](images/01-audio.png) | ![文案处理](images/03-copywriting.png) | ![音频生成](images/04-generation.png) |
| **草稿管理** | **视频下载** | **内置浏览器** |
| ![草稿管理](images/10-draft-import.png) | ![视频下载](images/11-video-download.png) | ![内置浏览器](images/12-browser.png) |

## 官网数据与部署

应用清单统一维护在 `products.json`。Stele 的图标和四张截图来自 [Stele 仓库](https://github.com/ChatTMD/Stele/tree/main/assets)，替换同名图片即可更新。

版本、大小和下载链接跟随 GitHub 最新正式发行版。首页合计所有公开发行版的 EXE 和 ZIP 下载次数，详情页按文件类型显示。数据缺失时显示「—」，Stele 仍可直接下载最新正式版的 `Stele.exe`，其他工具的下载按钮可打开 GitHub 最新发行页。

1. GitHub Actions 每 20 分钟计划采集一次公开数据。使用工作流临时令牌，变更时更新 [统计文件](https://github.com/ChatTMD/Sonickit/blob/catalog-data/catalog.json)，数据不变时每 6 小时更新一次时间戳。
2. Cloudflare Worker 每两分钟检查一次统计文件，访客通过 [目录接口](https://www.sonickit.top/api/catalog) 读取共享缓存。可选配只读的 `GITHUB_TOKEN` 让 Worker 直接查询 GitHub。
3. 同步遇到限流时保留已验证的数据，超过 24 小时不再展示。下载按钮仍可使用。
