#pragma once
#include "wave_rx.h"

static String waveDevice;
static String waveUrl;
static unsigned long lastWavePost, lastWaveRx;
static int waveHttpStatus;
static bool urgentSnapshot;
static uint32_t latestSeq, latestUptime;
static unsigned long badSweeps;

// Same authenticated origin as snapshots. Never forward a token to another host.
static void initWave() {
  waveUrl=UPLOAD_URL;
  if (waveUrl.startsWith("http://") && waveUrl.endsWith("/api/v1/readings")) {
    waveUrl.remove(waveUrl.length()-8);
    waveUrl+="wave";
  } else waveUrl="";
}
static String makeWaveBody(uint16_t first,uint16_t end) {
  String body;
  body.reserve(230+40*(end-first));
  body=F("{\"device_id\":\"");
  body+=waveDevice;
  body+=F("\",\"sequence\":"); body+=waveSequence;
  body+=F(",\"stage\":"); body+=waveStage;
  body+=F(",\"started_ms\":"); body+=waveStart;
  body+=F(",\"vref_mv\":"); body+=waveRef;
  body+=F(",\"frames\":[");
  for(uint16_t i=first;i<end;i++){
    if(i!=first) body+=',';
    body+='"';body+=sweeps[i%WAVE_ROWS];body+='"';
  }
  body+=F("]}");
  return body;
}
static void uploadWave() {
  if (!waveUrl.length() || !waveDevice.length() || waveSent>=waveCount ||
      WiFi.status()!=WL_CONNECTED || millis()-lastWaveRx>3000) return;
  if (millis()-lastWavePost < (waveHttpStatus<0 || waveHttpStatus>=300 ? 650UL : 180UL)) return;
  lastWavePost=millis();
  // When overloaded, preserve recent points rather than delaying snapshots.
  uint16_t first=waveCount-waveSent>40 ? waveCount-40 : waveSent;
  String body=makeWaveBody(first,waveCount);
  WiFiClient client;
  client.setTimeout(450);
  HTTPClient http;
  http.setTimeout(450);
  if(!http.begin(client,waveUrl)){waveHttpStatus=-1001;return;}
  http.addHeader("Content-Type","application/json");
  if(UPLOAD_TOKEN[0]) http.addHeader("Authorization",String("Bearer ")+UPLOAD_TOKEN);
  waveHttpStatus=http.POST(body);
  if(waveHttpStatus>=200 && waveHttpStatus<300) waveSent=waveCount;
  http.end();
}
static void showWave(){
  server.sendHeader("Cache-Control","no-store");
  if(!waveCount){server.send(200,"application/json","null");return;}
  uint16_t first=waveCount>24 ? waveCount-24 : 0;
  server.send(200,"application/json",makeWaveBody(first,waveCount));
}
