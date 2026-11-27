/**
 * @file hxd_ac_lib.h
 * @brief HXD039B2 空调码库品牌索引表接口
 *
 * @note 码库本身在红外芯片内部，本模块只提供品牌到 2 字节索引的映射。
 */
#ifndef AXK_HXD_AC_LIB_H
#define AXK_HXD_AC_LIB_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** @brief 品牌目录项：名字偏移、索引偏移、索引数量 */
typedef struct __attribute__((packed)) {
    uint16_t name_off;  /**< 品牌名在常量池中的偏移 */
    uint16_t code_off;  /**< 索引号在压缩数组中的起始下标 */
    uint8_t  count;     /**< 该品牌的索引数量 */
} axk_hxd_lib_brand_t;

/**
 * @brief 获取码库品牌数量
 *
 * @return int 品牌数量
 */
int axk_hxd_lib_brand_count(void);

/**
 * @brief 获取指定品牌的 ASCII 键名
 *
 * @param[in] index 品牌下标（0 开始）
 * @return const char* 品牌键名；下标非法返回 NULL
 */
const char *axk_hxd_lib_brand_name(int index);

/**
 * @brief 按 ASCII 键名查找品牌（不区分大小写）
 *
 * @param[in] name 品牌键名
 * @return int 品牌下标；未找到返回 -1
 */
int axk_hxd_lib_find_brand(const char *name);

/**
 * @brief 获取指定品牌的索引号数量
 *
 * @param[in] index 品牌下标
 * @return int 索引数量；下标非法返回 -1
 */
int axk_hxd_lib_brand_code_count(int index);

/**
 * @brief 获取指定品牌的第 n 个索引号
 *
 * @param[in] index 品牌下标
 * @param[in] n     品牌内序号（0 开始）
 * @return int 2 字节码库索引；参数非法返回 -1
 */
int axk_hxd_lib_brand_code(int index, int n);

#ifdef __cplusplus
}
#endif

#endif /* AXK_HXD_AC_LIB_H */
