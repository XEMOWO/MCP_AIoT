# 固件技术参考

以下整理自本次读取到的原仓库 README 的技术信息。它不替代具体版本原理图、`.ioc`、源码和原开发指南。不同板卡版本存在差异，烧录与接线前请逐项核对。

## 外设接口

| 外设 | 接口配置（原 README 记录） |
| --- | --- |
| OLED SSD1306 | SPI1，MOSI PA7 / SCK PA5 / CS PA4 |
| GT20L16S | SPI1 共享，CS 需核对实际工程 |
| 调试串口 | USART1 PA9/PA10，115200 |
| AI 模组 | USART2 PA2/PA3，115200 |
| HXD039B2-MML | USART3 PB10/PB11，57600；BUSY PB1 |
| SHT3x | 软件 I²C，PB6 SDA / PB7 SCL |
| WS2812B | TIM1 CH4 PA11，PWM + DMA，最多 60 颗（原仓库记录） |
| Rd-03L_V2 | OT1 → PA8 |
| Ai-WB2-01S | 软件串口 PA0 RX / PB13 TX，115200 |
| M702 | 软件串口 PB14 RX，9600；约 2 秒一帧 |
| 继电器 | PB12 外接 / PB5 板载，按版本确认 |
| 按键 | PB4 / PB8，OLED 上下翻页 |
| 调试器 | SWD，ST-Link |

**注意：** 原 README 同时将 PA3 标为字库 CS 与 USART2 RX，存在需要核对的引脚复用记录，因此不直接沿用该字库 CS 定义。请以实际 PCB、原理图及代码为准。

## MCP 工具能力

原 README 记录 4 类工具：空调、灯带、空气质量（含温湿度）、一键场景。空调温度 16–31 °C，模式包括自动、制冷、除湿、送风、制热。具体工具名、JSON Schema 和返回值以源码中的实际注册定义为准。

## MQTT

原仓库记录的可用命令：

| 指令 | 作用 |
| --- | --- |
| `air=query` | 查询七合一空气质量 |
| `scene=read/home/sleep/away` | 分别切换阅读、回家、睡眠、离开（发送时选其中一个值） |
| `sys=query` | 查询运行时间、复位原因、CPU/堆/栈及 UART 错误等诊断 |
| `radar=query` | 查询人体存在状态 `presence` |

原 README 记录系统诊断每 60 秒向 `home/xemowo/test20/sys` 发布一次。复刻时请使用独立 Topic，实际 Broker、订阅和发布配置以对应固件为准，不要在公共 Broker 上操作他人的设备。

SHT3x 用于本地显示与 MQTT 上报；原仓库说明语音查询的温湿度来自 M702。支持 BluFi 配网与 NTP 校时（按实际联网模组和固件版本）。

## OLED 十页交互

| 页码 | 内容 |
| --- | --- |
| 1 | AI 表情、回复正文、连接与交互状态 |
| 2 | 温度 |
| 3 | 湿度 |
| 4 | FreeRTOS 任务监控 |
| 5 | UART 数据 |
| 6 | AI 模块状态 |
| 7 | 猫咪动画（可选） |
| 8 | MCP 工具 |
| 9 | 红外学习 |
| 10 | AI 表情轮播 |

<div align="center">
<img src="../photo/屏幕1.jpg" width="210" alt="旧版系统信息">
<img src="../photo/屏幕2.jpg" width="210" alt="温度">
<img src="../photo/屏幕3.jpg" width="210" alt="湿度"><br>
<img src="../photo/屏幕4.jpg" width="210" alt="任务监控">
<img src="../photo/屏幕5.jpg" width="210" alt="UART数据">
<img src="../photo/屏幕6.jpg" width="210" alt="AI模块">
</div>

以上为原 README 引用的已有图片路径，需保留原仓库 `photo/` 文件。

## 原有资料

- [开发指南](../GUIDE.md)
- [项目介绍](../PROJECT_INTRO.md)
- [CubeMX 工程](../9Mod_MCPBorad.ioc)
- [主 README](../README.md)

建议在覆盖旧 README 前将其完整备份为 `docs/README-legacy.md`，以保留本次无法完整重新读取的 MCP 参数及历史编译、烧录、效果展示资料。
