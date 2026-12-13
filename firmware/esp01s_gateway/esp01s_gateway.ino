/* ESP-01S gateway, ESP8266 Arduino Core 3.1.2, ArduinoJson 6.21.5.
 * Generic ESP8266 Module, flash 1 MB, flash mode DOUT.
 * RX receives UNO D1 through a 5V -> 3.3V divider at 115200 baud.
 * The ESP has its own firmware. AT firmware is replaced by this sketch.
 */
#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <ESP8266HTTPClient.h>
#include <ArduinoJson.h>

// 可填你自己的 2.4GHz WiFi，空字符串时使用下方热点直接看数据。
const char WIFI_SSID[] = "";
const char WIFI_PASSWORD[] = "";
const char AP_NAME[] = "Detector-ESP01S";
const char AP_PASSWORD[] = "Detector1234";
// 可选 HTTP JSON 接收接口，例如 http://192.168.1.100:8000/api/v1/readings。
// 留空时通过 ESP 自带网页查看。此版转发接口采用 http://，支持自定义 Bearer token。
const char UPLOAD_URL[] = "";
const char UPLOAD_TOKEN[] = "";

ESP8266WebServer server(80);
StaticJsonDocument<4096> packet;
char serialLine[3000];
size_t serialLength = 0;
bool discardLine = false;
String latestJson;
unsigned long lastReceivedMs = 0;
unsigned long lastUploadMs = 0;
bool uploadPending = false;
int lastHttpStatus = 0;
unsigned long invalidPackets = 0;

#include "wave_http.h"

const char PAGE[] PROGMEM = R"HTML(<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>六路温度检测器</title>
<style>body{font:16px system-ui,sans-serif;color:#17353c;background:#f6f1e6;margin:0;padding:24px}main{max-width:1240px;margin:auto}h1{font-size:26px}p{line-height:1.6}section{background:white;padding:18px;border-radius:10px;overflow:auto}table{border-collapse:collapse;width:100%;white-space:nowrap}td,th{text-align:left;padding:14px 12px;border-bottom:1px solid #d7e3e7}th{background:#eef6f7}small{color:#56717a}</style>
<main><h1>六路温度检测器</h1><p id="connection" role="status">正在读取模块状态…</p>
<section><p id="progress">等待检测器数据</p><table><thead><tr><th>通道</th><th>10 ℃ 档</th><th>30 ℃ 档</th><th>60 ℃ 档</th><th>判定</th></tr></thead><tbody id="rows"></tbody></table></section>
<p id="upload"></p><small>每秒读取模块保存的最新快照，每档测量结束更新读数。温度单位为 ℃。</small><section style="margin-top:18px">
<style>
#picker{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;margin:10px 0}
#picker button{border:1px solid #cfcdbf;border-radius:6px;background:white;padding:10px 0;color:#32443a;font-weight:bold}
#picker [aria-pressed=true]{background:#09674e;color:white}
#summary{display:grid;grid-template-columns:repeat(3,1fr);text-align:center;font-size:14px}
#summary b{display:block;margin-top:6px}
@media(max-width:560px){body{padding:8px}section{padding:10px}}
</style>
<div id="picker"></div><b id="waveTitle">等待采样</b>
<canvas id="plot" style="display:block;width:100%;height:clamp(310px,48vh,580px)"></canvas>
<div id="summary"></div>
</section>
<script>
let traces=[],batchKey='',waveKey='',selected=0,origin=0,stage=0,lastRx=0,snapshot=null,latest=0;
const canvas=document.getElementById('plot'),ctx=canvas.getContext('2d');
const buttons=Array.from({length:6},(_,j)=>{
 const b=document.createElement('button');b.textContent='IN'+(j+1);
 b.onclick=()=>{selected=j;drawTraces()};
 document.getElementById('picker').appendChild(b);return b;
});
const means=[10,30,60].map(t=>{
 const d=document.createElement('div');d.textContent=t+' ℃ 档';
 const b=document.createElement('b');d.appendChild(b);document.getElementById('summary').appendChild(d);return b;
});
function updateAverages(data){snapshot=data;drawTraces()}
function drawTraces(){
 buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===selected)));
 const ch=snapshot&&snapshot.channels[selected];
 means.forEach((b,k)=>b.textContent=(!ch||ch.voltage_mv[k]===null?'—':(ch.voltage_mv[k]/1000).toFixed(4)+' V'));
 const a=traces[selected]||[],w=canvas.clientWidth,h=canvas.clientHeight;
 const ratio=Math.min(2,window.devicePixelRatio||1);
 if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
   canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
 }
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);ctx.font='12px Arial';
 const title=document.getElementById('waveTitle');
 if(!a.length){title.textContent='等待采样';return}
 const ys=a.map(p=>p[1]),lo=Math.max(0,Math.min(...ys)-.015),hi=Math.max(...ys)+.015;
 const waiting=snapshot&&stage<3&&snapshot.completed_stages===stage;
 const end=Math.max(250,latest+(waiting?Math.min(30000,performance.now()-lastRx):0));
 title.textContent='IN'+(selected+1)+'　'+a[a.length-1][1].toFixed(4)+' V　'+(end/1000).toFixed(1)+' s';
 const x=t=>51+t/end*(w-82),y=v=>h-35-(v-lo)*(h-62)/(hi-lo);
 ctx.strokeStyle='#dcdcd6';ctx.fillStyle='#505852';ctx.lineWidth=1;
 ctx.fillText('电压 (V)',5,14);
 for(let k=0;k<=5;k++){
 const v=lo+(hi-lo)*k/5;ctx.fillText(v.toFixed(3),4,y(v)+4);
 ctx.beginPath();ctx.moveTo(51,y(v));ctx.lineTo(w-31,y(v));ctx.stroke();
 }
 const ticks=w<500?3:6;
 for(let k=0;k<=ticks;k++){
 const t=end*k/ticks;ctx.fillText((t/1000).toFixed(end<1000?2:1)+' s',x(t)-15,h-12)
 }
 ctx.strokeStyle='#08785b';ctx.lineWidth=2;ctx.beginPath();
 a.forEach(([t,v,s],k)=>{if(!k||s!==a[k-1][2]||t-a[k-1][0]>95)ctx.moveTo(x(t),y(v));else ctx.lineTo(x(t),y(v))});ctx.stroke();
}
window.addEventListener('resize',drawTraces);
async function pollWave(){
 try{
 const r=await fetch('/api/wave',{cache:'no-store'}),w=await r.json();
 if(!w){batchKey='';waveKey='';traces=[];latest=0;drawTraces();return}
 const batch=w.device_id+'-'+(w.sequence-w.stage),key=w.started_ms+'-'+w.stage;
 if(batch!==batchKey||w.stage<stage||(w.stage===stage&&waveKey!==key)){
  batchKey=batch;origin=w.started_ms;traces=buttons.map(()=>[]);latest=0;
 }
 waveKey=key;stage=w.stage;
 const offset=(w.started_ms-origin)>>>0;
 for(const row of w.frames)traces.forEach((a,j)=>{
 const val=parseInt(row.slice(j*6,j*6+6),16),t=offset+(val>>10);
 if(val!==0xffffff&&(!a.length||t>a[a.length-1][0])){
  a.push([t,(val&1023)*w.vref_mv/1023000,stage]);latest=Math.max(latest,t);lastRx=performance.now();
 }
 });
 drawTraces()
 }catch{document.getElementById('waveTitle').textContent='曲线连接中断，正在重试'}
 finally{setTimeout(pollWave,250)}
}
drawTraces();pollWave()
</script>
</main>
<script>
const names={pending:'待完成三档',nor:'正常',open:'断线',drift:'漂移',degrad:'退化',bias:'固差',empty:'空载',recheck:'待复测'};
function cell(row,text){const td=document.createElement('td');td.textContent=text;row.appendChild(td);}
function render(s){
 const d=s.data;updateAverages(d);
 document.getElementById('connection').textContent=(s.age_s===null?'尚未收到检测器数据':s.age_s>30?'数据已过期，上次接收距今 '+s.age_s+' 秒':'已接收检测器数据，距今 '+s.age_s+' 秒')+' · 路由器连接'+(s.wifi_connected?'正常':'未建立');
 document.getElementById('progress').textContent=d?'已完成 '+d.completed_stages+' / 3 档测量':'等待检测器数据';
 const body=document.getElementById('rows');body.replaceChildren();
 for(let i=0;i<6;i++){
  const c=d?d.channels[i]:null;const row=document.createElement('tr');cell(row,'IN'+(i+1));
  for(let k=0;k<3;k++)cell(row,c&&c.temperature_c[k]!==null?c.temperature_c[k].toFixed(2):'—');
  cell(row,c?names[c.status]||c.status:'等待数据');body.appendChild(row);
 }
 document.getElementById('upload').textContent=s.upload_enabled?'网站转发 HTTP 状态 '+s.http_status+'（0 为尚未尝试，200～299 为服务器成功响应）':'网站转发接口尚未配置';
}
async function refresh(){try{const r=await fetch('/api/status',{cache:'no-store'});if(!r.ok)throw Error();render(await r.json());}catch(e){document.getElementById('connection').textContent='无法连接模块，请检查 WiFi。';}finally{setTimeout(refresh,1000);}}
refresh();
</script></html>)HTML";

bool validPacket() {
  if (packet["schema"].as<int>() != 1 || !packet["device_id"].is<const char*>()) return false;
  if (!packet["completed_stages"].is<int>()) return false;
  int stages = packet["completed_stages"];
  if (stages < 0 || stages > 3) return false;
  JsonArray channels = packet["channels"].as<JsonArray>();
  if (channels.size() != 6) return false;
  for (int c = 0; c < 6; c++) {
    JsonObject channel = channels[c];
    if (channel["input"].as<int>() != c + 1 || !channel["status"].is<const char*>()) return false;
    for (const char* key : {"temperature_c", "voltage_mv", "span_c"}) {
      JsonArray values = channel[key].as<JsonArray>();
      if (values.size() != 3) return false;
      for (int s = 0; s < 3; s++) {
        if (s < stages && !values[s].is<float>()) return false;
        if (s >= stages && !values[s].isNull()) return false;
      }
    }
  }
  return true;
}

void receiveByte(char ch) {
  if (ch == '\r') return;
  if (ch == '\n') {
    if (!discardLine && serialLength > 0) {
      serialLine[serialLength] = '\0';
      if(serialLine[0]=='@') {
        if (receiveWave(serialLine,serialLength)) lastWaveRx=millis();
        else badSweeps++;
        serialLength=0;
        return;
      }
      DeserializationError error = deserializeJson(packet, serialLine);
      if (!error && validPacket()) {
        uint32_t seq=packet["sequence"].as<uint32_t>();
        uint32_t up=packet["uptime_ms"].as<uint32_t>();
        const char *id=packet["device_id"].as<const char*>();
        urgentSnapshot=urgentSnapshot || !latestJson.length() || seq!=latestSeq || up<latestUptime;
        if (packet["completed_stages"].as<int>()==0 || (waveDevice.length() && waveDevice!=id)
            || (waveCount && waveSequence!=seq)) {
          waveCount=waveSent=0;
          waveHttpStatus=0;
        }
        waveDevice=id; latestSeq=seq; latestUptime=up;
        latestJson = "";
        serializeJson(packet, latestJson);
        lastReceivedMs = millis();
        uploadPending = true;
      } else invalidPackets++;
    }
    serialLength = 0;
    discardLine = false;
    return;
  }
  if (discardLine) return;
  if (serialLength >= sizeof(serialLine) - 1) {
    discardLine = true;
    invalidPackets++;
    return;
  }
  serialLine[serialLength++] = ch;
}

void showStatus() {
  String response;
  response.reserve(latestJson.length() + 240);
  response = F("{\"wifi_connected\":");
  response += WiFi.status() == WL_CONNECTED ? "true" : "false";
  response += F(",\"age_s\":");
  response += latestJson.length() ? String((millis() - lastReceivedMs) / 1000UL) : String("null");
  response += F(",\"upload_enabled\":");
  response += UPLOAD_URL[0] ? "true" : "false";
  response += F(",\"http_status\":");
  response += lastHttpStatus;
  response += F(",\"invalid_packets\":");
  response += invalidPackets;
  response += F(",\"wave_http_status\":"); response+=waveHttpStatus;
  response += F(",\"bad_sweeps\":"); response+=badSweeps;
  response += F(",\"sweeps\":"); response+=waveCount;
  response += F(",\"data\":");
  response += latestJson.length() ? latestJson : String("null");
  response += '}';
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json; charset=utf-8", response);
}

void uploadLatest() {
  if (!uploadPending || !UPLOAD_URL[0] || WiFi.status() != WL_CONNECTED) return;
  if (!urgentSnapshot && millis() - lastUploadMs < 10000UL) return;
  urgentSnapshot=false;
  lastUploadMs = millis();
  if (strncmp(UPLOAD_URL, "http://", 7) != 0) {
    lastHttpStatus = -1000; // 本版上传地址须为 HTTP。
    return;
  }
  WiFiClient client;
  client.setTimeout(1500);
  HTTPClient http;
  http.setTimeout(1500);
  if (!http.begin(client, UPLOAD_URL)) {
    lastHttpStatus = -1001;
    return;
  }
  http.addHeader("Content-Type", "application/json");
  if (UPLOAD_TOKEN[0]) http.addHeader("Authorization", String("Bearer ") + UPLOAD_TOKEN);
  lastHttpStatus = http.POST(latestJson);
  uploadPending = lastHttpStatus < 200 || lastHttpStatus >= 300;
  http.end();
}

void setup() {
  Serial.setRxBufferSize(8192);
  initWave();
  Serial.begin(115200);
  Serial.setDebugOutput(false);
  latestJson.reserve(2400);
  WiFi.persistent(false);
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_NAME, AP_PASSWORD);
  WiFi.setAutoReconnect(true);
  if (WIFI_SSID[0]) WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  server.on("/", HTTP_GET, []() { server.send_P(200, "text/html; charset=utf-8", PAGE); });
  server.on("/api/status", HTTP_GET, showStatus);
  server.on("/api/wave",HTTP_GET,showWave);
  server.begin();
}

void loop() {
  while (Serial.available()) receiveByte((char)Serial.read());
  server.handleClient();
  // 半包接收完再做网络操作，以降低慢服务器导致串口溢出的概率。
  if (serialLength == 0 && !Serial.available()) {
    uploadLatest();
    if (!Serial.available()) uploadWave();
  }
  yield();
}
