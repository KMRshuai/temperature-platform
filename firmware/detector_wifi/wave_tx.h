#pragma once
// Side stream only. One line fits inside the UNO HardwareSerial TX ring.
// No ADC access, dynamic allocation, LCD work, or network waiting here.
static uint32_t waveWords[6];
static void waveHex(char *out, uint32_t value, uint8_t digits) {
  while (digits) {
    uint8_t d = value & 15;
    out[--digits] = d < 10 ? '0' + d : 'A' + d - 10;
    value >>= 4;
  }
}
static void emitSweep(uint8_t stage, uint32_t sequence, uint32_t startMs,
                      uint16_t vref, uint8_t used) {
  char line[61];
  if (!used || Serial.availableForWrite() < (int)sizeof(line)) return;
  line[0] = '@';
  line[1] = '1' + stage;
  waveHex(line + 2, sequence, 8);
  waveHex(line + 10, startMs, 8);
  waveHex(line + 18, vref, 4);
  for (uint8_t j=0; j<6; j++)
    waveHex(line + 22 + 6*j, j < used ? waveWords[j] : 0xFFFFFFUL, 6);
  uint8_t crc = 0;
  for (uint8_t j=0; j<58; j++) {
    crc ^= line[j];
    for (uint8_t bit=0; bit<8; bit++)
      crc = (crc & 128) ? (crc << 1) ^ 7 : crc << 1;
  }
  waveHex(line + 58, crc, 2);
  line[60] = '\n';
  Serial.write((const uint8_t*)line, sizeof(line));
}
