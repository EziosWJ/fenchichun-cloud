# 三端品牌资源

在 [brand.json](brand.json) 维护品牌名称、品牌色、素材路径和显示位置。修改后重新构建需要发布的端。已部署的页面和已安装的 APP 仍使用各自发布版本的素材。

## 替换素材

1. 在 `originals/` 保存酒厂原稿，记录来源和版本。将完整标、精简标及反白版的实际尺寸样张交酒厂确认后，再导出发布素材。
2. 将网站素材放入 `logos/`，优先使用带 `viewBox` 的独立 SVG。浅底与深底分别填入 `light` 和 `dark`。APP 对应项在 `assets.app` 下填写 `1x`、`2x`、`3x` 三张透明 RGBA PNG，宽高按倍率等比增加。裁掉原稿边缘多余留白，保留标志自身比例。
3. 将共用精简标 favicon 放入 `icons/`，使用至少 16×16 的正方形 SVG 或 PNG。原生图标使用独立的 1024×1024 画布。iOS 用无透明通道的 RGB PNG。Android 用透明 RGBA 前景和独立背景色，将关键图形放在画布中央直径约 61% 的圆内。
4. 将启动图放入 `splash/`，使用 1024×1024 PNG，配置与画布边缘匹配的背景色。可用 `splashImageWidth` 调整居中显示尺寸，保留完整标形状。
5. `display` 的 `size` 在网站使用 px，在 APP 使用 dp。`auto` 根据容器底色选图，`original` 固定选择浅底版，`white` 固定选择深底反白版。

页面素材的 `null` 代表显式使用品牌简称的首字，图片加载失败也在原框内回到同一文字。favicon 的 `mark` 为 `null` 时选用各站原有的「汾」字图标。Android 和 iOS 的桌面图标及冷启动图使用用户指定的蓝底金色版。Android 前景在自适应裁切安全区内保留完整图案，启动图沿用深蓝背景。PNG 使用非隔行、8 位 RGB 或 RGBA。

## 同步与发布

```sh
task branding:check
task branding:sync
task branding:sync -- outbound-web
```

可按 `web`、`outbound-web`、`app` 单独同步。脚本仅依赖 Node.js，生成配置和资源由各端忽略提交。网站的开发和构建由 Vite 同步，类型检查和后台测试也会准备资源。网站 Logo 与 favicon 使用内容指纹，非根目录部署通过构建时的 `VITE_BASE_PATH` 设置。内嵌后台使用 `task build` 随 Go 二进制发布。

Expo 在解析配置时同步本地资源，Metro 使用静态图片引用。原生配置变更后重新执行 `expo prebuild` 并打包安装，Android 内测 APK 使用 `task app:apk`。在安装包上复核圆形和圆角桌面图标、离线冷启动、登录及服务器地址设置入口。iOS 在具备 Xcode 的环境单独构建和验收。

回滚时部署该端上一版制品，或恢复相应版本的 `brand.json` 和素材后重新构建。网页及 APP 登录用的品牌素材和 Android、iOS 真机视觉验收仍待补齐。

## APP V1 登录标识

APP 深底完整标允许直接引用已确认的 `originals/app-navy-gold.png`。同步脚本只对此配置位和此原稿接受单张不透明 PNG，按比例展示。其余位置保留原有多倍率、透明通道和尺寸校验。Web、司机页面与桌面图标配置独立。
