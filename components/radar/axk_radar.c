/**
 * @file axk_radar.c
 * @author XEMOWO
 * @brief Rd-03L_V2 24GHz mmWave 雷达人体存在检测模块实现
 * @version 0.1
 * @date 2026-07-14
 *
 * @copyright Copyright (c) 2026
 *
 */
#include "axk_radar.h"

/**
 * @brief 初始化雷达模块
 */
void axk_radar_init(void)
{
    /* 雷达只有 OT1 单脚，初始化在 MX_GPIO_Init() 完成 */
}

/**
 * @brief 读取雷达人体存在检测结果
 *
 * OT1 输出: 高电平=有人, 低电平=无人
 */
bool axk_radar_is_present(void)
{
    return (HAL_GPIO_ReadPin(RADAR_GPIO_Port, RADAR_Pin) == GPIO_PIN_SET);
}
