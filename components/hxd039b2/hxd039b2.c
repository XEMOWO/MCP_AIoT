/**
 * @file hxd039b2.c
 * @brief HXD039B2-MML 驱动 — 红外空调控制 + 多码组学习
 *
 * 控制命令: {0x30, 0x06, codeGrud[0], codeGrud[1], CMD}
 * 空调匹配: {0x30, 0x70, 0xA0}（按遥控器电源键，返回 2 字节库索引）
 * USART3: PB10 TX / PB11 RX / PB1 BUSY @ 57600-8N1
 * 多码组保存在 STM32 最后一页 Flash（0x0801FC00）。
 *
 * @note 匹配成功返回 2 字节索引；失败返回 FF FF（继续等待）；超时返回
 *       88 99 AA（20 秒）。
 */

#include "hxd039b2.h"
#include "usart.h"
#include "log.h"
#include "stm32f1xx_hal.h"
#include <stdbool.h>
#include <stddef.h>
#include <string.h>

extern UART_HandleTypeDef huart3;

#define HXD_BUSY_PORT        GPIOB
#define HXD_BUSY_PIN         GPIO_PIN_1
#define HXD_LEARN_DELAY_MS   700U
#define HXD_LEARN_TIMEOUT_MS 21000U
#define HXD_SEND_DELAY_MS    70U

#define HXD_FLASH_ADDR      0x0801FC00UL
#define HXD_STORE_MAGIC     0x47584448UL  /* 'HXDG' */
#define HXD_STORE_VERSION   2U

/* ── 码组存储结构（packed，26 字节） ── */
typedef struct __attribute__((packed)) {
  uint32_t magic;
  uint16_t version;
  uint8_t  count;       /* 最高已用槽位 + 1 */
  uint8_t  valid_mask;  /* bit i = 1 表示槽位 i 已学习 */
  uint8_t  groups[HXD_AC_GROUP_MAX][2];
  uint16_t crc;
} hxd_store_t;

/* ── 码组 ── */
static hxd_store_t s_axk_store;
static uint8_t ac_codeGrud[2] = {0x03, 0x3E};
static uint8_t s_axk_active_group = 0;
static bool    s_axk_direct_active = false;
static uint16_t s_axk_direct_index = 0;

/* ── 学习状态 ── */
typedef enum {
  LEARN_IDLE,
  LEARN_ACTIVE,
  LEARN_DONE,
  LEARN_TIMEOUT,
} learn_state_t;

static volatile learn_state_t learn_state = LEARN_IDLE;
static volatile uint32_t      learn_start_tick = 0;
static uint8_t                s_axk_learn_slot = 0;
static volatile bool          s_axk_save_pending = false;

/* ── RX 缓冲（2 字节，收满表示码组到达） ── */
static volatile uint8_t  rx_ring[2] = {0};
static volatile uint8_t  rx_idx = 0;
static volatile bool     rx_full = false;

/**
 * @brief 判断指定槽位是否已学习
 *
 * @param[in] slot 槽位索引（0 开始）
 * @return bool true=已学习，false=空槽或越界
 */
static bool s_axk_slot_valid(uint8_t slot)
{
  if (slot >= HXD_AC_GROUP_MAX) {
    return false;
  }
  return (s_axk_store.valid_mask & (uint8_t)(1U << slot)) != 0U;
}

/**
 * @brief 设置当前使用的码组，并同步默认码组
 *
 * @param[in] slot 槽位索引（0 开始）
 * @return 无
 */
static void s_axk_set_active(uint8_t slot)
{
  if (!s_axk_slot_valid(slot)) {
    return;
  }
  s_axk_active_group = slot;
  s_axk_direct_active = false;
  ac_codeGrud[0] = s_axk_store.groups[slot][0];
  ac_codeGrud[1] = s_axk_store.groups[slot][1];
}

/* ── CRC16/MODBUS ── */
static uint16_t s_axk_crc16(const uint8_t *data, uint32_t len)
{
  uint16_t crc = 0xFFFFU;

  for (uint32_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (uint8_t j = 0; j < 8U; j++) {
      if ((crc & 1U) != 0U) {
        crc = (uint16_t)((crc >> 1) ^ 0xA001U);
      } else {
        crc >>= 1;
      }
    }
  }
  return crc;
}

/* ── 从 Flash 读取码组 ── */
static bool s_axk_store_load(void)
{
  hxd_store_t tmp;
  const hxd_store_t *flash = (const hxd_store_t *)HXD_FLASH_ADDR;

  memcpy(&tmp, flash, sizeof(tmp));
  if (tmp.magic != HXD_STORE_MAGIC || tmp.version != HXD_STORE_VERSION) {
    return false;
  }
  if (tmp.count > HXD_AC_GROUP_MAX) {
    return false;
  }
  if (tmp.crc != s_axk_crc16((const uint8_t *)&tmp, offsetof(hxd_store_t, crc))) {
    return false;
  }

  s_axk_store = tmp;
  return true;
}

/* ── 保存码组到 Flash（最后一页） ── */
static bool s_axk_store_save(void)
{
  FLASH_EraseInitTypeDef erase = {0};
  uint32_t page_error = 0;
  const uint16_t *src = NULL;
  uint32_t halfwords = (uint32_t)((sizeof(s_axk_store) + 1U) / 2U);
  bool ok = true;

  s_axk_store.magic = HXD_STORE_MAGIC;
  s_axk_store.version = HXD_STORE_VERSION;
  s_axk_store.crc = s_axk_crc16((const uint8_t *)&s_axk_store,
                                offsetof(hxd_store_t, crc));

  HAL_FLASH_Unlock();
  erase.TypeErase = FLASH_TYPEERASE_PAGES;
  erase.PageAddress = HXD_FLASH_ADDR;
  erase.NbPages = 1;
  if (HAL_FLASHEx_Erase(&erase, &page_error) != HAL_OK) {
    log_error("IR store erase failed: %lu", (unsigned long)page_error);
    HAL_FLASH_Lock();
    return false;
  }

  src = (const uint16_t *)&s_axk_store;
  for (uint32_t i = 0; i < halfwords; i++) {
    if (HAL_FLASH_Program(FLASH_TYPEPROGRAM_HALFWORD,
                          HXD_FLASH_ADDR + (i * 2U), src[i]) != HAL_OK) {
      log_error("IR store program failed at %lu", (unsigned long)i);
      ok = false;
      break;
    }
  }
  HAL_FLASH_Lock();
  return ok;
}

/**
 * @brief 初始化码组：从 Flash 恢复，否则使用默认码组
 *
 * @return 无
 */
static void s_axk_store_init(void)
{
  memset(&s_axk_store, 0, sizeof(s_axk_store));
  if (!s_axk_store_load()) {
    s_axk_store.count = 0;
    s_axk_store.valid_mask = 0;
  }

  /* 默认使用最低的已学槽位；没有学习过时保留占位码组 */
  s_axk_active_group = 0;
  if (s_axk_store.valid_mask != 0U) {
    for (uint8_t i = 0; i < HXD_AC_GROUP_MAX; i++) {
      if (s_axk_slot_valid(i)) {
        s_axk_set_active(i);
        break;
      }
    }
  } else {
    ac_codeGrud[0] = 0x03;
    ac_codeGrud[1] = 0x3E;
  }
}

/**
 * @brief USART3 接收完成回调：学习模式下解析码组
 *
 * @param[in] huart 触发回调的串口句柄
 * @return 无
 * @note 匹配成功返回 2 字节；FF FF 表示未识别；88 99 AA 表示超时。
 */
void HAL_UART_RxCpltCallback(UART_HandleTypeDef *huart)
{
  if (huart->Instance != USART3) {
    return;
  }

  if (learn_state == LEARN_ACTIVE) {
    uint8_t high = rx_ring[0];
    uint8_t low = rx_ring[1];

    log_info("IR learn pair: %02X %02X", high, low);

    if (high == 0xFFU && low == 0xFFU) {
      /* 模块没认出来，继续等下一次按键 */
      log_warn("IR learn not recognized, keep waiting");
    } else if (high == 0x88U && low == 0x99U) {
      /* 超时返回 88 99 AA，顺手丢掉尾随的 AA */
      if (__HAL_UART_GET_FLAG(&huart3, UART_FLAG_RXNE) != RESET) {
        volatile uint32_t tmp = huart3.Instance->DR;
        (void)tmp;
      }
      log_error("IR learn timeout (0x8899)");
      learn_state = LEARN_TIMEOUT;
    } else if (high == 0x00U && low == 0x00U) {
      log_warn("IR learn invalid 00 00, keep waiting");
    } else {
      uint8_t slot = s_axk_learn_slot;

      if (slot >= HXD_AC_GROUP_MAX) {
        slot = HXD_AC_GROUP_MAX - 1U;
      }
      s_axk_store.groups[slot][0] = high;
      s_axk_store.groups[slot][1] = low;
      s_axk_store.valid_mask |= (uint8_t)(1U << slot);
      if ((uint8_t)(slot + 1U) > s_axk_store.count) {
        s_axk_store.count = (uint8_t)(slot + 1U);
      }
      s_axk_set_active(slot);
      s_axk_save_pending = true;
      learn_state = LEARN_DONE;
      log_info("IR learn OK slot=%d: %02X %02X",
               (int)slot + 1, high, low);
    }
  } else {
    /* 非学习模式：忽略模块主动上报的数据 */
    rx_full = true;
  }

  /* 重新启动 RX 接收下一组 2 字节 */
  rx_idx = 0;
  memset((void *)rx_ring, 0, sizeof(rx_ring));
  HAL_UART_Receive_IT(&huart3, (uint8_t *)rx_ring, 2);
}

/* ── 初始化 ── */
void hxd039b2_init(void)
{
  s_axk_store_init();
  /* 始终开启 RX 中断，和参考代码一致 */
  HAL_UART_Receive_IT(&huart3, (uint8_t *)rx_ring, 2);
  log_info("IR groups: %d", hxd039b2_group_count());
}

/* ── BUSY 读取 ── */
static int busy_read(void)
{
  return (HAL_GPIO_ReadPin(HXD_BUSY_PORT, HXD_BUSY_PIN) == GPIO_PIN_SET) ? 1 : 0;
}

/* ── 等待模块空闲（BUSY=高） ── */
static int hxd_wait_idle(uint32_t timeout_ms)
{
  uint32_t start = HAL_GetTick();

  while (!busy_read()) {
    if ((HAL_GetTick() - start) > timeout_ms) {
      return -1;
    }
    HAL_Delay(1);
  }
  return 0;
}

/* ── 发送红外控制指令（当前码组） ── */
void hxd039b2_send_cmd(uint8_t cmd)
{
  if (hxd_wait_idle(1000U) != 0) {
    log_error("HXD busy, skip send");
    return;
  }
  HAL_Delay(HXD_SEND_DELAY_MS);

  uint8_t frame[5] = {0x30, 0x06, ac_codeGrud[0], ac_codeGrud[1], cmd};
  log_info("IR: %02X %02X %02X %02X %02X",
           frame[0], frame[1], frame[2], frame[3], frame[4]);
  HAL_UART_Transmit(&huart3, frame, 5, HAL_MAX_DELAY);
}

void hxd039b2_ac_power(hxd_ac_power_t power)    { hxd039b2_send_cmd((uint8_t)power); }
void hxd039b2_ac_temperature(uint8_t temp) {
  if (temp < 16) temp = 16;
  if (temp > 31) temp = 31;
  hxd039b2_send_cmd(0x40 + (temp - 16));
}
void hxd039b2_ac_mode(hxd_ac_mode_t mode)        { hxd039b2_send_cmd((uint8_t)mode); }
void hxd039b2_ac_fan(hxd_ac_fan_t fan)           { hxd039b2_send_cmd((uint8_t)fan); }

/* ── 启动红外学习（追加到已用槽位之后） ── */
void hxd039b2_start_learn(void)
{
  uint8_t slot = 0;

  for (uint8_t i = 0; i < HXD_AC_GROUP_MAX; i++) {
    if (s_axk_slot_valid(i)) {
      slot = (uint8_t)(i + 1U);
    }
  }
  if (slot >= HXD_AC_GROUP_MAX) {
    log_warn("IR groups full, overwrite slot 1");
    slot = 0;
  }
  (void)hxd039b2_learn_slot(slot);
}

/* ── 学习到指定槽位（严格按照指定槽位保存） ── */
int hxd039b2_learn_slot(uint8_t index)
{
  if (index >= HXD_AC_GROUP_MAX) {
    return -1;
  }
  if (hxd_wait_idle(500U) != 0) {
    log_warn("HXD busy before learn, try anyway");
  }

  /* 清空可能残留的半帧数据，保证从干净状态开始收码 */
  (void)HAL_UART_AbortReceive_IT(&huart3);
  s_axk_learn_slot = index;
  learn_state = LEARN_ACTIVE;
  rx_idx = 0;
  rx_full = false;
  memset((void *)rx_ring, 0, sizeof(rx_ring));
  HAL_UART_Receive_IT(&huart3, (uint8_t *)rx_ring, 2);

  log_info("IR learn start slot=%d", (int)index + 1);
  HAL_Delay(HXD_SEND_DELAY_MS);
  uint8_t learn_code[3] = {0x30, 0x70, 0xA0};
  HAL_UART_Transmit(&huart3, learn_code, 3, HAL_MAX_DELAY);

  HAL_Delay(HXD_LEARN_DELAY_MS);

  learn_start_tick = HAL_GetTick();
  log_info("IR learn: waiting, BUSY=%d", busy_read());
  return 0;
}

/* ── 状态查询 ── */
int hxd039b2_learn_state(void)
{
  if (learn_state == LEARN_ACTIVE &&
      (HAL_GetTick() - learn_start_tick) > HXD_LEARN_TIMEOUT_MS) {
    log_error("IR learn timeout");
    learn_state = LEARN_TIMEOUT;
  }
  return (int)learn_state;
}

bool hxd039b2_learn_done(void) { return learn_state == LEARN_DONE; }

void hxd039b2_learn_reset(void)
{
  learn_state = LEARN_IDLE;
  rx_idx = 0;
  rx_full = false;
}

/* ── 周期处理：Flash 保存 / 学习超时 ── */
void hxd039b2_poll(void)
{
  if (s_axk_save_pending) {
    s_axk_save_pending = false;
    (void)s_axk_store_save();
  }
  if (learn_state == LEARN_ACTIVE &&
      (HAL_GetTick() - learn_start_tick) > HXD_LEARN_TIMEOUT_MS) {
    log_error("IR learn timeout");
    learn_state = LEARN_TIMEOUT;
  }
}

/* ── 码组读写 ── */
void hxd039b2_get_codeGrud(uint8_t *buf)
{
  buf[0] = ac_codeGrud[0];
  buf[1] = ac_codeGrud[1];
}
void hxd039b2_set_codeGrud(uint8_t h, uint8_t l)
{
  ac_codeGrud[0] = h;
  ac_codeGrud[1] = l;
}
int hxd039b2_busy_state(void) { return busy_read(); }

/* ── 多码组接口 ── */
int hxd039b2_group_count(void)
{
  int count = 0;

  for (uint8_t i = 0; i < HXD_AC_GROUP_MAX; i++) {
    if (s_axk_slot_valid(i)) {
      count++;
    }
  }
  return count;
}

int hxd039b2_group_get(uint8_t index, uint8_t *high, uint8_t *low)
{
  if (!s_axk_slot_valid(index) || high == NULL || low == NULL) {
    return -1;
  }
  *high = s_axk_store.groups[index][0];
  *low  = s_axk_store.groups[index][1];
  return 0;
}

int hxd039b2_active_group(void)
{
  if (!s_axk_slot_valid(s_axk_active_group)) {
    return -1;
  }
  return (int)s_axk_active_group;
}

int hxd039b2_send_group(uint8_t index, uint8_t cmd)
{
  if (!s_axk_slot_valid(index)) {
    return -1;
  }
  if (hxd_wait_idle(1000U) != 0) {
    log_error("HXD busy timeout, group %d", (int)index + 1);
    return -1;
  }
  HAL_Delay(HXD_SEND_DELAY_MS);

  s_axk_set_active(index);

  uint8_t frame[5] = {0x30, 0x06,
                      s_axk_store.groups[index][0],
                      s_axk_store.groups[index][1],
                      cmd};
  log_info("IR group %d: %02X %02X %02X %02X %02X",
           (int)index + 1, frame[0], frame[1], frame[2], frame[3], frame[4]);
  HAL_UART_Transmit(&huart3, frame, 5, HAL_MAX_DELAY);
  return 0;
}

int hxd039b2_send_all(uint8_t cmd)
{
  int sent = 0;

  for (uint8_t i = 0; i < HXD_AC_GROUP_MAX; i++) {
    if (!s_axk_slot_valid(i)) {
      continue;
    }
    if (hxd039b2_send_group(i, cmd) != 0) {
      return -1;
    }
    sent++;
  }
  return sent;
}

/**
 * @brief 清空全部已学码组并恢复默认码组
 *
 * @return 无
 * @note 清空结果会在 hxd039b2_poll() 中写入 Flash。
 */
void hxd039b2_clear_all(void)
{
  memset(&s_axk_store, 0, sizeof(s_axk_store));
  s_axk_store.count = 0;
  s_axk_store.valid_mask = 0;
  s_axk_active_group = 0;
  s_axk_direct_active = false;
  s_axk_direct_index = 0;
  ac_codeGrud[0] = 0x03;
  ac_codeGrud[1] = 0x3E;
  s_axk_save_pending = true;
  log_info("IR groups cleared");
}

/**
 * @brief 直接选用码库里的索引号（不占用学习槽位）
 *
 * @param[in] index 2 字节码库索引（如格力第 1 组为 0x033E）
 * @return 无
 */
void hxd039b2_select_index(uint16_t index)
{
  s_axk_direct_active = true;
  s_axk_direct_index = index;
  ac_codeGrud[0] = (uint8_t)(index >> 8);
  ac_codeGrud[1] = (uint8_t)(index & 0xFFU);
  log_info("IR lib select: %04X", (unsigned)index);
}

/**
 * @brief 退出码库直选，恢复当前学习组
 *
 * @return 无
 */
void hxd039b2_clear_direct(void)
{
  s_axk_direct_active = false;

  if (s_axk_slot_valid(s_axk_active_group)) {
    ac_codeGrud[0] = s_axk_store.groups[s_axk_active_group][0];
    ac_codeGrud[1] = s_axk_store.groups[s_axk_active_group][1];
  } else {
    ac_codeGrud[0] = 0x03;
    ac_codeGrud[1] = 0x3E;
  }
  log_info("IR lib direct cleared");
}

/**
 * @brief 是否处于码库直选状态
 *
 * @return bool true=直选码库索引，false=使用学习组
 */
bool hxd039b2_direct_active(void)
{
  return s_axk_direct_active;
}

/**
 * @brief 获取当前直选的码库索引
 *
 * @return int 索引号；未直选返回 -1
 */
int hxd039b2_direct_index(void)
{
  return s_axk_direct_active ? (int)s_axk_direct_index : -1;
}
