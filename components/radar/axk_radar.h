/**
 * @file axk_radar.h
 * @author XEMOWO
 * @brief Rd-03L_V2 24GHz mmWave 雷达人体存在检测模块
 * @version 0.1
 * @date 2026-07-14
 *
 * @copyright Copyright (c) 2026
 *
 */
#ifndef __AXK_RADAR_H__
#define __AXK_RADAR_H__

#include "main.h"
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/**
 * @brief 初始化雷达模块
 *
 * @note PA8 引脚需在 MX_GPIO_Init() 中配置为 GPIO_MODE_INPUT + GPIO_PULLDOWN
 */
void axk_radar_init(void);

/**
 * @brief 读取雷达人体存在检测结果
 *
 * @return true  检测到人体存在（OT1=高电平）
 * @return false 未检测到人体（OT1=低电平）
 */
bool axk_radar_is_present(void);

#ifdef __cplusplus
}
#endif

#endif /* __AXK_RADAR_H__ */
