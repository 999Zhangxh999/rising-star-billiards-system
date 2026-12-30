/**
 * 服务端时钟：真实时间 + 可调偏移（存 meta.clock_offset_ms）。
 * 演示/测试时可以「设置服务端时间」或「快进」，所有倒计时都用服务端时间计算，
 * 客户端不能用进入页面的本地时间重新起算。
 */
export function createClock(db) {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'clock_offset_ms'").get()
  let offset = row ? Number(row.value) : 0
  const persist = () => {
    db.prepare("INSERT INTO meta(key, value) VALUES ('clock_offset_ms', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(String(offset))
  }
  return {
    /** 当前服务端时间（epoch 毫秒） */
    now() {
      return Date.now() + offset
    },
    /** 当前时间偏移量（毫秒） */
    offset() {
      return offset
    },
    /** 把服务端时间设为指定时刻 */
    set(epochMs) {
      offset = Math.trunc(epochMs) - Date.now()
      persist()
    },
    /** 在当前服务端时间上快进 */
    advance(ms) {
      offset += Math.trunc(ms)
      persist()
    },
    /** 恢复真实时间 */
    reset() {
      offset = 0
      persist()
    }
  }
}
