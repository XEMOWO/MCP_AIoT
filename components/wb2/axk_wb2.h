/**
 * @file axk_wb2.h
 * @brief Ai-WB2-01S AT 模块驱动（软串口 + Wi-Fi/MQTT/NTP/BluFi 配网）
 *
 * @note 使用软串口：STM32 TX=PB13、RX=PA0，115200 8N1。
 *       仅使用 RX/TX 两根信号线，模块 EN 直接拉高即可。
 */

#ifndef AXK_WB2_H
#define AXK_WB2_H

#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>

#ifndef AXK_OK
#define AXK_OK 0
#endif

#ifndef AXK_ERROR
#define AXK_ERROR -1
#endif

/** @brief 软串口发送引脚端口 */
#define AXK_WB2_TX_PORT GPIOB
/** @brief 软串口发送引脚（STM32 → WB2 RX） */
#define AXK_WB2_TX_PIN GPIO_PIN_13
/** @brief 软串口接收引脚端口 */
#define AXK_WB2_RX_PORT GPIOA
/** @brief 软串口接收引脚（WB2 TX → STM32） */
#define AXK_WB2_RX_PIN GPIO_PIN_0
/** @brief 软串口波特率 */
#define AXK_WB2_BAUD 115200U

/** @brief MQTT 服务器地址（公共 broker，可改成自己的 EMQX/Mosquitto） */
#define AXK_WB2_MQTT_HOST "broker.emqx.io"
/** @brief MQTT 端口 */
#define AXK_WB2_MQTT_PORT 1883
/** @brief MQTT 上报主题 */
#define AXK_WB2_MQTT_TOPIC "home/xemowo/test20/status"
/** @brief 系统诊断主题 */
#define AXK_WB2_MQTT_SYS_TOPIC "home/xemowo/test20/sys"
/** @brief MQTT 下行命令订阅主题 */
#define AXK_WB2_MQTT_CMD_TOPIC "home/xemowo/test20/cmd"
/** @brief MQTT 客户端 ID */
#define AXK_WB2_MQTT_CLIENT "xemowo_test20"
/** @brief NTP 服务器 */
#define AXK_WB2_NTP_HOST "ntp1.aliyun.com"

/** @brief WB2 运行状态 */
typedef struct {
    bool INITIALIZED;       /**< 驱动已初始化 */
    bool WIFI_CONNECTED;    /**< Wi-Fi 已连接 */
    bool WIFI_GOT_IP;       /**< Wi-Fi 已获取 IP */
    bool MQTT_CONNECTED;    /**< MQTT 已连接 */
    bool PROVISIONING;      /**< 正在配网 */
    char IP[16];            /**< 本机 IP（若解析到） */
    char NTP_TIME[24];      /**< 最近一次 NTP 时间字符串 */
} axk_wb2_status_t;

/**
 * @brief 初始化软串口和 AT 状态机
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 初始化成功
 * @note 只初始化引脚/定时器，真正的 AT 握手在 axk_wb2_tick() 里做
 */
int32_t axk_wb2_init(void);

/**
 * @brief 处理软串口收到的 AT 数据（需在主循环中周期调用）
 *
 * @return 无
 */
void axk_wb2_poll(void);

/**
 * @brief 设置 MQTT 下行命令回调
 *
 * @param[in] cb 回调函数，参数为收到的 payload；传 NULL 取消回调
 * @return 无
 */
void axk_wb2_set_cmd_callback(void (*cb)(const char *payload));

/**
 * @brief 查询 WB2 软串口当前是否正在接收（TIM2 被占用）
 *
 * @return true  正在接收，M702 等其它软串口接收需让行
 * @return false 空闲
 */
bool axk_wb2_rx_is_active(void);

/**
 * @brief AT 状态机（Wi-Fi 配网 / NTP / MQTT），需在主循环中周期调用
 *
 * @return 无
 */
void axk_wb2_tick(void);

/**
 * @brief 更新待上报的外设数据
 *
 * @param[in] temp     温度（摄氏度）
 * @param[in] hum      湿度（%）
 * @param[in] presence 雷达是否有人
 * @param[in] relay    时钟继电器是否吸合
 * @return 无
 */
void axk_wb2_update_data(float temp, float hum, bool presence, bool relay);

/**
 * @brief 更新 M702 空气质量数据（随状态主题一起上报）
 *
 * @param[in] eco2  二氧化碳 ppm
 * @param[in] ch2o  甲醛 ug/m3
 * @param[in] tvoc  挥发物 ug/m3
 * @param[in] pm25  PM2.5 ug/m3
 * @param[in] pm10  PM10 ug/m3
 * @param[in] valid 是否已有有效数据
 * @return 无
 */
void axk_wb2_update_air(uint16_t eco2, uint16_t ch2o, uint16_t tvoc,
                        uint16_t pm25, uint16_t pm10, bool valid);

/**
 * @brief 读取当前网络状态
 *
 * @param[out] *status 输出状态；指针不能为空
 * @return     int32_t 操作状态
 *                    - AXK_OK: 读取成功
 *                    - AXK_ERROR: 指针为空
 */
int32_t axk_wb2_get_status(axk_wb2_status_t *status);

/**
 * @brief 主动进入 BluFi 配网模式
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 已发送配网命令
 *                 - AXK_ERROR: 发送失败
 */
int32_t axk_wb2_start_provision(void);

/**
 * @brief 立即发布一次当前外设数据
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 已发送
 *                 - AXK_ERROR: MQTT 未连接或发送失败
 */
int32_t axk_wb2_publish_now(void);

/**
 * @brief 立即向状态主题发布一段文本（用于查询回执/事件）
 *
 * @param[in] text 文本内容，不能包含双引号
 * @return    int32_t 操作状态
 *                  - AXK_OK: 已发送
 *                  - AXK_ERROR: MQTT 未连接或参数非法
 */
int32_t axk_wb2_publish_text(const char *text);

/**
 * @brief 向指定主题发布一段文本
 *
 * @param[in] topic 主题，不能包含双引号
 * @param[in] text  文本内容，不能包含双引号
 * @return int32_t 操作状态
 */
int32_t axk_wb2_publish_text_to(const char *topic, const char *text);

/**
 * @brief TIM2 中断服务（软串口接收采样）
 *
 * @return 无
 */
void axk_wb2_tim2_isr(void);

/**
 * @brief TIM3 中断服务（软串口发送位时钟）
 *
 * @return 无
 */
void axk_wb2_tim3_isr(void);

/**
 * @brief EXTI0 中断服务（软串口接收起始位）
 *
 * @return 无
 */
void axk_wb2_exti0_isr(void);

#endif /* AXK_WB2_H */
