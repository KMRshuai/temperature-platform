#pragma once
// A bounded retransmission window. Each row has 6 independent time/ADC pairs.
static const uint16_t WAVE_ROWS = 96;
static char sweeps[WAVE_ROWS][37];
static uint32_t waveStart, waveSequence;
static uint16_t waveRef, waveCount, waveSent;
static uint8_t waveStage;

static uint32_t readHex(const char *s, uint8_t n) {
  uint32_t v=0;
  while (n--) {
    char c=*s++;
    v=(v<<4) | (c<='9' ? c-'0' : c-'A'+10);
  }
  return v;
}
static bool receiveWave(const char *line, size_t len) {
  if (len!=60 || line[0]!='@' || line[1]<'1' || line[1]>'3') return false;
  uint8_t crc=0;
  for (size_t i=0;i<len;i++) {
    char c=line[i];
    if (i && !(c>='0' && c<='9') && !(c>='A' && c<='F')) return false;
    if (i>=58) continue;
    crc^=c;
    for (int j=0;j<8;j++) crc=(crc&128)?(crc<<1)^7:crc<<1;
  }
  if (crc!=readHex(line+58,2)) return false;
  uint8_t stage=line[1]-'0';
  uint32_t seq=readHex(line+2,8), start=readHex(line+10,8);
  uint16_t ref=readHex(line+18,4);
  if (!ref || ref>10000) return false;
  uint32_t last=0;
  for (int j=0;j<6;j++) {
    uint32_t w=readHex(line+22+6*j,6);
    if (w==0xFFFFFF && j) {last=0xFFFFFFFF;continue;}
    if ((w>>10)>8010 || (j && (w>>10)<=last)) return false;
    last=w>>10;
  }
  if (seq!=waveSequence || start!=waveStart || stage!=waveStage) {
    waveSent=waveCount=0;
    waveStart=start; waveSequence=seq; waveStage=stage; waveRef=ref;
  }
  if (ref!=waveRef || waveCount>=300) return false;
  char *dst=sweeps[waveCount++ % WAVE_ROWS];
  memcpy(dst,line+22,36);
  dst[36]=0;
  return true;
}
