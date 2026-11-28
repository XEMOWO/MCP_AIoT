/**
 * @file axk_m702.c
 * @brief M702 七合一空气质量检测模组驱动（软串口接收）
 *
 * @note 9600 8N1，帧格式（17 字节）：
 *       B1  0x3C
 *       B2  0x02
 *       B3-B4   eCO2   (高字节在前)
 *       B5-B6   eCH2O
 *       B7-B8   TVOC
 *       B9-B10  PM2.5
 *       B11-B12 PM10
 *       B13     温度整数（bit7=1 表示负数）
 *       B14     温度小数
 *       B15     湿度整数
 *       B16     湿度小数
 *       B17     B1..B16 累加和低 8 位
 *
 *       本工程没有空闲定时器，复用 WB2 的 TIM2 采样：
 *       EXTI14 起始位 → TIM2 在每位中心采样 → 收完 1 字节重新开 EXTI14。
 *       与 WB2 接收冲突时由 WB2 抢占 TIM2，本模块丢弃当前帧。
 */

#include "axk_m702.h"

#include "main.h"
#include "axk_wb2.h"
#include <string.h>

/* ============================ 软串口参数 ============================ */

/** @brief 72MHz 下一个位的定时器周期数（9600 → 7500） */
#define AXK_M702_BIT_CYCLES (72000000U / AXK_M702_BAUD)
/** @brief 一个位的 ARR 值 */
#define AXK_M702_BIT_ARR (AXK_M702_BIT_CYCLES - 1U)
/** @brief 起始位后 1.5 个位的 ARR 值（采到 bit0 的中心） */
#define AXK_M702_START_ARR ((AXK_M702_BIT_CYCLES * 3U) / 2U - 1U)

/** @brief EXTI14 在 EXTI15_10 中断组内的位 */
#define AXK_M702_EXTI_LINE EXTI_IMR_MR14
/** @brief AFIO->EXTICR[3] 中 EXTI14 的字段偏移 */
#define AXK_M702_EXTICR_FIELD (0xFU << 8)
/** @brief EXTI14 选择 GPIOB */
#define AXK_M702_EXTICR_PORTB (0x1U << 8)

/* ============================ 内部状态 ============================ */

/** @brief 当前是否正在接收一个字节 */
static volatile uint8_t s_axk_m702_rx_active = 0;
/** @brief 当前字节已采样位数 */
static volatile uint8_t s_axk_m702_rx_bit = 0;
/** @brief 当前字节值 */
static volatile uint8_t s_axk_m702_rx_byte = 0;

/** @brief 帧缓存 */
static uint8_t s_axk_m702_frame[AXK_M702_FRAME_LEN];
/** @brief 帧缓存写入位置 */
static uint8_t s_axk_m702_frame_idx = 0;

/** @brief 最近一帧有效数据 */
static volatile axk_m702_data_t s_axk_m702_data;

/* ============================ 帧解析 ============================ */

/**
 * @brief 校验并保存一帧数据（中断上下文）
 *
 * @param[in] frame 17 字节帧
 * @return 无
 */
static void axk_m702_store_frame(const uint8_t *frame)
{
    uint8_t sum = 0;
    uint8_t i;

    for (i = 0; i < (AXK_M702_FRAME_LEN - 1U); i++) {
        sum = (uint8_t)(sum + frame[i]);
    }
    if (sum != frame[AXK_M702_FRAME_LEN - 1U]) {
        return;
    }

    s_axk_m702_data.eco2 = (uint16_t)(((uint16_t)frame[2] << 8) | frame[3]);
    s_axk_m702_data.ch2o = (uint16_t)(((uint16_t)frame[4] << 8) | frame[5]);
    s_axk_m702_data.tvoc = (uint16_t)(((uint16_t)frame[6] << 8) | frame[7]);
    s_axk_m702_data.pm25 = (uint16_t)(((uint16_t)frame[8] << 8) | frame[9]);
    s_axk_m702_data.pm10 = (uint16_t)(((uint16_t)frame[10] << 8) | frame[11]);

    {
        uint8_t t_int = (uint8_t)(frame[12] & 0x7FU);
        uint8_t t_dec = (uint8_t)(frame[13] % 10U);
        int16_t t10 = (int16_t)((int16_t)t_int * 10 + (int16_t)t_dec);
        s_axk_m702_data.temp_x10 = (frame[12] & 0x80U) ? (int16_t)(-t10) : t10;
    }

    s_axk_m702_data.hum_x10 =
        (uint16_t)((uint16_t)frame[14] * 10U + (uint16_t)(frame[15] % 10U));
    s_axk_m702_data.timestamp = HAL_GetTick();
    s_axk_m702_data.valid = true;
}

/**
 * @brief 逐字节组帧（中断上下文）
 *
 * @param[in] byte 收到的字节
 * @return 无
 */
static void axk_m702_feed_byte(uint8_t byte)
{
    if (s_axk_m702_frame_idx == 0U) {
        if (byte == 0x3CU) {
            s_axk_m702_frame[s_axk_m702_frame_idx++] = byte;
        }
        return;
    }

    if (s_axk_m702_frame_idx == 1U) {
        if (byte == 0x02U) {
            s_axk_m702_frame[s_axk_m702_frame_idx++] = byte;
        } else {
            s_axk_m702_frame_idx = 0;
        }
        return;
    }

    s_axk_m702_frame[s_axk_m702_frame_idx++] = byte;
    if (s_axk_m702_frame_idx >= AXK_M702_FRAME_LEN) {
        axk_m702_store_frame(s_axk_m702_frame);
        s_axk_m702_frame_idx = 0;
    }
}

/* ============================ 对外接口 ============================ */

int32_t axk_m702_init(void)
{
    GPIO_InitTypeDef gpio_init = {0};

    __HAL_RCC_GPIOB_CLK_ENABLE();
    __HAL_RCC_AFIO_CLK_ENABLE();
    __HAL_RCC_TIM2_CLK_ENABLE();

    /* PB14：上拉输入，M702 TXD 空闲为高 */
    gpio_init.Pin = AXK_M702_RX_PIN;
    gpio_init.Mode = GPIO_MODE_INPUT;
    gpio_init.Pull = GPIO_PULLUP;
    HAL_GPIO_Init(AXK_M702_RX_PORT, &gpio_init);

    /* EXTI14 映射到 GPIOB，下降沿触发 */
    AFIO->EXTICR[3] = (AFIO->EXTICR[3] & ~AXK_M702_EXTICR_FIELD) |
                      AXK_M702_EXTICR_PORTB;
    EXTI->RTSR &= ~EXTI_RTSR_TR14;
    EXTI->FTSR |= EXTI_FTSR_TR14;
    EXTI->PR = EXTI_PR_PR14;
    EXTI->IMR |= EXTI_IMR_MR14;

    /* 与 WB2 的 EXTI0 同优先级：彼此不嵌套，避免同时抢 TIM2 */
    HAL_NVIC_SetPriority(EXTI15_10_IRQn, 4, 0);
    HAL_NVIC_EnableIRQ(EXTI15_10_IRQn);

    /* TIM2 的时钟/时基/中断优先级由 axk_wb2_init() 配置，这里只保证允许更新中断 */
    TIM2->DIER |= TIM_DIER_UIE;

    s_axk_m702_rx_active = 0;
    s_axk_m702_frame_idx = 0;
    memset((void *)&s_axk_m702_data, 0, sizeof(s_axk_m702_data));

    return 0;
}

bool axk_m702_get(axk_m702_data_t *out)
{
    uint32_t primask;

    if (out == NULL) {
        return false;
    }

    primask = __get_PRIMASK();
    __disable_irq();
    *out = s_axk_m702_data;
    __set_PRIMASK(primask);

    /* 模组 2 秒一帧；超过 5 秒没新数据视为掉线，避免上报过期值 */
    if (out->valid && (uint32_t)(HAL_GetTick() - out->timestamp) > 5000U) {
        return false;
    }

    return out->valid;
}

/* ============================ 中断服务 ============================ */

void axk_m702_abort(void)
{
    if (s_axk_m702_rx_active != 0U) {
        s_axk_m702_rx_active = 0;
        TIM2->CR1 &= ~TIM_CR1_CEN;
        /* 收字节中途被抢占，当前帧不完整，丢弃已收字节等下一帧 */
        s_axk_m702_frame_idx = 0;
    }
    EXTI->PR = EXTI_PR_PR14;
    EXTI->IMR |= AXK_M702_EXTI_LINE;
}

void axk_m702_exti_isr(void)
{
    if ((EXTI->PR & EXTI_PR_PR14) == 0U) {
        return;
    }
    EXTI->PR = EXTI_PR_PR14;

    if (s_axk_m702_rx_active != 0U) {
        return;
    }
    /* TIM2 正被 WB2 接收占用：丢弃本字节，当前帧不再完整 */
    if (axk_wb2_rx_is_active()) {
        s_axk_m702_frame_idx = 0;
        return;
    }

    s_axk_m702_rx_active = 1;
    s_axk_m702_rx_bit = 0;
    s_axk_m702_rx_byte = 0;

    EXTI->IMR &= ~AXK_M702_EXTI_LINE;
    TIM2->ARR = AXK_M702_START_ARR;
    TIM2->CNT = 0;
    TIM2->SR = ~TIM_SR_UIF;
    TIM2->CR1 |= TIM_CR1_CEN;
}

bool axk_m702_tim2_isr(void)
{
    uint8_t bit;

    if (s_axk_m702_rx_active == 0U) {
        return false;
    }

    bit = (HAL_GPIO_ReadPin(AXK_M702_RX_PORT, AXK_M702_RX_PIN) == GPIO_PIN_SET)
              ? 1U
              : 0U;
    if (bit != 0U) {
        s_axk_m702_rx_byte |= (uint8_t)(1U << s_axk_m702_rx_bit);
    }

    if (s_axk_m702_rx_bit < 7U) {
        s_axk_m702_rx_bit++;
        TIM2->ARR = AXK_M702_BIT_ARR;
    } else {
        axk_m702_feed_byte(s_axk_m702_rx_byte);
        s_axk_m702_rx_active = 0;
        TIM2->CR1 &= ~TIM_CR1_CEN;
        EXTI->PR = EXTI_PR_PR14;
        EXTI->IMR |= AXK_M702_EXTI_LINE;
    }

    return true;
}
