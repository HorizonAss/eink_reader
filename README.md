# 墨读 · Ink Reader

一个适配 **Kindle 电子墨水屏、iPad、iPhone** 的本地电子书阅读网页。  
单文件、无 CDN；解析全部在本机完成。配置 Supabase 后，可以把图书文件和阅读进度集中保存并在多台设备间同步。

- 支持 **EPUB（2/3）、TXT、MOBI / PRC**，以及 **Markdown、单个 HTML** 文件。
- 黑白二值视觉，无动画、无自动轮播、无自动刷新。
- 按屏幕高度分页，也可以切换为滚动模式。
- 目录、字号、行距、页边距、阅读进度全部本地保存。
- **可选 Supabase**：Postgres 保存图书元数据与进度，Storage 保存原始文件；同一账号可在 Kindle / iPad / iPhone 间续读。
- 带一个零依赖的局域网服务器；Kindle 可以从电脑的 `books/` 文件夹直接导入。
- **界面只保留功能区域和按键**：没有品牌标题、栏目介绍、统计、说明文案和页脚，只保留书库、正文、目录、设置和操作按钮。

---

## 预览（精简界面）

| 书库 | 阅读 |
|---|---|
| ![书库](docs/preview-library.png) | ![阅读](docs/preview-reader.png) |

| 手机竖屏 | Kindle 800×600 |
|---|---|
| ![手机](docs/preview-phone.png) | ![Kindle](docs/preview-kindle.png) |

---

## 在线版

- GitHub 仓库：<https://github.com/HorizonAss/eink_reader>
- GitHub Pages：<https://horizonass.github.io/eink_reader/>

Pages 版是纯静态页面，没有 `/api/books`，所以不会显示“电脑书库”。配置 Supabase 后，登录即可在 Pages 版跨设备同步书库和进度；未配置时，请在 iPad / iPhone / 电脑上用“添加图书”选择文件。Kindle 上仍建议运行 `serve.mjs` 后从 `books/` 导入。

---

## 快速开始

### 方式一：电脑上启动局域网服务器（推荐，Kindle 用这个）

需要电脑安装 [Node.js](https://nodejs.org/)（18 或更新版本）。

1. 双击 `start-server.bat`（Windows），或在项目目录执行：

   ```bash
   node serve.mjs
   ```

2. 终端会打印地址，例如：

   ```text
   本机:    http://127.0.0.1:8080/
   局域网:  http://192.168.1.23:8080/
   ```

3. 让 Kindle / iPad / iPhone 连接 **同一个 Wi-Fi**，在浏览器里输入“局域网”地址。
4. 在 Kindle 上，把电子书放进电脑的 `books/` 文件夹，然后在网页里点“刷新列表” → “导入”。
   在 iPad / iPhone 上，也可以直接用页面上的“添加图书”从“文件”App 选择。

> Windows 防火墙第一次询问时，请允许 Node.js 访问“专用网络”。
> 如果 Kindle 打不开，先确认电脑和 Kindle 在同一网段，再检查防火墙。

### 方式二：直接打开 `index.html`

把 `index.html` 拷到 iPad / iPhone 的“文件”App，或者电脑上双击打开，也可以直接阅读和导入。
不过部分浏览器会限制 `file://` 页面使用本地数据库；这种情况下阅读进度或图书可能无法持久保存。
想要稳定保存，建议用方式一的局域网服务器，或把文件放到任意静态 Web 服务器上。

### 方式三：Supabase 云端同步

1. 在 Supabase 新建项目，在 SQL Editor 运行 [supabase/schema.sql](supabase/schema.sql)。
2. 在 `Authentication → Users` 创建一个邮箱 + 密码账号。
3. 把 Project URL 和 anon public key 填进 `src/65-supabase-config.js`。
4. 运行 `node build.mjs`，提交并让 Pages 重新构建。
5. 页面左上角“登录”后，新导入的书会同时上传到 Storage，阅读进度会自动同步。
   启用 Supabase 之前已经保存在浏览器里的旧书不会自动上传，需要重新导入一次。

更简短的维护步骤见 [MAINTENANCE.md](MAINTENANCE.md)。

---

## 添加图书

页面支持三种添加方式：

1. **添加图书**：从设备里选择文件，可多选。
2. **拖放**：在电脑浏览器里把文件拖到书库页面。
3. **电脑书库**：把文件放进项目根目录的 `books/` 文件夹，刷新页面后在“电脑书库”里点“导入”。
   这条路径专为 Kindle 准备，因为旧款 Kindle 的浏览器不一定支持文件选择框。

`books/` 里的三个“示例-…”文件是用来的演示书，可以直接删除。

支持的扩展名：

`epub`、`txt`、`mobi`、`prc`、`azw`、`azw3`（会提示转换）、`md`、`markdown`、`html`、`htm`

---

## 格式支持

| 格式 | 支持情况 | 说明 |
|---|---|---|
| EPUB 2 / EPUB 3 | 支持 | 读取 OPF、spine、NCX / EPUB3 导航、内嵌 PNG/JPEG/GIF/WebP 图片；忽略书内 CSS，统一按本页排版呈现。 |
| TXT | 支持 | 自动识别 UTF-8、GBK、UTF-16、Windows-1252；识别“第 X 章 / Chapter N”等标题。 |
| MOBI / PRC / AZW | 支持 | 支持未压缩、PalmDOC、HUFF/CDIC 三种文本记录压缩；读取 EXTH 标题、作者和内嵌图片。 |
| Markdown | 支持 | 标题、粗体、斜体、引用、列表、代码块、分隔线。 |
| 单个 HTML | 支持 | 清洗脚本、样式和外链，只保留可读正文与内嵌图片。 |
| AZW3 / KF8 | 暂不支持 | 请先用 Calibre 转为 EPUB：`ebook-convert book.azw3 book.epub`。 |
| PDF / DOCX / FB2 | 暂不支持 | 建议先转为 EPUB 或 TXT。 |
| 带 DRM 的书 | 不支持 | 包括加密 EPUB、加密 MOBI/AZW。本项目不包含任何解密功能。 |

> 电子书里的复杂版式（多栏、绝对定位、特殊字体、SVG 封面等）会被简化。  
> 这是有意为之：墨水屏上稳定、清晰、可重排的文字比还原出版社样式更重要。

---

## 阅读操作

| 操作 | 方式 |
|---|---|
| 上一页 / 下一页 | 底部按钮、`←` / `→`、`PageUp` / `PageDown`、空格 |
| 打开目录 | 顶部“目录”；也可以用键盘 `Esc` 关闭面板 |
| 调整字号 | 顶部“显示” → `A−` / `A+`（16–32 px） |
| 调整行距 | 紧凑 / 标准 / 宽松 |
| 调整页边距 | 窄 / 标准 / 宽 |
| 切换翻页方式 | 分页 / 滚动 |
| 返回书库 | 左上角“‹ 书库”或 `Esc` |
| 手机翻页 | 在正文区域左右轻扫；底部按钮始终可用 |

顶部“显示”面板里的选择会立即重排当前页，并尽量保持原来的阅读位置。
所有按钮都支持 Tab 聚焦和 Enter / 空格触发，主要触控区域不小于 44×44 CSS px。

---

## 设计规范对照

本项目按 `prompt/eink_web_design_spec.md` 的单色墨水屏规范实现：

- **1-bit 视觉**：全站只使用 `#000` 与 `#fff`，分割线、选中态、进度条都不依赖灰色或颜色。
- **无动态内容**：无轮播、无闪烁、无自动消失的 toast、无装饰动画。
- **静态优先**：页面不显示栏目介绍、操作说明、统计和提示性文案，只保留书库、正文、目录和按键。
- **状态反馈**：只用按钮文字（导入 / 已导入 / 确认删除）、页码和必要错误提示，不显示说明性文案。
- **内容优先**：列表 → 正文两级结构；只保留书名、作者、章节、页码等必要信息。
- **布局稳定**：阅读时不会因为导入或后台动作替换正文；只有用户操作才会重排。
- **触控与键盘**：按钮够大、焦点可见、支持键盘翻页，不依赖 hover。
- **窄屏 / 宽屏**：书库和阅读区都使用流式布局；手机、Kindle 竖屏、iPad 横屏都能用。
- **长文阅读**：按屏幕高度真实分页，避免阅读中自动滚动；也提供滚动模式兜底。
- **墨水屏刷新说明**：网页只能控制 DOM 和视觉更新，不能控制电子墨水屏控制器的局刷 / 全刷波形。需要硬件级刷新策略时，应接入设备厂商 SDK。

---

## 本地存储与隐私

- 未配置 Supabase 时，图书内容和阅读进度保存在浏览器的 **IndexedDB**。
- 配置并登录 Supabase 后，原始图书文件保存在私有 Storage 桶 `books/`，元数据与进度保存在 Postgres；IndexedDB 仍作为本地缓存和离线副本。
- 不支持 IndexedDB 时退回到 **localStorage**；再不支持则只在当前会话有效，不额外显示说明。
- 页面不请求任何 CDN、字体、统计脚本或远程图片；EPUB/MOBI 的图片会转成 data URL 后内置。
- “电脑书库”只向**运行本页的同一台服务器**请求 `/api/books`，不会上传任何文件。
- 局域网服务器没有登录验证，请只在可信的家庭 / 个人局域网使用，不要直接暴露到公网。
- Supabase 的 anon key 可以公开；**service_role key 绝不能放进前端**。访问控制由 RLS 完成，每个账号只能看到自己的书和进度。
- 清除浏览器站点数据会删除本地缓存；云端数据仍在 Supabase。重要图书请保留原始文件。

---

## 项目结构

```text
eink/
├── index.html            # 构建产物：单文件阅读器，直接打开即可
├── serve.mjs             # 零依赖局域网静态服务器 + /api/books
├── start-server.bat      # Windows 双击启动
├── books/                # 电脑书库：放入电子书后可在网页里导入
├── src/
│   ├── index.template.html
│   ├── style.css
│   ├── 00-core.js        # 基础工具
│   ├── 05-encoding.js    # 编码检测 / UTF-8 / UTF-16 / GBK / CP1252
│   ├── gbk-table.js      # GBK 映射表（生成文件）
│   ├── 10-inflate.js     # raw DEFLATE 解压
│   ├── 15-zip.js         # EPUB 容器读取
│   ├── 20-html.js        # HTML 清洗、标题提取、分章
│   ├── 30-text.js        # TXT / Markdown / HTML 导入
│   ├── 40-epub.js        # EPUB 导入
│   ├── 50-mobi.js        # MOBI / PalmDOC / HUFF-CDIC 导入
│   ├── 60-storage.js     # IndexedDB / localStorage / 内存回退
│   ├── 65-supabase-config.js  # Supabase URL / anon key
│   ├── 68-supabase.js    # Auth / REST / Storage（XHR，ES5）
│   └── 70-app.js         # 书库、阅读器、分页、目录、设置、同步
├── supabase/schema.sql   # 数据库 + RLS + Storage 桶初始化
├── MAINTENANCE.md        # GitHub / Supabase 手动维护速查
├── test/                 # 浏览器自动化与解析器测试
```

修改 `src/` 后重新构建：

```bash
node build.mjs
```

构建会把 CSS 和所有 ES5 模块内联到 `index.html`，因此部署时只需要 `index.html` 和可选的 `books/`。

---

## 开发与测试

项目只依赖 Node.js，测试使用本机 Chrome 的 DevTools 协议，不需要安装 Playwright/Puppeteer。

```bash
# 启动测试用服务器
node serve.mjs 8765

# 单元测试
node test/inflate.test.mjs
node test/encoding.test.mjs
node test/zip.test.mjs

# 浏览器端解析器测试（需要 Chrome 以 --remote-debugging-port=9222 启动）
node test/run-parser-test.mjs
```

`test/fixtures/` 中包含自制的 EPUB / TXT / MOBI 样本，以及 Project Gutenberg 的《Alice's Adventures in Wonderland》公开领域样本，用于验证真实 EPUB / MOBI 结构。

---

## 常见问题

**Kindle 上打不开局域网地址。**  
确认电脑和 Kindle 在同一 Wi-Fi；Windows 防火墙允许 Node.js；用电脑浏览器访问“局域网”地址确认服务正常。部分访客网络会隔离设备。

**Kindle 上没有文件选择框。**  
旧款 Kindle 浏览器不一定支持 `<input type="file">`。请把书放进电脑的 `books/` 文件夹，用“电脑书库”导入。

**MOBI 提示 DRM 或 KF8。**  
带 DRM 的书无法解析。AZW3/KF8 请先用 Calibre 转为 EPUB。MOBI 的 HUFF/CDIC 压缩已支持，但极少数非标准文件仍可能失败。

**TXT 是乱码。**  
页面会自动尝试 GBK 等编码；如果仍不对，请用文本编辑器另存为 UTF-8 后重新导入。

**分页看起来不对。**  
在“显示”里切换到“滚动模式”。部分旧浏览器不支持 CSS 多栏分页，页面会自动回退到滚动。

**字号变大后正文被裁切。**  
不会裁切；页面会重新分页。如果位置有偏差，是因为分页点随字号变化，进度会尽量保持在原来的章节比例。

**进度没有保存。**  
确认没有使用无痕模式。`file://` 打开时部分浏览器会限制本地存储；建议通过 `serve.mjs` 访问。

---

## 说明

- 本项目只处理用户自己提供的、无 DRM 的电子书；不包含任何版权内容或解密功能。
- `books/` 和 `test/fixtures/` 中的示例文本为原创或公开领域内容，仅用于演示与测试。
- 页面不追求还原出版社的复杂排版，而是优先保证墨水屏上的可读性、稳定性和低刷新。
