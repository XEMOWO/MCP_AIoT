# 多模态智能控制终端 · App 3.2

基于 uni-app、Vue 3、JavaScript、MQTT.js 和 Android SQLite 的智能设备控制 App。保留首页、控制、场景、数据、我的五个页面。

> 本 App 源码按作者授权采用 MIT License，见本目录 [LICENSE](LICENSE)。第三方依赖与运行时仍适用各自许可证。

## 功能

- RGB灯带颜色、亮度和动态灯效；空调学习码管理及八组自定义名称；网络时钟继电器控制。
- 阅读、回家、睡眠、离开四种STM32场景。
- 空气质量五指标、四级参考阈值与详情表格；这些是应用参考等级，不是官方AQI。
- 内外温湿度独立采集、SQLite历史曲线、可手动关闭的数据点详情、MQTT通信记录。
- 空调默认电源一次广播，参数根据真实已学习码组串行发送；清空全部后查询列表验证。
- Android原生前台服务独立处理MQTT和数据库写入，外部温湿度目标每30秒查询。

## 界面预览

以下为本地模拟MQTT数据环境截图，不是真机传感器读数。

| 场景 | 空气质量详情 |
| --- | --- |
| ![场景](docs/screenshots/scenes-390.png) | ![空气质量详情](docs/screenshots/quality-390.png) |

## 环境与启动

项目使用HBuilderX工程结构，不是独立Vite CLI项目。已验证HBuilderX 5.34；测试使用Node.js 24，原生测试还需要JDK 17。

1. 解压此目录，执行 npm ci。
2. 修改 services/mqtt/config.js 中的Broker和主题，与自己的固件一致。本发布包使用 home/your-device/demo 示例前缀，不连接原作者设备主题。原生服务从同一配置读取；其fallback主题也已替换。
3. 用HBuilderX打开项目，运行到浏览器。Android构建还需在manifest中使用自己的DCloud AppID、Android包名与注册的AppKey。
4. Android全功能采集须使用包含 native/android 中Java代码、服务声明、Paho依赖及SQLite模块的自定义基座或离线APK。普通基座或单独更新JS不具备这些原生服务。

应用版本3.2、Android versionCode 111；package.json中的3.2.0是npm三段式元数据。版本规则见CHANGELOG.md。

## 检查

运行 npm test：当前3.2协议/队列/空气质量、SQLite历史及LED逻辑回归，使用本地模拟消息，不连接真实设备。

- npm run brand:check：配置一致性。
- npm run test:collector:sqlite：Java原生DAO契约及SQLite行为；先设置JAVA_HOME为JDK目录，或确保java/javac在PATH。
- npm run test:app32:browser：先编译H5，再使用本机Chrome及本地MQTT测试界面。CHROME_PATH可指定Chrome位置。
- npm run test:app32:apk：维护者本机构建后检查实际APK；需要本地产物，干净源码包不能直接执行此项。

PowerShell编译资源：

    pwsh -NoProfile -File tools/build-check.ps1 -Platform h5 -HBuilderXPath '你的HBuilderX目录'
    pwsh -NoProfile -File tools/build-check.ps1 -Platform app -HBuilderXPath '你的HBuilderX目录'

测试只证明代码与隔离模拟环境行为。后台、锁屏、红外响应和升级安装后的数据保留需真机验收。

## Android原生构建

详见 docs/ANDROID_BUILD.txt。保留的 scripts/build-android-local.ps1 是原维护者的签名发布工具，包含原AppID、包名、证书指纹及基线APK检查；它不是任何开发者都能不改配置就使用的通用打包器。

源码包不包含SDK、Gradle缓存、Paho二进制、原签名证书、签名密码、AppKey、本机DPAPI凭据或历史APK。新开发者必须使用自己的应用身份及签名，不能生成原作者签名的升级包。

## 协议和数据边界

协议摘要见 docs/MQTT_PROTOCOL.txt，以App3.2采用的最新学习码协议为基准。旧品牌码库、单组删除、主动sys诊断查询不受支持；运行状态保留兼容主动上报。

SHT30是内部温湿度，M702外部温湿度需要air=query。缺失、过期和无效数据不补0。设备应答不等于空调实际已执行。

后台服务不能保证抵抗系统强停、厂商省电或Doze断网。公共Broker无历史回放，未收到的消息不能从SQLite补齐。公共Broker和示例主题无身份隔离，不适合直接作为私有设备部署配置。

## 目录

- pages / components / styles / static：五页界面与资源。
- store / services / utils / config：状态、协议、控制队列、数据库与配置。
- native/android：原生前台采集、Manifest片段、图标及Java契约测试。
- scripts / tools：当前测试、资源生成与维护者构建工具。
- docs：当前协议与原生构建说明。

历史轮次测试、旧说明、备份、个人数据库、APK、node_modules和本机配置不在此包内。OPEN_SOURCE_PACKAGE.json说明发布整理的改动；SHA256SUMS.txt用于核对包内文件完整性。

## 放到GitHub

此工程发布在 [XEMOWO/MCP_AIoT 的 app-v3.2 分支](https://github.com/XEMOWO/MCP_AIoT/tree/app-v3.2/App) 的 `App/` 子目录下。源码以 MIT License 发布，见 `App/LICENSE`；依赖项遵循各自许可。npm 依赖应保留 package-lock.json，构建产物与本机凭据已通过 .gitignore 排除。

该包未自动创建仓库、推送或发布任何内容。
