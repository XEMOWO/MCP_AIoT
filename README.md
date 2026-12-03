<div align="center">

# MCP_AIoT · 多模态智能控制终端

**基于 MCP 的 AI 语音交互智能控制终端**

*AI Voice Interaction & Intelligent Control Terminal*

让 AI 不止于语言，让智能真正融入现实世界。

[![MCU](https://img.shields.io/badge/MCU-STM32F103CBT6-03234B?style=flat-square)](https://www.st.com/en/microcontrollers-microprocessors/stm32f103.html)
[![RTOS](https://img.shields.io/badge/RTOS-FreeRTOS-059669?style=flat-square)](https://www.freertos.org/)
[![MCP](https://img.shields.io/badge/AI-emMCP-2563EB?style=flat-square)](https://github.com/Ai-Thinker-Open/emMCP)
![MQTT](https://img.shields.io/badge/IoT-MQTT-660066?style=flat-square)
![PCB](https://img.shields.io/badge/Hardware-4_Layer_PCB-E5A100?style=flat-square)
[![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![Stars](https://img.shields.io/github/stars/XEMOWO/MCP_AIoT?style=flat-square)](https://github.com/XEMOWO/MCP_AIoT/stargazers)

<img src="photo/readme/enclosure-v3.png" width="460" alt="第三版终端与智能彩灯实物">

**三轮迭代 · MCP + MQTT 双链路 · 多外设控制 · 软硬件与结构开源**

[项目特性](#核心功能) · [系统架构](#系统架构) · [版本迭代](#版本迭代) · [APP 展示](#手机-app) · [工程实测](#工程实测) · [快速开始](#快速开始) · [开源资料](#开源生态)

[XLJ 工作室官网](https://xemowo.top) | [技术交流](https://github.com/XEMOWO/MCP_AIoT/issues)

</div>

---

## 项目简介

MCP_AIoT（原 XEMOWO emMCP-Home）是一款融合 AI 语音交互、嵌入式实时控制、环境感知、手机远程管理与模块化硬件扩展的智能控制终端。

项目以 STM32 为底层控制核心，通过 emMCP 将空调、灯光、环境数据与场景控制等能力封装为大模型可调用的工具，结合 DeepSeek 等语音交互服务，实现从自然语言理解到物理设备执行的完整链路。手机端通过 Wi-Fi 与 MQTT 实现远程指令下发、状态反馈和数据查询。

目前已完成原型级系统集成、三轮 PCB / 固件 / 结构迭代以及功耗和温升测试。项目仍处于持续开发阶段，尚未进行量产级可靠性或市场验证。

## 核心功能

| 功能模块 | 已展示或实现的能力 |
| :--- | :--- |
| AI 语音交互 | 自然语言对话、设备控制、环境查询与场景调用 |
| RGB 智能彩灯 | WS2812B 开关、颜色、亮度与灯效控制 |
| 红外空调控制 | 红外码学习、空调开关、温度、模式、风速控制 |
| 环境感知 | SHT3x 本地温湿度；M702 七合一空气质量监测 |
| 人体存在检测 | Rd-03L_V2 毫米波雷达，检测有人/无人 |
| 网络时钟与继电器 | 彩屏网络时钟、时间显示、继电器供电控制 |
| 本地交互 | SSD1306 OLED 多页信息显示、实体按键与 AI 表情 |
| 手机 APP | 环境总览、设备管理、场景、历史数据、系统诊断、MQTT 记录 |
| 模块化扩展 | 外设驱动封装、MCP 工具注册、硬件接口预留 |

### 技术特色

- **从对话到执行：** 将 AI 的自然语言交互与真实硬件驱动连接起来，减少对固定指令词的依赖。
- **双链路控制：** 语音端经 UART / emMCP 调用工具，移动端经 MQTT 发送指令并获取设备反馈。
- **分层与模块化：** 感知、控制、交互和通信解耦，便于增加外设、复用驱动和迭代硬件。
- **工程闭环：** 自研 PCB、嵌入式固件、APP、外壳建模与原型测试协同推进。
- **开放共享：** 软件、硬件和结构资料分别通过开源平台发布，降低复刻与二次开发门槛。

## 系统架构

<div align="center">
<img src="photo/readme/architecture.png" width="740" alt="MCP 与 MQTT 双链路软件架构">
</div>

```mermaid
flowchart TD
    U[用户] --> V[AI 语音模组 / 云端大模型]
    U --> A[手机 APP]
    V -->|UART · emMCP| M[STM32F103 · FreeRTOS]
    A <-->|MQTT · Wi-Fi| W[联网模组]
    W <-->|串口| M
    M --> T[主任务 / 命令解析与状态管理]
    M --> S[传感采集任务]
    M --> D[灯效与显示任务]
    T --> H[HAL / BSP 驱动层]
    S --> H
    D --> H
    H --> R[RGB 灯带 / 红外 / 继电器]
    H --> E[温湿度 / 空气质量 / 雷达]
    H --> O[OLED / 本地交互]
```

| 层级 | 技术实现 |
| --- | --- |
| 开发平台 | STM32CubeMX、STM32 HAL、CMake、Ninja |
| 实时调度 | FreeRTOS：主任务、传感采集、灯效与显示 |
| AI 工具调用 | emMCP，通过 UART 与语音模组交互 |
| 远程通信 | Wi-Fi、MQTT、设备状态上报 |
| 外设驱动 | UART、I²C、SPI、PWM、DMA、GPIO |
| 可靠性设计 | IWDG 看门狗、串口异常恢复、运行诊断（见对应版本实现） |

## 硬件设计

<div align="center">
<img src="photo/readme/pcb-v3.png" width="580" alt="第三版四层 PCB 设计">
<br><sub>第三版 PCB 设计图（项目汇报材料）</sub>
</div>

| 器件 / 模块 | 选型 | 用途 |
| --- | --- | --- |
| 主控 | STM32F103CBT6 | 实时控制、外设管理；128 KB Flash / 20 KB RAM |
| 语音模组 | Ai-WV01-32S（最新 PCB 选型） | Wi-Fi 与语音交互 |
| 调试接口 | CH343P / CH340C | 模组、主控串口调试 |
| 稳压 | ME6217C33M5G | 双路稳压设计 |
| 电子开关 | SN74LVC1G3157DCKR | 板级信号切换 |
| 联网模组 | Ai-WB2-01S（仓库固件记录） | MQTT 远程通信 |
| 温湿度 | SHT30 / SHT3x | 本地温湿度 |
| 空气质量 | M702 | CO₂、甲醛、挥发物、PM2.5、PM10、温度、湿度 |
| 人体雷达 | Rd-03L_V2 | 人体存在检测 |
| 红外 | HXD039B2-MML | 红外学习及空调控制 |
| 灯光 | WS2812B | RGB 可寻址灯带 |
| OLED / 字库 | SSD1306 / GT20L16S | 本地信息与中文显示 |
| 继电器 / 彩屏时钟 | 按对应版本装配 | 网络时钟供电与显示 |

> **版本说明：** 原仓库还记录了安信可九章验证板（9Mod-MCPBoard）和 AiPi-PalChatV1 语音开发平台；上表区分最新 PCB 选型与仓库固件记录，不能将不同版本的模块和引脚直接混用。请按实际 PCB、原理图、`.ioc` 和对应固件确认连接关系。

## 版本迭代

项目由早期原型逐步发展至多模块集成的智能终端。硬件、软件与外壳均经过三轮迭代；以下为汇报材料中的阶段性总结，不代表三个版本均有独立发布包。

<div align="center">
<img src="photo/readme/pcb-iteration.png" width="760" alt="PCB 迭代对比">
<br><sub>PCB 版本对比（两张可用设计图）</sub>
</div>

| 方向 | V1.0 → V3.0 迭代成果 |
| --- | --- |
| 硬件 | 早期 F103C8T6 的 Flash 空间不足，第二版升级至 F103CBT6；持续完善四层 PCB 和接口布局 |
| 软件 | 从基础语音与外设控制扩展至 MQTT、手机 APP、环境数据、场景管理与运行诊断 |
| 结构 | 从安装验证、交互与散热优化，发展至多模块集成和外设接口扩展 |

<table>
<tr>
<td align="center" width="33%"><img src="photo/readme/enclosure-v1.png" width="230" alt="V1 外壳实物"><br><b>V1.0</b><br>基础结构 / PCB 安装验证</td>
<td align="center" width="33%"><img src="photo/readme/enclosure-v2.png" width="230" alt="V2 外壳实物"><br><b>V2.0</b><br>交互布局 / 灯光与散热优化</td>
<td align="center" width="33%"><img src="photo/readme/enclosure-v3.png" width="230" alt="V3 外壳实物"><br><b>V3.0</b><br>多模块集成 / 外设接口扩展</td>
</tr>
</table>

### 结构设计

<table>
<tr>
<td align="center"><img src="photo/readme/cad-front.png" width="230" alt="正面 CAD"><br>正面结构</td>
<td align="center"><img src="photo/readme/cad-assembly.png" width="230" alt="装配 CAD"><br>三维装配</td>
<td align="center"><img src="photo/readme/cad-detail.png" width="230" alt="外壳 CAD"><br>外壳细节</td>
</tr>
</table>

- 倾斜前面板：集中布置屏幕、扬声器和实体按键。
- 分体外壳：便于装配、拆卸与维护。
- 多开孔布局：侧面散热槽及顶部接口预留。
- 3D 打印：依据 PCB 与实际外设位置进行建模、打印和实物装配。

## 手机 APP

从单一语音控制扩展至移动端可视化管理。以下为真实 APP 界面截图（部分数值为历史缓存或目标设置，不代表实时测量值）。

<div align="center">
<img src="photo/readme/app-gallery.png" width="100%" alt="环境总览、RGB灯带、红外空调、网络时钟、场景、历史数据、运行诊断、MQTT记录八个页面">
</div>

| 页面 | 主要能力 |
| --- | --- |
| 环境总览 | 温湿度、空气质量及人体存在状态 |
| RGB 灯带 | 调色、亮度、开关 |
| 红外空调 | 电源、温度、模式和风速设置 |
| 网络时钟 | 继电器开关、时钟供电控制 |
| 场景联动 | 阅读、回家、睡眠、离开 |
| 历史数据 | 环境数据趋势查询 |
| 运行诊断 | MCU 运行信息、任务与内存状态 |
| MQTT 记录 | 通信事件及控制记录 |

> APP 功能展示以 2026-12-03 项目汇报为依据；当前 GitHub 根目录可见的是嵌入式固件工程，APP 源码及 APK 的独立发布位置以实际后续发布为准。

## 工程实测

<div align="center">
<img src="photo/readme/test-bench.jpg" width="760" alt="真实硬件测试平台及仪器">
<br><sub>实际硬件测试平台</sub>
</div>

### 功耗测试

| 工作状态 | 输入电压 | 输入电流 | 功耗 | 数据性质 |
| --- | ---: | ---: | ---: | --- |
| 主板基础运行 | 5.00 V | 345 mA | 1.72 W | 仪表实测显示 |
| 继电器吸合 | 5 V（标称） | 525 mA | ≈ 2.63 W | 按电压与电流估算 |
| 灯带全白高亮 | 5 V（标称） | 970 mA | ≈ 4.85 W | 按电压与电流估算 |

<div align="center"><img src="photo/readme/power-meter.jpg" width="500" alt="5V 345mA 1.72W 数控电源仪表读数"></div>

灯带全白高亮时输入电流约为基础运行的 2.81 倍，增加 625 mA。上述数据仅对应本次样机与测试工况，不作为额定功耗或量产指标。仪表累计运行时间不等同于系统连续运行时间。

### 温升测试

<table>
<tr>
<td align="center"><img src="photo/readme/thermal-a.png" width="340" alt="热成像 A"><br>画面 A</td>
<td align="center"><img src="photo/readme/thermal-b.png" width="340" alt="热成像 B"><br>画面 B</td>
</tr>
</table>

| 热成像读数 | 画面 A | 画面 B | 变化 |
| --- | ---: | ---: | ---: |
| 中心温度 | 26.5 °C | 39.5 °C | +13.0 °C |
| 热点温度 | 43.8 °C | 50.0 °C | +6.2 °C |

10 min 原始记录：环境约 26.5 °C，STM32 约 39.5 °C，稳压区热点约 50 °C。热像发射率设置为 0.95。测试用于定位发热区域并指导电源、散热和后续长时间运行复测，不能据此宣称整机通过长期可靠性验证。

## 应用场景

| 场景 | 潜在应用 |
| --- | --- |
| 智能家居 | 语音与 APP 管理灯光、空调及环境信息 |
| 适老化居住 | 降低常用设备的操作复杂度 |
| 智慧办公 | 环境监测与设备集中管理 |
| 校园创客 | MCP、嵌入式系统及 AI 硬件联动教学 |

这些是潜在应用方向，实际部署效果与经济、社会效益仍需验证。

## 开源生态

| 平台 | 开放内容 | 访问入口 |
| --- | --- | --- |
| GitHub | 嵌入式源码、软件架构、通信协议 | [MCP_AIoT](https://github.com/XEMOWO/MCP_AIoT) |
| 立创开源广场（OSHWHub） | 原理图、PCB 工程及硬件资料 | [项目发布者主页](https://oshwhub.com/qq3046981740) |
| 拓竹（MakerWorld） | 外壳模型、结构文件、3D 打印 | [平台](https://makerworld.com.cn/) · 模型编号 `3381427` / `3368217` |
| XLJ 工作室 | 项目动态与技术交流 | [xemowo.top](https://xemowo.top) |

各平台的工程版本及授权范围以相应发布页面为准。本仓库代码许可证见 [LICENSE](LICENSE)。

## 开发者文档

| 文档 | 内容 |
| --- | --- |
| [GUIDE.md](GUIDE.md) | 原仓库开发指南 |
| [PROJECT_INTRO.md](PROJECT_INTRO.md) | 原项目介绍与技术资料 |
| [固件技术参考](docs/firmware-reference.md) | 当前 README 中可核对的接口、工具和 OLED 信息 |
| [STM32CubeMX 工程](9Mod_MCPBorad.ioc) | MCU 配置参考 |
| [安信可九章验证板文档](https://docs.ai-thinker.com/9mod-mcpboard/) | 原型平台相关资料 |
| [emMCP 上游项目](https://github.com/Ai-Thinker-Open/emMCP) | AI-MCU 工具调用框架 |

### 仓库结构

```text
MCP_AIoT/
├── Bsp/                         # 板级支持及外设驱动
├── Core/                        # STM32 主工程
├── Drivers/                     # HAL / CMSIS 驱动
├── Middlewares/Third_Party/FreeRTOS/Source/
├── components/                  # 功能组件
├── cmake/                       # 构建配置
├── photo/                       # 项目图片
│   └── readme/                   # 最新项目展示图片
├── docs/firmware-reference.md    # 固件技术参考
├── 9Mod_MCPBorad.ioc             # CubeMX 配置
├── CMakeLists.txt
├── CMakePresets.json
├── GUIDE.md
├── PROJECT_INTRO.md
└── LICENSE
```

## 快速开始

### 1. 获取工程

```bash
git clone https://github.com/XEMOWO/MCP_AIoT.git
cd MCP_AIoT
```

### 2. 准备开发环境

准备 ARM GNU Toolchain（`arm-none-eabi-gcc`）、CMake、Ninja、OpenOCD、ST-Link 和 STM32CubeMX。优先阅读 [GUIDE.md](GUIDE.md) 及对应版本的工程配置。

### 3. 编译与烧录

```bash
cmake --list-presets
```

选择 `CMakePresets.json` 中实际存在的构建预设进行配置和编译；使用 ST-Link 通过 SWD 烧录对应目标固件。具体命令、目标芯片及固件路径以仓库开发指南和构建配置为准。

### 4. 联调与复现

模块装配 → 固件烧录 → 语音模组配网及 MCP 服务配置 → MQTT 配置 → 单模块验证 → 整机功能和性能复测。

可尝试自然语言指令：“把空调调到 26 度制冷模式”“打开灯带”“查询当前空气质量”。具体工具参数请以固件注册定义为准。

> 若使用公共 MQTT Broker，请改用独立 Topic，不要在源码中提交 Wi-Fi 密码、云服务密钥或访问令牌。正式部署需配置身份认证、访问控制和安全传输；初次测试建议只连接低风险负载。

## 后续规划

- [x] AI 语音与硬件外设联动
- [x] MQTT 远程控制及状态反馈
- [x] APP、环境监测与场景功能原型
- [x] 三轮 PCB、固件及结构迭代
- [x] 功耗与温升样机测试
- [ ] 继续优化电源设计、散热及系统稳定性
- [ ] 扩展外设及模块化接口，评估下一代 CH32 主控
- [ ] 完善复现文档及持续发布资料
- [ ] 进行更完整的长期运行与应用场景验证

## 项目团队

| 成员 | 项目分工（2026-12-03 汇报） |
| --- | --- |
| 曾家乐 | 硬件设计、软硬件协调 |
| 孙嘉俊 | 软件设计、物联网开发 |
| 黄翼鹏 | 3D 外壳设计 |
| 陈悦 | 物料采购、数据手册整理 |
| 杨明森 | 项目测试、测试报告 |

感谢 [安信可科技](https://www.ai-thinker.com/) 的九章验证板与 emMCP 开源生态，以及 STM32、FreeRTOS 和相关开源社区提供的技术基础。

## 交流与贡献

欢迎通过 [Issues](https://github.com/XEMOWO/MCP_AIoT/issues) 提交问题、复刻反馈和功能建议，也欢迎通过 Pull Request 参与完善项目。

XLJ 工作室聚焦嵌入式系统、AIoT 与智能硬件研发，欢迎志同道合的开发者进行技术交流。

<div align="center">

**比赛有终点，创新无止境。**

以开源汇聚创新，以技术连接未来。

[XLJ 工作室官网](https://xemowo.top) · [GitHub](https://github.com/XEMOWO)

</div>
