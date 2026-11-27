/**
 * @file axk_relay.c
 * @brief 继电器控制驱动实现
 *
 * @note 同时驱动板载继电器（PB5）和外接继电器模块（PB12）。
 *       两路都先写关断电平再切输出，避免上电毛刺导致误吸合。
 */

#include "axk_relay.h"

#include "stm32f1xx_hal.h"

/** @brief 继电器缓存状态：0=释放，1=吸合 */
static uint8_t s_axk_relay_state = 0;

/**
 * @brief 初始化继电器控制引脚
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 初始化成功
 * @note 板载 PB5 和外接 PB12 都初始化为推挽输出，默认关断
 */
int32_t axk_relay_init(void)
{
    GPIO_InitTypeDef gpio_init = {0};

    __HAL_RCC_GPIOB_CLK_ENABLE();

    /* 先写关断电平，再配置为输出 */
    HAL_GPIO_WritePin(AXK_RELAY_ONBOARD_PORT, AXK_RELAY_ONBOARD_PIN,
                      AXK_RELAY_ONBOARD_OFF_LEVEL);
    HAL_GPIO_WritePin(AXK_RELAY_EXTERNAL_PORT, AXK_RELAY_EXTERNAL_PIN,
                      AXK_RELAY_EXTERNAL_OFF_LEVEL);

    gpio_init.Mode = GPIO_MODE_OUTPUT_PP;
    gpio_init.Pull = GPIO_NOPULL;
    gpio_init.Speed = GPIO_SPEED_FREQ_LOW;

    gpio_init.Pin = AXK_RELAY_ONBOARD_PIN;
    HAL_GPIO_Init(AXK_RELAY_ONBOARD_PORT, &gpio_init);

    gpio_init.Pin = AXK_RELAY_EXTERNAL_PIN;
    HAL_GPIO_Init(AXK_RELAY_EXTERNAL_PORT, &gpio_init);

    s_axk_relay_state = 0;
    return AXK_OK;
}

/**
 * @brief 设置继电器状态（板载和外接同时动作）
 *
 * @param[in]  state 目标状态：1=吸合（打开时钟），0=释放（关闭时钟）
 * @return     int32_t 操作状态
 *                    - AXK_OK: 设置成功
 *                    - AXK_ERROR: 参数非法
 */
int32_t axk_relay_set(uint8_t state)
{
    if (state > 1) {
        return AXK_ERROR;
    }

    s_axk_relay_state = state;

    HAL_GPIO_WritePin(AXK_RELAY_ONBOARD_PORT, AXK_RELAY_ONBOARD_PIN,
                      (state != 0) ? AXK_RELAY_ONBOARD_ON_LEVEL
                                   : AXK_RELAY_ONBOARD_OFF_LEVEL);
    HAL_GPIO_WritePin(AXK_RELAY_EXTERNAL_PORT, AXK_RELAY_EXTERNAL_PIN,
                      (state != 0) ? AXK_RELAY_EXTERNAL_ON_LEVEL
                                   : AXK_RELAY_EXTERNAL_OFF_LEVEL);

    return AXK_OK;
}

/**
 * @brief 获取继电器当前缓存状态
 *
 * @param[out] *state 输出当前状态：1=吸合，0=释放；指针不能为空
 * @return     int32_t 操作状态
 *                    - AXK_OK: 获取成功
 *                    - AXK_ERROR: 指针为空
 */
int32_t axk_relay_get(uint8_t *state)
{
    if (state == NULL) {
        return AXK_ERROR;
    }

    *state = s_axk_relay_state;
    return AXK_OK;
}

/**
 * @brief 翻转继电器状态
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 翻转成功
 */
int32_t axk_relay_toggle(void)
{
    return axk_relay_set((s_axk_relay_state != 0) ? 0 : 1);
}
