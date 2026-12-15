# 创作港 · CreatePort

**简体中文** · [日本語](README.ja.md) · [下载 ZIP](https://github.com/gunzero5158/CreatePort/releases/latest/download/CreatePort.zip) · [ApiMax 接入指南](https://apimax.io/docs)

拿到 API Key 后，打开创作港就能查看有哪些模型可用，试写一段文字、生成一张图，或提交一条视频任务。工作台可以在自己的电脑或 VPS 上运行，支持为不同用途分别配置服务商、密钥和模型。

界面随浏览器自动选择简体中文、繁體中文、日本語或 English，也可在右上角手动切换。

## 快速启动

先安装 [Python 3.12](https://www.python.org/downloads/)，下载并解压完整的 ZIP。首次启动需要联网安装依赖。

| 系统 | 启动方式 |
| --- | --- |
| Windows | 双击 `start.bat`，等待浏览器打开。运行期间保留终端窗口。 |
| macOS / Linux | 在项目目录执行 `bash start.sh`，打开 `http://127.0.0.1:7860`。 |

<details>
<summary>手动安装</summary>

在已激活的 Python 虚拟环境中运行以下命令。

```sh
python -m pip install -r requirements.txt
python app.py
```

服务默认仅监听本机。更改端口时，将 `.env.example` 复制为 `.env`，修改 `PORT` 后重启。已有 `.env` 时直接编辑，避免覆盖。

</details>

## 第一次接入 API

1. 点击右上角 **管理接口**，选择文本、图片或视频。
2. 选择协议并核对地址。OpenAI 兼容接口预填 [ApiMax](https://apimax.io/) 的 `https://apimax.io/v1`。使用其他服务时，请先换成对应的地址，再输入密钥。
3. 点击 **读取模型列表**，搜索并勾选模型。服务商未提供列表时，可手动填写模型 ID。
4. 填写接口名称，按需调整参数，点击 **添加接口**。回到相应场景选择模型即可开始创作。

**连通测试**只请求模型列表。要确认生成权限，请选用目标模型做一次小规模生成，例如在小说对话中发送「用一句话描写雨后的港口」。实际调用可能产生费用，视频批量任务和多版本续写会分别发起请求。

| 场景 | 可选协议 | 主要操作 |
| --- | --- | --- |
| 小说创作 | OpenAI 兼容、Claude Messages、Google Gemini | 独立对话与模型、流式回复、章节管理、跨对话整理入稿、智能续写 |
| 公众号写作 | 同上 | 一键排版、复制富文本、小红书多图切分、导出 PNG 或 ZIP |
| 图片生成 | OpenAI 兼容、Google Gemini | 设置尺寸和质量、复用提示词、下载作品 |
| 视频生成 | OpenAI Videos、火山方舟 | 文生视频、首尾帧和多模态参考、任务跟踪与下载 |

具体参数与素材类型由模型和服务商决定。写作对话自动记录，**正文需手动保存**。更多用法见[写作与发布指南](docs/writing.zh-CN.md)。

## 在 VPS 上部署

安装 Docker 和 Compose。在项目目录中复制 `.env.example` 为 `.env`，设置随机且足够长的 `WEBUI_PASSWORD`，然后运行以下命令。

```sh
docker compose up -d --build
docker compose logs -f
```

Compose 将服务映射到宿主机的 `127.0.0.1:7860`。对外访问时，在同一台服务器用 HTTPS 反向代理转发到这个地址，关闭响应缓冲以支持流式回复。应用需要持续运行的 Python 进程和可写磁盘，单独使用 Cloudflare Pages 无法运行后端。

> **适合个人或受信任的小组使用。** 所有登录者共享作品、接口配置与调用额度。向不同客户提供服务时，请为每位客户分开部署并使用独立数据目录。

### 数据与备份

- `data/tasks.db` 保存对话、作品、版本和任务。视频文件位于 `data/videos/`。
- `data/settings.json` 中的 API Key 以明文保存。部分视频任务也会在数据库中暂存连接配置。请限制文件访问权限，停服后备份整个 `data/` 和 `.env`，不要公开这些文件。
- 发送请求时，所选对话、附件和引用正文会交给对应的模型服务商。切换服务商前请确认发送范围。

### Google Drive（可选）

在同一个 Google Cloud 项目启用 Drive API 和 Picker API，配置 OAuth 同意屏幕，并为 Web 客户端登记实际站点来源（含端口）。在 `.env` 填入 `GOOGLE_CLIENT_ID`、`GOOGLE_PICKER_KEY` 和 `GOOGLE_PROJECT_NUMBER`。这三项对浏览器可见，请限制浏览器密钥的来源和 API 范围，勿填写 OAuth 客户端密钥。

重启应用或重新创建容器后，点击 **Google Drive** 选取素材，或用 **存入 Drive** 手动上传作品。传输时请保持页面打开。

## 开发与测试

安装 Google Chrome 和 Python 依赖后，执行 `python -m pip install playwright` 和 `python tests/studio_smoke.py`。浏览器测试使用临时数据和模拟接口，不会验证真实模型权限。

网页使用的第三方库及其许可文件位于 [static/vendor](static/vendor)。
