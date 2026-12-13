// WiFi 版，配套 esp01s_gateway 固件，UNO 负责测量，ESP 负责网页与 HTTP 上传。
/*
 * ============================================================
 *  设备二 · 温度检测器（检测部分）
 *  3 档测量 10/30/60°C  ->  判定 正常 / 断线 / 漂移 / 退化 / 固差 / 空载
 * ============================================================
 *
 * 赛题依据：
 *   - 6 路输入 IN1~IN6 = A0~A5，5 路接源、1 路留空
 *   - 3 路正常、2 路故障，故障类型为 断线/漂移/退化/固差
 *   - 温度-电压：1°C = 58.82 mV，0~85°C ↔ 0~5V
 *   - 三档标准电压：10°C=588.2mV，30°C=1764.7mV，60°C=3529.4mV
 *
 * 故障特征（赛题 Table 9）：
 *   断线 : 满量程电压（≈85°C）
 *   漂移 : 围绕中心值波动 ±2°C  -> 看单档内的峰峰值 vpp
 *   退化 : 比例缩小，三档偏差 -0.61 / -1.81 / -3.61°C（与温度成正比）
 *   固差 : 固定偏差 ±1.5°C 以上（三档偏差基本一致）
 *
 * 操作流程（对应赛题 4.4）：
 *   源设 10°C，稳定后按一次按钮  -> 测第 1 档
 *   源设 30°C，稳定后按一次按钮  -> 测第 2 档
 *   源设 60°C，稳定后按一次按钮  -> 测第 3 档
 *   自动分析，逐路显示结果
 *   结果阶段：短按翻页（汇总 / IN1~IN6），长按 >1s 复位重测
 *
 * 接线：
 *   IN1~IN6   -> A0~A5；每个输入各接 100kΩ 到 GND，作为空载下拉
 *   按键      -> D2（一端 D2，一端 5V，D2 到 GND 接 10k 下拉）
 *   LCD1602   -> SDA=D10, SCL=D11, VCC=5V, GND=GND, 地址 0x27
 */

// ==================== 配置 ====================
#define BTN_PIN    2

#define LCD_ADDR   0x27
#define LCD_SDA    10
#define LCD_SCL    11
#define I2C_DLY    5

// ==================== 检测器自身校准 ====================
// 用万用表实测检测器 UNO 的 5V 与 GND，单位 mV，例如 4.98V 填 4980.0。
#define DETECTOR_VREF_MV 5060
#define TEMP_MV_PER_C    58.82

// 源设备按空载输出校准时设为 0，检测器补偿 100kΩ 下拉分压。
// 按 1kΩ 输出阻抗和 100kΩ 输入下拉计算，补偿系数约为 1.0100。
// 如果源设备已经在接入 100kΩ 下拉后校准到标准电压，改为 1。
#define SOURCE_CALIBRATED_WITH_100K 0
#if SOURCE_CALIBRATED_WITH_100K
#define DETECTOR_PULLDOWN_COMP 1.0000
#else
#define DETECTOR_PULLDOWN_COMP 1.0100
#endif

// 每档总测量时间；六路轮流读取，整档约 8 秒。
#define MEASURE_DURATION_MS 8000UL

// 串口调试：1=打印每档每路实际输入电压，0=关闭
#define SERIAL_DEBUG 0

// 判定阈值（可按实测微调）
#define DRIFT_VPP   2.5   // 单档内峰峰值 > 2.5°C -> 漂移（源要求约±2°C）
#define EMPTY_T     1.0   // 三档都 < 1.0°C -> 空载
#define OPEN_T      80.0  // 三档都 > 80°C -> 断线
#define NORM_T      1.25  // 三档偏差约 <= 1.2°C -> 正常，留浮点余量
#define DEG_R_RANGE 0.05  // 退化：三档比例极差 < 0.05，容忍检测误差
#define DEG_R_MAX   0.98  // 退化：比例上限（< 1）
#define DEG_R_MIN   0.85  // 退化：比例下限 0.85
#define FIX_D_RANGE 1.5   // 固差：三档偏差极差 < 1.5（容忍检测误差）
#define FIX_D_MIN   1.3   // 固差：偏差绝对值下限
#define FLOAT_VPP   12.0  // 空载：单档峰峰值 > 12°C（远超漂移，典型浮空噪声）
#define FLOAT_DEV    2.5  // 空载：有波动且任一档偏离标准值 > 2.5°C，判为浮空噪声

// PCF8574 -> LCD
#define LCD_RS  0x01
#define LCD_RW  0x02
#define LCD_EN  0x04
#define LCD_BL  0x08

#define LCD_CLEAR       0x01
#define LCD_HOME        0x02
#define LCD_ENTRYMODE   0x04
#define LCD_DISPLAYCTRL 0x08
#define LCD_FUNCTIONSET 0x20

// ==================== 软 I2C ====================
void i2c_sda(uint8_t level) {
  if (level) { pinMode(LCD_SDA, INPUT_PULLUP); }
  else       { pinMode(LCD_SDA, OUTPUT); digitalWrite(LCD_SDA, LOW); }
}
void i2c_scl(uint8_t level) {
  if (level) { pinMode(LCD_SCL, INPUT_PULLUP); }
  else       { pinMode(LCD_SCL, OUTPUT); digitalWrite(LCD_SCL, LOW); }
}
void i2c_start() {
  i2c_sda(1); i2c_scl(1); delayMicroseconds(I2C_DLY);
  i2c_sda(0); delayMicroseconds(I2C_DLY);
  i2c_scl(0); delayMicroseconds(I2C_DLY);
}
void i2c_stop() {
  i2c_sda(0); delayMicroseconds(I2C_DLY);
  i2c_scl(1); delayMicroseconds(I2C_DLY);
  i2c_sda(1); delayMicroseconds(I2C_DLY);
}
void i2c_write(uint8_t data) {
  for (uint8_t i = 0; i < 8; i++) {
    i2c_sda((data & 0x80) ? 1 : 0);
    delayMicroseconds(I2C_DLY);
    i2c_scl(1); delayMicroseconds(I2C_DLY);
    i2c_scl(0); delayMicroseconds(I2C_DLY);
    data <<= 1;
  }
  i2c_sda(1); delayMicroseconds(I2C_DLY);
  i2c_scl(1); delayMicroseconds(I2C_DLY);
  i2c_scl(0); delayMicroseconds(I2C_DLY);
}

// ==================== LCD1602 ====================
void lcd_writeByte(uint8_t data) {
  i2c_start();
  i2c_write(LCD_ADDR << 1);
  i2c_write(data | LCD_BL);
  i2c_stop();
}
void lcd_pulseEnable(uint8_t data) {
  lcd_writeByte(data | LCD_EN);
  delayMicroseconds(1);
  lcd_writeByte(data & ~LCD_EN);
  delayMicroseconds(50);
}
void lcd_write4bits(uint8_t value) {
  lcd_writeByte(value);
  lcd_pulseEnable(value);
}
void lcd_send(uint8_t value, uint8_t mode) {
  uint8_t hi = value & 0xF0;
  uint8_t lo = (value << 4) & 0xF0;
  lcd_write4bits(hi | mode);
  lcd_write4bits(lo | mode);
}
void lcd_command(uint8_t cmd) { lcd_send(cmd, 0); }
void lcd_data(uint8_t ch)    { lcd_send(ch, LCD_RS); }

void lcd_setCursor(uint8_t col, uint8_t row) {
  lcd_command(0x80 | (col + (row == 0 ? 0x00 : 0x40)));
}
void lcd_print(const char* s) { while (*s) lcd_data(*s++); }
void lcd_printInt(int n)      { char b[8]; itoa(n, b, 10); lcd_print(b); }
void lcd_printFloat(double v) { char b[12]; dtostrf(v, 0, 1, b); lcd_print(b); }

void lcd_clearLine(uint8_t row) {
  lcd_setCursor(0, row);
  for (int i = 0; i < 16; i++) lcd_data(' ');
}

void lcd_init() {
  delay(50);
  lcd_writeByte(0x00);
  delay(1000);
  lcd_write4bits(0x03 << 4); delayMicroseconds(4500);
  lcd_write4bits(0x03 << 4); delayMicroseconds(4500);
  lcd_write4bits(0x03 << 4); delayMicroseconds(150);
  lcd_write4bits(0x02 << 4);
  lcd_command(LCD_FUNCTIONSET | 0x08);
  lcd_command(LCD_DISPLAYCTRL | 0x04);
  lcd_command(LCD_CLEAR);
  delayMicroseconds(2000);
  lcd_command(LCD_ENTRYMODE | 0x02);
}

// ==================== 检测数据 ====================
double mT[3][6];    // [档位][通道] 平均温度
double mVavg[3][6];  // [档位][通道] ADC脚实际接收电压，单位mV
double mVpp[3][6];  // [档位][通道] 峰峰值（波动）

int step = 0;       // 0/1/2 = 待测第 1/2/3 档；3 = 结果
int page = 0;       // 0 = 汇总；1~6 = IN1~IN6

// ==================== 测量一档 ====================
void showSamplingCountdown(int s, unsigned long remainingMs) {
  unsigned long secondsLeft = (remainingMs + 999UL) / 1000UL;
  lcd_clearLine(0);
  lcd_clearLine(1);
  lcd_setCursor(0, 0);
  if (s == 0) lcd_print("SAMPLE 10C");
  else if (s == 1) lcd_print("SAMPLE 30C");
  else lcd_print("SAMPLE 60C");
  lcd_setCursor(0, 1);
  lcd_print("LEFT ");
  lcd_printInt((int)secondsLeft);
  lcd_print("s");
}

#include "wave_tx.h"
unsigned long snapshotSequence = 0;
void measureStep(int s) {
  double sum[6] = {0, 0, 0, 0, 0, 0};
  double sumVoltage[6] = {0, 0, 0, 0, 0, 0};
  double vmin[6] = {1000, 1000, 1000, 1000, 1000, 1000};
  double vmax[6] = {-1000, -1000, -1000, -1000, -1000, -1000};
  unsigned long count[6] = {0, 0, 0, 0, 0, 0};
  unsigned long startMs = millis();
  unsigned long lastDisplayMs = 0;
  int c = 0;

  showSamplingCountdown(s, MEASURE_DURATION_MS);

  // 整档共测约 8 秒；A0~A5 按顺序轮流读取。
  while (millis() - startMs < MEASURE_DURATION_MS) {
    int pin = A0 + c;

    // ADC 切换后先丢弃一次读数，避免多路复用器残留影响本通道。
    analogRead(pin);
    delayMicroseconds(200);
    int raw = analogRead(pin);
    waveWords[c] = ((millis() - startMs) << 10) | (uint16_t)raw;
    double voltageMv = (raw / 1023.0) * DETECTOR_VREF_MV;
    double temp = voltageMv * DETECTOR_PULLDOWN_COMP / TEMP_MV_PER_C;

    sum[c] += temp;
    sumVoltage[c] += voltageMv;
    if (temp < vmin[c]) vmin[c] = temp;
    if (temp > vmax[c]) vmax[c] = temp;
    count[c]++;
    if (c == 5) emitSweep(s, snapshotSequence+1, startMs, DETECTOR_VREF_MV, 6);

    c++;
    if (c >= 6) c = 0;
    delay(5);

    unsigned long now = millis();
    if (now - lastDisplayMs >= 1000UL) {
      lastDisplayMs = now;
      unsigned long elapsed = now - startMs;
      unsigned long remaining = elapsed < MEASURE_DURATION_MS ?
                                MEASURE_DURATION_MS - elapsed : 0;
      showSamplingCountdown(s, remaining);
    }
  }

  // Finish a partial sweep only after the 8-second acquisition window.
  if (c) {
    Serial.flush();
    emitSweep(s, snapshotSequence+1, startMs, DETECTOR_VREF_MV, c);
  }
  for (int i = 0; i < 6; i++) {
    if (count[i] > 0) {
      mT[s][i] = sum[i] / count[i];
      mVavg[s][i] = sumVoltage[i] / count[i];
      mVpp[s][i] = vmax[i] - vmin[i];
    } else {
      mT[s][i] = 0;
      mVavg[s][i] = 0;
      mVpp[s][i] = 0;
    }
  }
}

// ==================== 分类 ====================
// 返回: 0=正常 1=断线 2=漂移 3=退化 4=固差 5=空载 6=待复测
int classify(int c) {
  double t0 = mT[0][c], t1 = mT[1][c], t2 = mT[2][c];
  double v0 = mVpp[0][c], v1 = mVpp[1][c], v2 = mVpp[2][c];

  double d0 = t0 - 10.0, d1 = t1 - 30.0, d2 = t2 - 60.0;
  double vppMax = v0;
  if (v1 > vppMax) vppMax = v1;
  if (v2 > vppMax) vppMax = v2;
  double devMax = fabs(d0);
  if (fabs(d1) > devMax) devMax = fabs(d1);
  if (fabs(d2) > devMax) devMax = fabs(d2);

  // 断线：三档都接近满量程
  if (t0 > OPEN_T && t1 > OPEN_T && t2 > OPEN_T) return 1;

  // 空载三种情形（必须先于"漂移"判定）：
  //   1) 三档都接近 0       —— 有下拉电阻
  //   2) 波动极大           —— 典型浮空噪声
  //   3) 波动大 + 不跟随标准 —— 浮空噪声（漂移是跟随标准的）
  if (t0 < EMPTY_T && t1 < EMPTY_T && t2 < EMPTY_T) return 5;
  if (vppMax > FLOAT_VPP) return 5;
  if (vppMax > DRIFT_VPP && devMax > FLOAT_DEV) return 5;

  // 漂移：波动大，但平均值仍跟随标准值
  if (vppMax > DRIFT_VPP) return 2;

  // 正常：三档偏差都在容差内
  if (fabs(d0) <= NORM_T && fabs(d1) <= NORM_T && fabs(d2) <= NORM_T) return 0;

  // 退化：三档比例基本一致且偏低
  double r0 = t0 / 10.0, r1 = t1 / 30.0, r2 = t2 / 60.0;
  double rmax = r0, rmin = r0;
  if (r1 > rmax) rmax = r1;  if (r1 < rmin) rmin = r1;
  if (r2 > rmax) rmax = r2;  if (r2 < rmin) rmin = r2;
  if ((rmax - rmin) < DEG_R_RANGE && rmax < DEG_R_MAX && rmin > DEG_R_MIN) return 3;

  // 固差：三档偏差基本一致且偏大
  double dmax = d0, dmin = d0;
  if (d1 > dmax) dmax = d1;  if (d1 < dmin) dmin = d1;
  if (d2 > dmax) dmax = d2;  if (d2 < dmin) dmin = d2;
  if ((dmax - dmin) < FIX_D_RANGE &&
      fabs((d0 + d1 + d2) / 3.0) > FIX_D_MIN) return 4;

  // 不符合任何明确特征时不强行归类，要求重新测量。
  return 6;  // 待复测
}

const char* typeName(int t) {
  switch (t) {
    case 1: return "open";    // 断线
    case 2: return "drift";   // 漂移
    case 3: return "degrad";  // 退化
    case 4: return "bias";    // 固差
    case 5: return "empty";   // 空载
    case 6: return "recheck"; // 待复测
    default: return "nor";    // 正常
  }
}

// ==================== 显示 ====================
void showPrompt() {
  lcd_clearLine(0);
  lcd_clearLine(1);
  lcd_setCursor(0, 0);
  if (step == 0)      lcd_print("SET 10C  READY");
  else if (step == 1) lcd_print("SET 30C  READY");
  else if (step == 2) lcd_print("SET 60C  READY");
  lcd_setCursor(0, 1);
  lcd_print("PRESS BTN");
}

void showMeasuring() {
  lcd_clearLine(0);
  lcd_clearLine(1);
  lcd_setCursor(0, 0);
  lcd_print("MEASURING...");
}

void showResult() {
  lcd_clearLine(0);
  lcd_clearLine(1);

  if (page == 0) {
    // 汇总
    int nNormal = 0, nFault = 0, nEmpty = 0, nRecheck = 0;
    for (int c = 0; c < 6; c++) {
      int t = classify(c);
      if (t == 0) nNormal++;
      else if (t == 5) nEmpty++;
      else if (t == 6) nRecheck++;
      else nFault++;
    }
    lcd_setCursor(0, 0); lcd_print("RESULT");
    lcd_setCursor(0, 1);
    lcd_print("N"); lcd_printInt(nNormal);
    lcd_print(" F"); lcd_printInt(nFault);
    lcd_print(" E"); lcd_printInt(nEmpty);
    lcd_print(" R"); lcd_printInt(nRecheck);
  } else {
    int c = page - 1;
    int t = classify(c);

    lcd_setCursor(0, 0); lcd_print("IN");
    lcd_setCursor(2, 0); lcd_printInt(page);

    lcd_setCursor(4, 0); lcd_print(typeName(t));

    if (t == 0) {
      // 正常：显示 60°C 档的实测温度
      lcd_setCursor(10, 0); lcd_printFloat(mT[2][c]);
    }
  }
}

// BEGIN_WIFI_SNAPSHOT
// UNO D1/TX -> 1kΩ -> ESP RX；ESP RX 节点再以 2kΩ 接 GND。
// 与 ESP 共地。ESP 单独用 3.3V 稳压供电。串口为 115200 bit/s。
// 完整 JSON 一行一包，边生成边发送，避免在 Uno SRAM 中拼接长字符串。

unsigned long lastSnapshotMs = 0;

void sendWifiSnapshot() {
  Serial.print(F("{\"schema\":1,\"device_id\":\"detector-01\",\"sequence\":"));
  Serial.print(snapshotSequence);
  Serial.print(F(",\"uptime_ms\":"));
  Serial.print(millis());
  Serial.print(F(",\"completed_stages\":"));
  Serial.print(step);
  Serial.print(F(",\"vref_mv\":"));
  Serial.print(DETECTOR_VREF_MV);
  Serial.print(F(",\"channels\":["));
  for (int c = 0; c < 6; c++) {
    if (c > 0) Serial.print(',');
    Serial.print(F("{\"input\":"));
    Serial.print(c + 1);
    Serial.print(F(",\"temperature_c\":["));
    for (int s = 0; s < 3; s++) {
      if (s > 0) Serial.print(',');
      if (s < step) Serial.print(mT[s][c], 2);
      else Serial.print(F("null"));
    }
    Serial.print(F("],\"voltage_mv\":["));
    for (int s = 0; s < 3; s++) {
      if (s > 0) Serial.print(',');
      if (s < step) Serial.print(mVavg[s][c], 1);
      else Serial.print(F("null"));
    }
    Serial.print(F("],\"span_c\":["));
    for (int s = 0; s < 3; s++) {
      if (s > 0) Serial.print(',');
      if (s < step) Serial.print(mVpp[s][c], 2);
      else Serial.print(F("null"));
    }
    Serial.print(F("],\"status\":\""));
    if (step == 3) Serial.print(typeName(classify(c)));
    else Serial.print(F("pending"));
    Serial.print(F("\"}"));
  }
  Serial.print(F("]"));
  Serial.println('}');
  lastSnapshotMs = millis();
}
// END_WIFI_SNAPSHOT

// ==================== 按键 ====================
void doMeasure() {
  showMeasuring();
  measureStep(step);
#if SERIAL_DEBUG
  Serial.print("Step "); Serial.print(step + 1); Serial.println(":");
  for (int c = 0; c < 6; c++) {
    Serial.print("  IN"); Serial.print(c + 1);
    Serial.print("  Vadc="); Serial.print(mVavg[step][c], 1);
    Serial.print("mV  Vsrc=");
    Serial.print(mVavg[step][c] * DETECTOR_PULLDOWN_COMP, 1);
    Serial.print("mV  T="); Serial.print(mT[step][c], 2);
    Serial.print("C  Vpp="); Serial.print(mVpp[step][c], 2);
    Serial.println("C");
  }
  if (step == 2) {
    Serial.println("Classification:");
    for (int c = 0; c < 6; c++) {
      Serial.print("  IN"); Serial.print(c + 1);
      Serial.print(" = "); Serial.println(typeName(classify(c)));
    }
  }
#endif
  step++;
  if (step >= 3) page = 0;
  snapshotSequence++;
  sendWifiSnapshot();
}

void doReset() {
  step = 0;
  page = 0;
  snapshotSequence++;
  for (int s = 0; s < 3; s++)
    for (int c = 0; c < 6; c++) { mT[s][c] = 0; mVavg[s][c] = 0; mVpp[s][c] = 0; }
  sendWifiSnapshot();
}

void handleButton() {
  if (digitalRead(BTN_PIN) != HIGH) return;

  delay(20);                                   // 消抖
  if (digitalRead(BTN_PIN) != HIGH) return;

  if (step < 3) {
    // 测量阶段：按下即测这一档
    while (digitalRead(BTN_PIN) == HIGH) delay(5);
    doMeasure();
  } else {
    // 结果阶段：短按翻页，长按 >1s 复位
    unsigned long t0 = millis();
    while (digitalRead(BTN_PIN) == HIGH) {
      delay(10);
      if (millis() - t0 > 1000) {
        doReset();
        while (digitalRead(BTN_PIN) == HIGH) delay(10);
        return;
      }
    }
    page = (page + 1) % 7;
  }
}

// ==================== 主程序 ====================
int lastKey = -1;

void setup() {
  Serial.begin(115200);
  lcd_init();
  pinMode(BTN_PIN, INPUT);   // 外部 10k 下拉
  for (int c = 0; c < 6; c++) pinMode(A0 + c, INPUT);
  doReset();

}

void loop() {
  handleButton();
  // 采样期间无网络等待。空闲时每 10 秒重发当前快照，供模块重启后恢复显示。
  if (millis() - lastSnapshotMs >= 10000UL) sendWifiSnapshot();

  int key = step * 10 + page;
  if (key != lastKey) {
    lastKey = key;
    if (step < 3) showPrompt();
    else          showResult();
  }
}
