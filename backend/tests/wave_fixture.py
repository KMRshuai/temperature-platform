"""Host-only comparison of input sketch and supplied live build with identical ADC and clock stubs.
Usage: python wave_fixture.py original/detector_wifi.ino output.json
Requires g++ on PATH. Does not communicate with physical devices.
"""

import json, sys, subprocess, tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[2] / "firmware"
original = Path(sys.argv[1]).read_text(encoding="utf-8-sig")
current = (root / "detector_wifi/detector_wifi.ino").read_text(encoding="utf8")


def cut(s, a, b):
    return s[s.index(a) : s.index(b, s.index(a))]


for a, b in [
    ("#define BTN_PIN", "#define LCD_RS"),
    ("int classify(int c)", "void showPrompt()"),
    ("void sendWifiSnapshot()", "// END_WIFI_SNAPSHOT"),
    ("void doMeasure()", "void loop()"),
]:
    assert cut(current, a, b) == cut(original, a, b), a

stub = r"""
#include <iostream>
#include <iomanip>
#include <cmath>
#include <cstring>
#include <cassert>
#include <cstdint>
#define F(s) s
#define A0 0
unsigned long us=2000000;
unsigned long millis(){return us/1000;}
void delay(int ms){us+=ms*1000;}
void delayMicroseconds(int n){us+=n;}
void showSamplingCountdown(int,unsigned long){delay(20);}
struct Port {
  template<class T> void print(T x){std::cout<<x;}
  void print(double x,int digits){std::cout<<std::fixed<<std::setprecision(digits)<<x;}
  void println(char x){std::cout<<x<<std::endl;}
  void flush(){}
  int availableForWrite(){return 63;}
  void write(const uint8_t* p,size_t n){
#ifdef LIVE
    char buf[64]={};
    memcpy(buf,p,n);
    assert(n==61 && buf[60]=='\n');
    buf[60]=0;
    assert(receiveWave(buf,n-1));
    assert(!strcmp(sweeps[(waveCount-1)%WAVE_ROWS],std::string(buf+22,36).c_str()));
    assert(waveStage>=1 && waveStage<=3 && waveRef==5060 && waveSequence==waveStage+1);
    std::cout<<buf<<std::endl;
    buf[22]=buf[22]=='0'?'1':'0';
    assert(!receiveWave(buf,n-1));
    assert(!receiveWave(buf,n-2));
#endif
  }
} Serial;
"""
adc = r"""
int analogRead(int pin){
 us+=104;
 const double t[]={10,30,60};
 double x=t[step];
 if(pin==1)x=84;
 if(pin==2)x+=2*sin(us/100000.);
 if(pin==3)x*=.94;
 if(pin==4)x+=1.7;
 if(pin==5)x=0;
 return (int)round(x*58.82/1.01*1023/5060);
}
"""
main = r"""
int main(){
 snapshotSequence=1;sendWifiSnapshot();
 while(step<3){
   delay(1300);
   measureStep(step);step++;snapshotSequence++;sendWifiSnapshot();
 }
 delay(10000);sendWifiSnapshot();
}
"""


def run(s, live):
    with tempfile.TemporaryDirectory() as tmp:
        cpp = Path(tmp) / "host.cpp"
        exe = Path(tmp) / "host.exe"
        header = (
            '#include <cstdint>\n#include <cstring>\n#define LIVE\n#include "wave_rx.h"\n'
            if live
            else ""
        )
        parts = [
            header,
            stub,
            cut(s, "#define DETECTOR_VREF_MV", "#define LCD_RS"),
            cut(s, "double mT[3]", "void showSamplingCountdown"),
            adc,
            '#include "wave_tx.h"\nunsigned long snapshotSequence=0;' if live else "",
            cut(s, "void measureStep(int s)", "void showPrompt()"),
            cut(s, "// BEGIN_WIFI_SNAPSHOT", "// END_WIFI_SNAPSHOT"),
            main,
        ]
        cpp.write_text("\n".join(parts), encoding="utf8")
        subprocess.run(
            [
                "g++",
                "-std=c++17",
                "-I",
                str(root / "esp01s_gateway"),
                "-I",
                str(root / "detector_wifi"),
                str(cpp),
                "-o",
                str(exe),
            ],
            check=True,
        )
        return subprocess.check_output([str(exe)]).decode().splitlines()


before = run(original, False)
after = run(current, True)
assert before == [line for line in after if line.startswith("{")]
samples = list(map(json.loads, before))
stages = []
for n in [1, 2, 3]:
    lines = [line for line in after if line.startswith("@" + str(n))]
    assert len(lines) > 200
    head = lines[0]
    frames = [l[22:58] for l in lines]
    for j, c in enumerate(samples[n]["channels"]):
        words = [
            int(f[j * 6 : j * 6 + 6], 16)
            for f in frames
            if f[j * 6 : j * 6 + 6] != "FFFFFF"
        ]
        raw = [w & 1023 for w in words]
        ts = [w >> 10 for w in words]
        assert ts == sorted(set(ts)) and 7900 < ts[-1] <= 8001
        assert abs(sum(raw) / len(raw) / 1023 * 5060 - c["voltage_mv"][n - 1]) < 0.051
        assert (
            abs((max(raw) - min(raw)) / 1023 * 5060 * 1.01 / 58.82 - c["span_c"][n - 1])
            < 0.006
        )
    stages.append(
        dict(
            device_id=samples[0]["device_id"],
            sequence=int(head[2:10], 16),
            started_ms=int(head[10:18], 16),
            stage=n,
            vref_mv=int(head[18:22], 16),
            frames=frames,
        )
    )
    print("stage", n, "sweeps", len(frames), "last row", frames[-1])
print(
    "identical snapshots",
    len(before),
    "statuses",
    [c["status"] for c in samples[3]["channels"]],
)
Path(sys.argv[2]).write_text(
    json.dumps(dict(samples=samples, stages=stages)), encoding="utf8"
)
