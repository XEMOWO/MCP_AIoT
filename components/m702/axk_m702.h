/**
 * @file axk_m702.h
 * @brief M702 七合一空气质量检测模组驱动（软串口接收）
 *
 * @note 模组 UART 只有 TXD 输出（9600 8N1，每 2 秒一帧 17 字节）：
 *       - STM32 RX = PB14  ← M702 TXD
 *       - 无需 TX（模组没有 RXD）
 *
 *       本工程 4 个定时器已全部占用，这里复用 WB2 的 TIM2 做 9600 采样：
 *       EXTI14 捕获起始位，TIM2 在每位中心采样。与 WB2 接收冲突时优先 WB2，
 *       M702 丢掉当前帧，2 秒后会重新输出。
 */

#ifndef AXK_M702_H
#define AXK_M702_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** @brief 软串口接收引脚端口 */
#define AXK_M702_RX_PORT GPIOB
/** @brief 软串口接收引脚（M702 TXD → STM32） */
#define AXK_M702_RX_PIN GPIO_PIN_14

/** @brief 模组波特率（固定 9600） */
#define AXK_M702_BAUD 9600U
/** @brief 一帧固定 17 字节 */
#define AXK_M702_FRAME_LEN 17U

/** @brief 最近一帧解析结果 */
typedef struct {
    bool     valid;      /**< 至少收到过一帧校验正确的数据 */
    uint16_t eco2;       /**< eCO2，单位 ppm */
    uint16_t ch2o;       /**< 甲醛，单位 ug/m3 */
    uint16_t tvoc;       /**< TVOC，单位 ug/m3 */
    uint16_t pm25;       /**< PM2.5，单位 ug/m3 */
    uint16_t pm10;       /**< PM10，单位 ug/m3 */
    int16_t  temp_x10;   /**< 温度 ×10，单位 0.1℃（可为负） */
    uint16_t hum_x10;    /**< 湿度 ×10，单位 0.1%RH */
    uint32_t timestamp;  /**< 最近一帧接收时刻（HAL_GetTick） */
} axk_m702_data_t;

/**
 * @brief 初始化 PB14 软串口接收（EXTI14 + 复用 TIM2）
 *
 * @return int32_t 0=成功
 * @note 需在 axk_wb2_init() 之后调用（TIM2 的时钟/NVIC 由 WB2 初始化）。
 */
int32_t axk_m702_init(void);

/**
 * @brief 读取最近一帧空气质量数据（任务上下文调用）
 *
 * @param[out] out 输出数据
 * @return true  已有有效数据
 * @return false 尚未收到有效帧（模组上电初期/预热中）
 */
bool axk_m702_get(axk_m702_data_t *out);

/* ------------------------- 供中断/WB2 驱动调用 ------------------------- */

/** @brief EXTI14 中断：检测起始位 */
void axk_m702_exti_isr(void);

/**
 * @brief TIM2 中断中的 M702 采样
 *
 * @return true 本次中断被 M702 消费；false M702 未在接收
 */
bool axk_m702_tim2_isr(void);

/** @brief 中止当前 M702 接收（WB2 要抢占 TIM2 时调用） */
void axk_m702_abort(void);

#ifdef __cplusplus
}
#endif

#endif /* AXK_M702_H */
