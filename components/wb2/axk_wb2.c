/**
 * @file axk_wb2.c
 * @brief Ai-WB2-01S AT 模块驱动：软串口 + Wi-Fi/MQTT/NTP/BluFi 配网
 *
 * @note 软串口 115200 8N1：
 *       - STM32 TX = PB13 → WB2 RX
 *       - STM32 RX = PA0  ← WB2 TX
 *       TX 用 TIM3 位时钟，RX 用 EXTI0 起始位 + TIM2 采样。
 */

#include "axk_wb2.h"

#include "axk_m702.h"
#include "FreeRTOS.h"
#include "task.h"
#include "stm32f1xx_hal.h"
#include "log.h"
#include <stdio.h>
#include <string.h>

/* ============================ 软串口参数 ============================ */

/** @brief 72MHz 下一个位的定时器周期数 */
#define AXK_WB2_BIT_CYCLES (72000000U / AXK_WB2_BAUD)
/** @brief 一个位的 ARR 值 */
#define AXK_WB2_BIT_ARR (AXK_WB2_BIT_CYCLES - 1U)
/** @brief 起始位后 1.5 个位的 ARR 值（采到 bit0 的中心） */
#define AXK_WB2_START_ARR ((AXK_WB2_BIT_CYCLES * 3U) / 2U - 1U)

/** @brief 发送环形缓冲大小 */
#define AXK_WB2_TX_BUF_SIZE 256U
/** @brief 接收环形缓冲大小 */
#define AXK_WB2_RX_BUF_SIZE 192U
/** @brief AT 行缓冲大小 */
#define AXK_WB2_LINE_SIZE 192U
/** @brief AT 命令缓冲大小 */
#define AXK_WB2_CMD_SIZE 224U
/** @brief JSON 缓冲大小 */
#define AXK_WB2_JSON_SIZE 128U

/* ============================ 内部状态 ============================ */

/** @brief 发送环形缓冲 */
static volatile uint8_t s_axk_wb2_tx_buf[AXK_WB2_TX_BUF_SIZE];
static volatile uint8_t s_axk_wb2_tx_head = 0;
static volatile uint8_t s_axk_wb2_tx_tail = 0;
static volatile uint8_t s_axk_wb2_tx_active = 0;
static volatile uint8_t s_axk_wb2_tx_bit = 0;
static volatile uint8_t s_axk_wb2_tx_byte = 0;

/** @brief 接收环形缓冲 */
static volatile uint8_t s_axk_wb2_rx_buf[AXK_WB2_RX_BUF_SIZE];
static volatile uint8_t s_axk_wb2_rx_head = 0;
static volatile uint8_t s_axk_wb2_rx_tail = 0;
static volatile uint8_t s_axk_wb2_rx_active = 0;
static volatile uint8_t s_axk_wb2_rx_bit = 0;
static volatile uint8_t s_axk_wb2_rx_byte = 0;

/** @brief AT 行缓冲 */
static char s_axk_wb2_line[AXK_WB2_LINE_SIZE];
static uint8_t s_axk_wb2_line_len = 0;

/** @brief 命令等待状态 */
static volatile bool s_axk_wb2_cmd_ok = false;
static volatile bool s_axk_wb2_cmd_err = false;
static const char *s_axk_wb2_cmd_expect = NULL;

/** @brief 对外状态 */
static axk_wb2_status_t s_axk_wb2_status = {0};
/** @brief 上报数据缓存 */
static struct {
    float temp;
    float hum;
    bool presence;
    bool relay;
    uint16_t eco2;
    uint16_t ch2o;
    uint16_t tvoc;
    uint16_t pm25;
    uint16_t pm10;
    bool air_valid;
} s_axk_wb2_data = {0};

/** @brief AT 状态机 */
static uint8_t s_axk_wb2_state = 0;
static uint32_t s_axk_wb2_state_tick = 0;
static uint32_t s_axk_wb2_last_pub = 0;
static uint32_t s_axk_wb2_last_ntp = 0;
static bool s_axk_wb2_wjap_queried = false;
static bool s_axk_wb2_wjap_wait = false;
static bool s_axk_wb2_subscribed = false;
static bool s_axk_wb2_selftest_done = false;
static uint32_t s_axk_wb2_last_sub = 0;
static uint32_t s_axk_wb2_last_mqtt_query = 0;
static void (*s_axk_wb2_cmd_callback)(const char *payload) = NULL;
static uint8_t s_axk_wb2_handshake_retry = 0;

/** @brief 静态命令/JSON 缓冲（避免压在任务栈上） */
static char s_axk_wb2_cmd_buf[AXK_WB2_CMD_SIZE];
static char s_axk_wb2_json_buf[AXK_WB2_JSON_SIZE];

/* ============================ 软串口发送 ============================ */

/**
 * @brief 写 TX 引脚电平
 *
 * @param[in] level 1=高，0=低
 * @return 无
 */
static void s_axk_wb2_tx_write(uint8_t level)
{
    HAL_GPIO_WritePin(AXK_WB2_TX_PORT, AXK_WB2_TX_PIN,
                      (level != 0U) ? GPIO_PIN_SET : GPIO_PIN_RESET);
}

/**
 * @brief 启动下一个字节的发送
 *
 * @return 无
 */
static void s_axk_wb2_tx_start(void)
{
    if (s_axk_wb2_tx_active != 0U) {
        return;
    }
    if (s_axk_wb2_tx_tail == s_axk_wb2_tx_head) {
        return;
    }

    s_axk_wb2_tx_byte = s_axk_wb2_tx_buf[s_axk_wb2_tx_tail];
    s_axk_wb2_tx_tail++;
    if (s_axk_wb2_tx_tail >= AXK_WB2_TX_BUF_SIZE) {
        s_axk_wb2_tx_tail = 0;
    }

    s_axk_wb2_tx_active = 1;
    s_axk_wb2_tx_bit = 0;
    s_axk_wb2_tx_write(0); /* 起始位 */
    TIM3->CNT = 0;
    TIM3->SR = ~TIM_SR_UIF;
    TIM3->CR1 |= TIM_CR1_CEN;
}

/**
 * @brief 往发送环形缓冲追加一个字节
 *
 * @param[in] data 待发送字节
 * @return int32_t 操作状态
 *                 - AXK_OK: 已加入缓冲
 *                 - AXK_ERROR: 缓冲已满
 */
static int32_t s_axk_wb2_tx_push(uint8_t data)
{
    uint8_t next = (uint8_t)((s_axk_wb2_tx_head + 1U) % AXK_WB2_TX_BUF_SIZE);

    if (next == s_axk_wb2_tx_tail) {
        return AXK_ERROR;
    }

    s_axk_wb2_tx_buf[s_axk_wb2_tx_head] = data;
    s_axk_wb2_tx_head = next;
    return AXK_OK;
}

/**
 * @brief 发送一段原始字符串
 *
 * @param[in] data 字符串
 * @return int32_t 操作状态
 *                 - AXK_OK: 已加入发送缓冲
 *                 - AXK_ERROR: 参数非法或缓冲满
 */
static int32_t s_axk_wb2_send_raw(const char *data)
{
    uint32_t start;

    if (data == NULL) {
        return AXK_ERROR;
    }

    start = HAL_GetTick();
    while (*data != '\0') {
        int32_t ret;

        /* 在临界区里尝试写入一个字节；如果环形缓冲满，先退出临界区
         * 等待 TIM3 把旧数据发出去，避免长命令（如 sys=query）被截断。 */
        taskENTER_CRITICAL();
        ret = s_axk_wb2_tx_push((uint8_t)*data);
        s_axk_wb2_tx_start();
        taskEXIT_CRITICAL();

        if (ret == AXK_OK) {
            data++;
        } else {
            if ((HAL_GetTick() - start) > 300U) {
                return AXK_ERROR;
            }
            vTaskDelay(pdMS_TO_TICKS(1));
        }
    }

    taskENTER_CRITICAL();
    s_axk_wb2_tx_start();
    taskEXIT_CRITICAL();
    return AXK_OK;
}

/**
 * @brief 发送一条 AT 命令（自动追加 \r\n）
 *
 * @param[in] cmd 命令字符串
 * @return int32_t 操作状态
 *                 - AXK_OK: 已加入发送缓冲
 *                 - AXK_ERROR: 参数非法或缓冲满
 */
static int32_t s_axk_wb2_send_cmd(const char *cmd)
{
    int32_t ret = AXK_OK;

    if (cmd != NULL) {
        log_info("[WB2] TX: %s", cmd);
    }

    ret = s_axk_wb2_send_raw(cmd);
    if (ret == AXK_OK) {
        ret = s_axk_wb2_send_raw("\r\n");
    }
    return ret;
}

/* ============================ AT 行解析 ============================ */

/**
 * @brief 解析 MQTT 下行消息
 *
 * @param[in] line 收到的整行
 * @return 无
 */
static void s_axk_wb2_handle_subrecv(const char *line);

/**
 * @brief 处理一行 AT 返回/URC
 *
 * @param[in] line 行内容（已去掉 \r\n）
 * @return 无
 */
static void s_axk_wb2_handle_line(const char *line)
{
    log_info("[WB2] RX: %s", line);
    s_axk_wb2_handle_subrecv(line);

    if (strstr(line, "WIFI_GOT_IP") != NULL || strstr(line, "WIFI GOT IP") != NULL) {
        s_axk_wb2_status.WIFI_CONNECTED = true;
        s_axk_wb2_status.WIFI_GOT_IP = true;
        s_axk_wb2_status.PROVISIONING = false;
    } else if (strstr(line, "WIFI_CONNECT") != NULL || strstr(line, "WIFI CONNECTED") != NULL) {
        s_axk_wb2_status.WIFI_CONNECTED = true;
    } else if (strstr(line, "WIFI_DISCONNECT") != NULL || strstr(line, "WIFI DISCONNECT") != NULL) {
        s_axk_wb2_status.WIFI_CONNECTED = false;
        s_axk_wb2_status.WIFI_GOT_IP = false;
        s_axk_wb2_status.MQTT_CONNECTED = false;
    } else if (strstr(line, "No AP") != NULL) {
        s_axk_wb2_status.WIFI_CONNECTED = false;
        s_axk_wb2_status.WIFI_GOT_IP = false;
    } else if (strstr(line, "AT+WJAP:") != NULL) {
        /* 模块未连接时返回 AT+WJAP:<error>，不能当成已获取 IP */
        s_axk_wb2_status.WIFI_CONNECTED = false;
        s_axk_wb2_status.WIFI_GOT_IP = false;
    }

    if (strstr(line, "ALREADY SUBSCRIBE") != NULL) {
        s_axk_wb2_subscribed = true;
        s_axk_wb2_cmd_ok = true;
    }

    if (strstr(line, "+MQTT:3,") != NULL) {
        /* 只有查询到 MQTT 状态 3 才算真正连上；+EVENT:MQTT_CONNECT 可能只是开始连接 */
        s_axk_wb2_status.MQTT_CONNECTED = true;
    } else if (strstr(line, "MQTT_DISCONNECT") != NULL || strstr(line, "MQTTDISCONNECTED") != NULL) {
        s_axk_wb2_status.MQTT_CONNECTED = false;
        s_axk_wb2_subscribed = false;
        s_axk_wb2_selftest_done = false;
    }

    if (strstr(line, "+CIPSTA:ip:") != NULL) {
        const char *p = strstr(line, "ip:\"");
        if (p != NULL) {
            p += 4;
            size_t i = 0;
            while (p[i] != '\0' && p[i] != '"' && i < sizeof(s_axk_wb2_status.IP) - 1U) {
                s_axk_wb2_status.IP[i] = p[i];
                i++;
            }
            s_axk_wb2_status.IP[i] = '\0';
            if (strcmp(s_axk_wb2_status.IP, "0.0.0.0") != 0) {
                s_axk_wb2_status.WIFI_CONNECTED = true;
                s_axk_wb2_status.WIFI_GOT_IP = true;
            }
        }
    }

    if (strstr(line, "+CIPSNTPTIME:") != NULL || strstr(line, "+SNTPTIME:") != NULL) {
        const char *p = strchr(line, ':');
        if (p != NULL) {
            p++;
            while (*p == ' ') {
                p++;
            }
            strncpy(s_axk_wb2_status.NTP_TIME, p, sizeof(s_axk_wb2_status.NTP_TIME) - 1U);
            s_axk_wb2_status.NTP_TIME[sizeof(s_axk_wb2_status.NTP_TIME) - 1U] = '\0';
        }
    }

    if (s_axk_wb2_wjap_wait) {
        if (strstr(line, "AT+WJAP:") != NULL || strstr(line, "No AP") != NULL ||
            strstr(line, "ERROR") != NULL || strcmp(line, "OK") == 0) {
            s_axk_wb2_wjap_wait = false;
        } else if (line[0] != '\0' && strstr(line, "Unknown cmd") == NULL) {
            /* 2328 固件在已连接时 AT+WJAP? 返回 RSSI（如 28.91）；
             * 其他固件可能返回 SSID/其他信息，只要不是明确错误就按已连接处理 */
            s_axk_wb2_status.WIFI_CONNECTED = true;
            s_axk_wb2_status.WIFI_GOT_IP = true;
            s_axk_wb2_status.PROVISIONING = false;
        }
    }

    if (strstr(line, "AT+WCONFIG:63") != NULL) {
        /* 已经连上 Wi-Fi 时再进配网会返回 63，按已连接处理 */
        s_axk_wb2_status.WIFI_CONNECTED = true;
        s_axk_wb2_status.WIFI_GOT_IP = true;
        s_axk_wb2_status.PROVISIONING = false;
    }

    if (s_axk_wb2_cmd_expect != NULL && strstr(line, s_axk_wb2_cmd_expect) != NULL) {
        s_axk_wb2_cmd_ok = true;
    }
    if (strstr(line, "ERROR") != NULL || strstr(line, "Unknown cmd") != NULL) {
        s_axk_wb2_cmd_err = true;
    }
}

/**
 * @brief 设置 MQTT 下行命令回调
 *
 * @param[in] cb 回调函数，参数为 payload；传 NULL 取消
 * @return 无
 */
void axk_wb2_set_cmd_callback(void (*cb)(const char *payload))
{
    s_axk_wb2_cmd_callback = cb;
}

/**
 * @brief 解析 +MQTTSUBRECV:<link>,"topic",<len>,<payload>
 *
 * @param[in] line 收到的整行
 * @return 无
 */
static void s_axk_wb2_handle_subrecv(const char *line)
{
    const char *p = strstr(line, "+MQTTSUBRECV:");
    const char *q1 = NULL;
    const char *q2 = NULL;
    const char *c = NULL;
    unsigned int len = 0;
    bool has_len = false;
    char payload[160];
    size_t n = 0;

    /* 2328 固件实际用的接收格式：
     * +EVENT:MQTT_SUB,<topic>,<len>,<payload> */
    if (p == NULL) {
        p = strstr(line, "+EVENT:MQTT_SUB,");
        if (p != NULL) {
            unsigned int ev_len = 0;
            bool ev_has_len = false;

            log_info("[MQTT RX] raw: %s", line);
            p += 16; /* strlen("+EVENT:MQTT_SUB,") */
            c = strchr(p, ',');
            if (c == NULL) {
                log_warn("[MQTT RX] unparsed: %s", line);
                return;
            }
            c++;
            while (*c >= '0' && *c <= '9') {
                ev_len = (ev_len * 10U) + (unsigned int)(*c - '0');
                ev_has_len = true;
                c++;
            }
            if (*c == ',') {
                c++;
            }

            n = strlen(c);
            if (ev_has_len && ev_len < n) {
                n = ev_len;
            }
            if (n >= sizeof(payload)) {
                n = sizeof(payload) - 1U;
            }
            memcpy(payload, c, n);
            payload[n] = '\0';
            while (n > 0U && (payload[n - 1U] == '"' || payload[n - 1U] == '\r')) {
                payload[--n] = '\0';
            }
            if (payload[0] == '"') {
                memmove(payload, payload + 1, strlen(payload) + 1U);
            }
            log_info("[MQTT RX] payload: %s", payload);
            if (s_axk_wb2_cmd_callback != NULL) {
                s_axk_wb2_cmd_callback(payload);
            }
            return;
        }
    }

    if (p == NULL) {
        p = strstr(line, "+MQTTSUBREVC:"); /* 部分固件拼写为 SUBREVC */
    }
    if (p == NULL) {
        return;
    }

    log_info("[MQTT RX] raw: %s", line);

    p = strchr(p, ':');
    if (p == NULL) {
        log_warn("[MQTT RX] unparsed: %s", line);
        return;
    }
    p++;

    q1 = strchr(p, '"');
    if (q1 == NULL) {
        log_warn("[MQTT RX] unparsed: %s", line);
        return;
    }
    q1++;
    q2 = strchr(q1, '"');
    if (q2 == NULL) {
        log_warn("[MQTT RX] unparsed: %s", line);
        return;
    }
    c = strchr(q2, ',');
    if (c == NULL) {
        log_warn("[MQTT RX] unparsed: %s", line);
        return;
    }
    c++;
    while (*c == ' ') {
        c++;
    }
    while (*c >= '0' && *c <= '9') {
        len = (len * 10U) + (unsigned int)(*c - '0');
        has_len = true;
        c++;
    }
    if (*c == ',') {
        c++;
    }

    n = strlen(c);
    if (has_len && len < n) {
        n = len;
    }
    if (n >= sizeof(payload)) {
        n = sizeof(payload) - 1U;
    }
    memcpy(payload, c, n);
    payload[n] = '\0';

    /* 去掉可能带的引号和换行 */
    while (n > 0U && (payload[n - 1U] == '"' || payload[n - 1U] == '\r')) {
        payload[--n] = '\0';
    }
    if (payload[0] == '"') {
        memmove(payload, payload + 1, strlen(payload) + 1U);
    }

    log_info("[MQTT RX] payload: %s", payload);
    if (s_axk_wb2_cmd_callback != NULL) {
        s_axk_wb2_cmd_callback(payload);
    }
}

/**
 * @brief 处理软串口收到的数据，拼成完整行
 *
 * @return 无
 */
void axk_wb2_poll(void)
{
    while (s_axk_wb2_rx_tail != s_axk_wb2_rx_head) {
        uint8_t ch = s_axk_wb2_rx_buf[s_axk_wb2_rx_tail];
        s_axk_wb2_rx_tail++;
        if (s_axk_wb2_rx_tail >= AXK_WB2_RX_BUF_SIZE) {
            s_axk_wb2_rx_tail = 0;
        }

        if (ch == '\r') {
            continue;
        }
        if (ch == '\n') {
            s_axk_wb2_line[s_axk_wb2_line_len] = '\0';
            if (s_axk_wb2_line_len > 0U) {
                s_axk_wb2_handle_line(s_axk_wb2_line);
            }
            s_axk_wb2_line_len = 0;
            continue;
        }

        if (s_axk_wb2_line_len < (AXK_WB2_LINE_SIZE - 1U)) {
            s_axk_wb2_line[s_axk_wb2_line_len] = (char)ch;
            s_axk_wb2_line_len++;
        } else {
            /* 行太长，丢弃并重新同步 */
            s_axk_wb2_line_len = 0;
        }
    }
}

/**
 * @brief 发送 AT 命令并等待指定返回
 *
 * @param[in] cmd         命令字符串
 * @param[in] expect      期望出现的子串（如 "OK"）
 * @param[in] timeout_ms  超时时间
 * @return int32_t 操作状态
 *                 - AXK_OK: 收到期望返回
 *                 - AXK_ERROR: 超时或返回 ERROR
 * @note 会阻塞调用任务，只能在调度器启动后的任务里调用
 */
static int32_t s_axk_wb2_cmd(const char *cmd, const char *expect, uint32_t timeout_ms)
{
    uint32_t start = 0;

    s_axk_wb2_cmd_ok = false;
    s_axk_wb2_cmd_err = false;
    s_axk_wb2_cmd_expect = expect;

    if (s_axk_wb2_send_cmd(cmd) != AXK_OK) {
        s_axk_wb2_cmd_expect = NULL;
        return AXK_ERROR;
    }

    start = HAL_GetTick();
    while ((HAL_GetTick() - start) < timeout_ms) {
        axk_wb2_poll();
        if (s_axk_wb2_cmd_ok) {
            s_axk_wb2_cmd_expect = NULL;
            return AXK_OK;
        }
        if (s_axk_wb2_cmd_err) {
            s_axk_wb2_cmd_expect = NULL;
            return AXK_ERROR;
        }
        vTaskDelay(pdMS_TO_TICKS(10));
    }

    s_axk_wb2_cmd_expect = NULL;
    return AXK_ERROR;
}

/* ============================ 状态机 ============================ */

/**
 * @brief 发布当前外设数据
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 已发送
 *                 - AXK_ERROR: MQTT 未连接或发送失败
 */
int32_t axk_wb2_publish_now(void)
{
    int t10 = 0;
    int h10 = 0;
    int t_neg = 0;
    int h_neg = 0;
    int n = 0;

    if (!s_axk_wb2_status.MQTT_CONNECTED) {
        return AXK_ERROR;
    }

    t_neg = (s_axk_wb2_data.temp < 0.0f);
    t10 = (int)((t_neg ? -s_axk_wb2_data.temp : s_axk_wb2_data.temp) * 10.0f + 0.5f);
    h_neg = (s_axk_wb2_data.hum < 0.0f);
    h10 = (int)((h_neg ? -s_axk_wb2_data.hum : s_axk_wb2_data.hum) * 10.0f + 0.5f);

    /* 2328 的 MQTT 发布格式是 AT+MQTTPUB=<topic>,<qos>,<retain>,<payload>，
     * payload 里用分号分隔，避免 JSON 逗号被 AT 解析拆开 */
    n = snprintf(s_axk_wb2_json_buf, sizeof(s_axk_wb2_json_buf),
             "SHT30_temp=%s%d.%d;SHT30_hum=%s%d.%d;presence=%d;relay=%d",
             t_neg ? "-" : "", t10 / 10, t10 % 10,
             h_neg ? "-" : "", h10 / 10, h10 % 10,
             s_axk_wb2_data.presence ? 1 : 0,
             s_axk_wb2_data.relay ? 1 : 0);

    /* 追加 M702 七合一空气质量（MQTT 统一用英文键名） */
    if (s_axk_wb2_data.air_valid && n > 0 && (size_t)n < sizeof(s_axk_wb2_json_buf)) {
        snprintf(s_axk_wb2_json_buf + n, sizeof(s_axk_wb2_json_buf) - (size_t)n,
                 ";eco2=%u;ch2o=%u;tvoc=%u;pm25=%u;pm10=%u",
                 (unsigned)s_axk_wb2_data.eco2,
                 (unsigned)s_axk_wb2_data.ch2o,
                 (unsigned)s_axk_wb2_data.tvoc,
                 (unsigned)s_axk_wb2_data.pm25,
                 (unsigned)s_axk_wb2_data.pm10);
    }

    snprintf(s_axk_wb2_cmd_buf, sizeof(s_axk_wb2_cmd_buf),
             "AT+MQTTPUB=%s,0,0,\"%s\"",
             AXK_WB2_MQTT_TOPIC, s_axk_wb2_json_buf);

    return s_axk_wb2_send_cmd(s_axk_wb2_cmd_buf);
}

/**
 * @brief 立即向状态主题发布一段文本
 *
 * @param[in] text 文本内容，不能包含双引号
 * @return    int32_t 操作状态
 *                  - AXK_OK: 已发送
 *                  - AXK_ERROR: MQTT 未连接或参数非法
 */
int32_t axk_wb2_publish_text_to(const char *topic, const char *text)
{
    if (topic == NULL || text == NULL || !s_axk_wb2_status.MQTT_CONNECTED) {
        return AXK_ERROR;
    }

    snprintf(s_axk_wb2_cmd_buf, sizeof(s_axk_wb2_cmd_buf),
             "AT+MQTTPUB=%s,0,0,\"%s\"", topic, text);
    log_info("[WB2] publish %s: %s", topic, text);
    return s_axk_wb2_send_cmd(s_axk_wb2_cmd_buf);
}

int32_t axk_wb2_publish_text(const char *text)
{
    return axk_wb2_publish_text_to(AXK_WB2_MQTT_TOPIC, text);
}

/**
 * @brief 进入 BluFi 配网
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 已发送配网命令
 *                 - AXK_ERROR: 发送失败
 */
int32_t axk_wb2_start_provision(void)
{
    if (s_axk_wb2_status.WIFI_GOT_IP) {
        return AXK_OK;
    }

    s_axk_wb2_status.PROVISIONING = true;
    log_info("[WB2] enter BluFi provisioning");
    if (s_axk_wb2_cmd("AT+WCONFIG=2", "OK", 1500U) == AXK_OK) {
        return AXK_OK;
    }

    log_warn("[WB2] BluFi unsupported, try SmartConfig");
    return s_axk_wb2_cmd("AT+WCONFIG=1", "OK", 1500U);
}

/**
 * @brief AT 状态机
 *
 * @return 无
 */
void axk_wb2_tick(void)
{
    uint32_t now = HAL_GetTick();

    if (!s_axk_wb2_status.INITIALIZED) {
        return;
    }

    switch (s_axk_wb2_state) {
    case 0:
        /* 等模块启动，握手 */
        if ((now - s_axk_wb2_state_tick) < 1000U) {
            return;
        }
        if (s_axk_wb2_cmd("ATE0", "OK", 1000U) != AXK_OK) {
            s_axk_wb2_handshake_retry++;
            if (s_axk_wb2_handshake_retry == 3U) {
                log_error("[WB2] no AT response: PA0 idle=%d, check 3V3/EN/TX-RX",
                          (int)HAL_GPIO_ReadPin(AXK_WB2_RX_PORT, AXK_WB2_RX_PIN));
            }
            s_axk_wb2_state_tick = now;
            return;
        }
        if (s_axk_wb2_cmd("AT", "OK", 1000U) == AXK_OK) {
            (void)s_axk_wb2_cmd("AT+GMR", "OK", 1000U);
            (void)s_axk_wb2_cmd("AT+WMODE=1,1", "OK", 1000U);
            (void)s_axk_wb2_cmd("AT+WAUTOCONN=1", "OK", 1000U);
            log_info("[WB2] AT handshake OK");
            s_axk_wb2_state = 1;
            s_axk_wb2_state_tick = now;
            s_axk_wb2_wjap_queried = false;
        } else {
            s_axk_wb2_state_tick = now;
        }
        break;

    case 1:
        if (s_axk_wb2_status.WIFI_GOT_IP) {
            (void)s_axk_wb2_cmd("AT+WCONFIG=0", "OK", 500U);
            (void)s_axk_wb2_cmd("AT+WAUTOCONN=1", "OK", 1000U);
            log_info("[WB2] Wi-Fi ready, IP=%s", s_axk_wb2_status.IP);
            s_axk_wb2_state = 2;
            s_axk_wb2_state_tick = now;
            break;
        }
        if (!s_axk_wb2_wjap_queried && (now - s_axk_wb2_state_tick) > 1000U) {
            s_axk_wb2_wjap_queried = true;
            s_axk_wb2_wjap_wait = true;
            (void)s_axk_wb2_send_cmd("AT+WJAP?");
            (void)s_axk_wb2_send_cmd("AT+CIPSTA?");
        }
        if (!s_axk_wb2_status.PROVISIONING && (now - s_axk_wb2_state_tick) > 15000U) {
            (void)axk_wb2_start_provision();
            s_axk_wb2_state_tick = now;
        }
        break;

    case 2:
        /* 2328 固件使用旧版 SNTP 指令：SNTPTIMECFG / SNTPINTV / SNTPTIME */
        snprintf(s_axk_wb2_cmd_buf, sizeof(s_axk_wb2_cmd_buf),
                 "AT+SNTPTIMECFG=1,8,%s", AXK_WB2_NTP_HOST);
        (void)s_axk_wb2_cmd(s_axk_wb2_cmd_buf, "OK", 2000U);
        (void)s_axk_wb2_cmd("AT+SNTPINTV=60", "OK", 1000U);
        (void)s_axk_wb2_send_cmd("AT+SNTPTIME?");
        s_axk_wb2_last_ntp = now;
        s_axk_wb2_last_mqtt_query = now;
        s_axk_wb2_state = 3;
        s_axk_wb2_state_tick = now;
        break;

    case 3:
        if (s_axk_wb2_status.MQTT_CONNECTED) {
            log_info("[WB2] MQTT connected");
            s_axk_wb2_state = 4;
            s_axk_wb2_state_tick = now;
            break;
        }
        if ((now - s_axk_wb2_last_mqtt_query) >= 1000U) {
            s_axk_wb2_last_mqtt_query = now;
            (void)s_axk_wb2_send_cmd("AT+MQTT?");
        }
        if ((now - s_axk_wb2_state_tick) > 20000U) {
            /* 2328 的 MQTT 是 AT+MQTT=<key>,<value> 逐项配置，再 AT+MQTT 连接 */
            (void)s_axk_wb2_send_cmd("AT+MQTT=1," AXK_WB2_MQTT_HOST);
            snprintf(s_axk_wb2_cmd_buf, sizeof(s_axk_wb2_cmd_buf),
                     "AT+MQTT=2,%d", AXK_WB2_MQTT_PORT);
            (void)s_axk_wb2_send_cmd(s_axk_wb2_cmd_buf);
            (void)s_axk_wb2_send_cmd("AT+MQTT=3,1");
            (void)s_axk_wb2_send_cmd("AT+MQTT=4," AXK_WB2_MQTT_CLIENT);
            (void)s_axk_wb2_send_cmd("AT+MQTT=5,user");
            (void)s_axk_wb2_send_cmd("AT+MQTT=6,pass");
            (void)s_axk_wb2_send_cmd("AT+MQTT");
            (void)s_axk_wb2_send_cmd("AT+MQTT?");
            log_info("[WB2] MQTT connect requested");
            s_axk_wb2_state_tick = now;
        }
        break;

    case 4:
        if (!s_axk_wb2_status.MQTT_CONNECTED) {
            s_axk_wb2_state = 3;
            s_axk_wb2_state_tick = now;
            break;
        }
        if (!s_axk_wb2_subscribed && (now - s_axk_wb2_last_sub) >= 5000U) {
            snprintf(s_axk_wb2_cmd_buf, sizeof(s_axk_wb2_cmd_buf),
                     "AT+MQTTSUB=%s,0", AXK_WB2_MQTT_CMD_TOPIC);
            if (s_axk_wb2_cmd(s_axk_wb2_cmd_buf, "OK", 1000U) == AXK_OK) {
                s_axk_wb2_subscribed = true;
                log_info("[WB2] MQTT subscribe OK: %s", AXK_WB2_MQTT_CMD_TOPIC);
            } else {
                log_warn("[WB2] MQTT subscribe failed, retry");
            }
            s_axk_wb2_last_sub = now;
        }

        /* 订阅成功后自己往 cmd 主题发一条 selftest，验证收发链路 */
        if (s_axk_wb2_subscribed && !s_axk_wb2_selftest_done) {
            snprintf(s_axk_wb2_cmd_buf, sizeof(s_axk_wb2_cmd_buf),
                     "AT+MQTTPUB=%s,0,0,\"selftest\"", AXK_WB2_MQTT_CMD_TOPIC);
            (void)s_axk_wb2_send_cmd(s_axk_wb2_cmd_buf);
            s_axk_wb2_selftest_done = true;
            log_info("[WB2] MQTT selftest published");
        }

        if ((now - s_axk_wb2_last_pub) >= 5000U) {
            s_axk_wb2_last_pub = now;
            if (axk_wb2_publish_now() == AXK_OK) {
                log_info("[WB2] publish: %s", s_axk_wb2_json_buf);
            }
        }
        if ((now - s_axk_wb2_last_ntp) >= 60000U) {
            s_axk_wb2_last_ntp = now;
            (void)s_axk_wb2_send_cmd("AT+SNTPTIME?");
        }
        break;

    default:
        s_axk_wb2_state = 0;
        s_axk_wb2_state_tick = now;
        break;
    }
}

/* ============================ 初始化/接口 ============================ */

/**
 * @brief 初始化软串口和状态机
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 初始化成功
 */
int32_t axk_wb2_init(void)
{
    GPIO_InitTypeDef gpio_init = {0};

    __HAL_RCC_GPIOA_CLK_ENABLE();
    __HAL_RCC_GPIOB_CLK_ENABLE();
    __HAL_RCC_TIM2_CLK_ENABLE();
    __HAL_RCC_TIM3_CLK_ENABLE();
    __HAL_RCC_AFIO_CLK_ENABLE();

    /* TX 空闲高电平 */
    gpio_init.Pin = AXK_WB2_TX_PIN;
    gpio_init.Mode = GPIO_MODE_OUTPUT_PP;
    gpio_init.Pull = GPIO_NOPULL;
    gpio_init.Speed = GPIO_SPEED_FREQ_HIGH;
    HAL_GPIO_Init(AXK_WB2_TX_PORT, &gpio_init);
    s_axk_wb2_tx_write(1);

    /* RX 上拉输入 + EXTI0 下降沿 */
    gpio_init.Pin = AXK_WB2_RX_PIN;
    gpio_init.Mode = GPIO_MODE_INPUT;
    gpio_init.Pull = GPIO_PULLUP;
    HAL_GPIO_Init(AXK_WB2_RX_PORT, &gpio_init);

    HAL_NVIC_SetPriority(EXTI0_IRQn, 4, 0);
    HAL_NVIC_EnableIRQ(EXTI0_IRQn);

    /* EXTI0 映射到 PA0（EXTICR1 的 EXTI0 字段写 0 即 PA） */
    AFIO->EXTICR[0] &= ~0x0FU;
    EXTI->FTSR |= EXTI_FTSR_TR0;
    EXTI->RTSR &= ~EXTI_RTSR_TR0;
    EXTI->PR = EXTI_PR_PR0;
    EXTI->IMR |= EXTI_IMR_MR0;

    /* TIM2：接收采样 */
    TIM2->PSC = 0;
    TIM2->ARR = AXK_WB2_BIT_ARR;
    TIM2->DIER = TIM_DIER_UIE;
    TIM2->EGR = TIM_EGR_UG;
    TIM2->SR = 0;
    TIM2->CR1 = 0;
    HAL_NVIC_SetPriority(TIM2_IRQn, 4, 0);
    HAL_NVIC_EnableIRQ(TIM2_IRQn);

    /* TIM3：发送位时钟 */
    TIM3->PSC = 0;
    TIM3->ARR = AXK_WB2_BIT_ARR;
    TIM3->DIER = TIM_DIER_UIE;
    TIM3->EGR = TIM_EGR_UG;
    TIM3->SR = 0;
    TIM3->CR1 = 0;
    HAL_NVIC_SetPriority(TIM3_IRQn, 4, 0);
    HAL_NVIC_EnableIRQ(TIM3_IRQn);

    memset(&s_axk_wb2_status, 0, sizeof(s_axk_wb2_status));
    s_axk_wb2_status.INITIALIZED = true;
    s_axk_wb2_state = 0;
    s_axk_wb2_state_tick = HAL_GetTick();
    s_axk_wb2_last_pub = 0;
    s_axk_wb2_last_ntp = 0;

    log_info("[WB2] soft uart init: PA0 idle=%d",
             (int)HAL_GPIO_ReadPin(AXK_WB2_RX_PORT, AXK_WB2_RX_PIN));
    return AXK_OK;
}

/**
 * @brief 更新待上报的外设数据
 *
 * @param[in] temp     温度
 * @param[in] hum      湿度
 * @param[in] presence 雷达是否有人
 * @param[in] relay    继电器是否吸合
 * @return 无
 */
void axk_wb2_update_data(float temp, float hum, bool presence, bool relay)
{
    s_axk_wb2_data.temp = temp;
    s_axk_wb2_data.hum = hum;
    s_axk_wb2_data.presence = presence;
    s_axk_wb2_data.relay = relay;
}

/**
 * @brief 更新 M702 空气质量数据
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
                        uint16_t pm25, uint16_t pm10, bool valid)
{
    s_axk_wb2_data.eco2 = eco2;
    s_axk_wb2_data.ch2o = ch2o;
    s_axk_wb2_data.tvoc = tvoc;
    s_axk_wb2_data.pm25 = pm25;
    s_axk_wb2_data.pm10 = pm10;
    s_axk_wb2_data.air_valid = valid;
}

/**
 * @brief 读取网络状态
 *
 * @param[out] *status 输出状态；指针不能为空
 * @return     int32_t 操作状态
 *                    - AXK_OK: 读取成功
 *                    - AXK_ERROR: 指针为空
 */
int32_t axk_wb2_get_status(axk_wb2_status_t *status)
{
    if (status == NULL) {
        return AXK_ERROR;
    }

    *status = s_axk_wb2_status;
    return AXK_OK;
}

/* ============================ 中断服务 ============================ */

/**
 * @brief 查询软串口是否正在接收
 *
 * @return true=正在接收
 */
bool axk_wb2_rx_is_active(void)
{
    return (s_axk_wb2_rx_active != 0U);
}

/**
 * @brief TIM3 中断：发送一个位
 *
 * @return 无
 */
void axk_wb2_tim3_isr(void)
{
    if ((TIM3->SR & TIM_SR_UIF) == 0U) {
        return;
    }
    TIM3->SR = ~TIM_SR_UIF;

    if (s_axk_wb2_tx_active == 0U) {
        TIM3->CR1 &= ~TIM_CR1_CEN;
        return;
    }

    if (s_axk_wb2_tx_bit < 8U) {
        s_axk_wb2_tx_write((uint8_t)((s_axk_wb2_tx_byte >> s_axk_wb2_tx_bit) & 0x01U));
        s_axk_wb2_tx_bit++;
    } else if (s_axk_wb2_tx_bit == 8U) {
        s_axk_wb2_tx_write(1); /* 停止位 */
        s_axk_wb2_tx_bit++;
    } else {
        s_axk_wb2_tx_bit = 0;
        if (s_axk_wb2_tx_tail != s_axk_wb2_tx_head) {
            s_axk_wb2_tx_byte = s_axk_wb2_tx_buf[s_axk_wb2_tx_tail];
            s_axk_wb2_tx_tail++;
            if (s_axk_wb2_tx_tail >= AXK_WB2_TX_BUF_SIZE) {
                s_axk_wb2_tx_tail = 0;
            }
            s_axk_wb2_tx_write(0); /* 下一字节起始位 */
        } else {
            s_axk_wb2_tx_active = 0;
            TIM3->CR1 &= ~TIM_CR1_CEN;
        }
    }
}

/**
 * @brief EXTI0 中断：检测到起始位，启动 TIM2 采样
 *
 * @return 无
 */
void axk_wb2_exti0_isr(void)
{
    if (s_axk_wb2_rx_active != 0U) {
        return;
    }

    /* WB2 优先使用 TIM2：中止可能正在进行的 M702 软串口接收 */
    axk_m702_abort();

    s_axk_wb2_rx_active = 1;
    s_axk_wb2_rx_bit = 0;
    s_axk_wb2_rx_byte = 0;

    EXTI->IMR &= ~EXTI_IMR_MR0; /* 接收期间屏蔽起始位 */
    TIM2->ARR = AXK_WB2_START_ARR;
    TIM2->CNT = 0;
    TIM2->SR = ~TIM_SR_UIF;
    TIM2->CR1 |= TIM_CR1_CEN;
}

/**
 * @brief TIM2 中断：在每一位的中心采样
 *
 * @return 无
 */
void axk_wb2_tim2_isr(void)
{
    uint8_t bit = 0;

    if ((TIM2->SR & TIM_SR_UIF) == 0U) {
        return;
    }
    TIM2->SR = ~TIM_SR_UIF;

    if (s_axk_wb2_rx_active == 0U) {
        /* TIM2 空闲时由 M702 的 9600 软串口复用；无人使用时停表 */
        if (!axk_m702_tim2_isr()) {
            TIM2->CR1 &= ~TIM_CR1_CEN;
        }
        return;
    }

    bit = (HAL_GPIO_ReadPin(AXK_WB2_RX_PORT, AXK_WB2_RX_PIN) == GPIO_PIN_SET) ? 1U : 0U;
    if (bit != 0U) {
        s_axk_wb2_rx_byte |= (uint8_t)(1U << s_axk_wb2_rx_bit);
    }

    if (s_axk_wb2_rx_bit < 7U) {
        s_axk_wb2_rx_bit++;
        TIM2->ARR = AXK_WB2_BIT_ARR;
    } else {
        uint8_t next = (uint8_t)((s_axk_wb2_rx_head + 1U) % AXK_WB2_RX_BUF_SIZE);
        if (next != s_axk_wb2_rx_tail) {
            s_axk_wb2_rx_buf[s_axk_wb2_rx_head] = s_axk_wb2_rx_byte;
            s_axk_wb2_rx_head = next;
        }
        s_axk_wb2_rx_active = 0;
        TIM2->CR1 &= ~TIM_CR1_CEN;
        EXTI->PR = EXTI_PR_PR0;
        EXTI->IMR |= EXTI_IMR_MR0;
    }
}
