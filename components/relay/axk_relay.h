/**
 * @file axk_relay.h
 * @brief 继电器控制驱动（网络时钟电源通断）
 *
 * @note 同时驱动两路继电器：
 *       - 板载继电器：PB5，9Mod 底板自带，高电平吸合；
 *       - 外接继电器模块：PB12，默认高电平吸合。
 *       如果外接模块是低电平触发，把 AXK_RELAY_EXTERNAL_ACTIVE_HIGH 改为 0。
 */

#ifndef AXK_RELAY_H
#define AXK_RELAY_H

#include <stdint.h>

#ifndef AXK_OK
#define AXK_OK 0
#endif

#ifndef AXK_ERROR
#define AXK_ERROR -1
#endif

/** @brief 板载继电器控制引脚端口 */
#define AXK_RELAY_ONBOARD_PORT GPIOB
/** @brief 板载继电器控制引脚编号（9Mod 底板 PB5） */
#define AXK_RELAY_ONBOARD_PIN GPIO_PIN_5
/** @brief 板载继电器有效电平：1=高电平吸合 */
#define AXK_RELAY_ONBOARD_ACTIVE_HIGH 1

/** @brief 外接继电器控制引脚端口 */
#define AXK_RELAY_EXTERNAL_PORT GPIOB
/** @brief 外接继电器控制引脚编号 */
#define AXK_RELAY_EXTERNAL_PIN GPIO_PIN_12
/** @brief 外接继电器有效电平：1=高电平吸合，0=低电平吸合 */
#define AXK_RELAY_EXTERNAL_ACTIVE_HIGH 1

#if AXK_RELAY_ONBOARD_ACTIVE_HIGH
#define AXK_RELAY_ONBOARD_ON_LEVEL GPIO_PIN_SET
#define AXK_RELAY_ONBOARD_OFF_LEVEL GPIO_PIN_RESET
#else
#define AXK_RELAY_ONBOARD_ON_LEVEL GPIO_PIN_RESET
#define AXK_RELAY_ONBOARD_OFF_LEVEL GPIO_PIN_SET
#endif

#if AXK_RELAY_EXTERNAL_ACTIVE_HIGH
#define AXK_RELAY_EXTERNAL_ON_LEVEL GPIO_PIN_SET
#define AXK_RELAY_EXTERNAL_OFF_LEVEL GPIO_PIN_RESET
#else
#define AXK_RELAY_EXTERNAL_ON_LEVEL GPIO_PIN_RESET
#define AXK_RELAY_EXTERNAL_OFF_LEVEL GPIO_PIN_SET
#endif

/**
 * @brief 初始化两路继电器控制引脚，默认输出关断电平
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 初始化成功
 * @note 建议在系统启动、任务调度器运行前调用，避免上电瞬间继电器误吸合
 */
int32_t axk_relay_init(void);

/**
 * @brief 设置继电器状态（板载和外接同时动作）
 *
 * @param[in]  state 目标状态：1=吸合（打开时钟），0=释放（关闭时钟）
 * @return     int32_t 操作状态
 *                    - AXK_OK: 设置成功
 *                    - AXK_ERROR: 参数非法
 */
int32_t axk_relay_set(uint8_t state);

/**
 * @brief 获取继电器当前缓存状态
 *
 * @param[out] *state 输出当前状态：1=吸合，0=释放；指针不能为空
 * @return     int32_t 操作状态
 *                    - AXK_OK: 获取成功
 *                    - AXK_ERROR: 指针为空
 */
int32_t axk_relay_get(uint8_t *state);

/**
 * @brief 翻转继电器状态
 *
 * @return int32_t 操作状态
 *                 - AXK_OK: 翻转成功
 */
int32_t axk_relay_toggle(void);

#endif /* AXK_RELAY_H */
