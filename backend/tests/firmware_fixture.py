"""Optional host test. Extract original functions without changing the input sketch."""

import sys
from pathlib import Path
import subprocess
import tempfile

source = Path(sys.argv[1]).read_text(encoding="utf-8-sig")
parts = [
    source[source.index(a) : source.index(b)]
    for a, b in [
        ("#define DETECTOR_VREF_MV", "#define LCD_RS"),
        ("double mT[3]", "void showSamplingCountdown"),
        ("int classify(int c)", "void showPrompt()"),
        ("unsigned long snapshotSequence", "// END_WIFI_SNAPSHOT"),
    ]
]
stub = r"""
#include <iostream>
#include <cmath>
#include <iomanip>
#define F(x) x
unsigned long now=1500;
unsigned long millis(){return now;}
struct Port {
 template<class T> void print(T x){std::cout<<x;}
 void print(double x,int digits){std::cout<<std::fixed<<std::setprecision(digits)<<x;}
 void println(char x){std::cout<<x<<std::endl;}
} Serial;
"""
main = """
int main(){
 double t[3][6]={{10,84,10,9.39,11.6,0},{30,84,30,28.19,31.6,0},{60,84,60,56.39,61.6,0}};
 for(int i=0;i<3;i++)for(int j=0;j<6;j++){
  mT[i][j]=t[i][j];mVavg[i][j]=t[i][j]*58.82/1.01;mVpp[i][j]=j==2?4:0.1;
 }
 for(step=0;step<=3;step++){
  snapshotSequence++;sendWifiSnapshot();now+=10000;
 }
 step=3;sendWifiSnapshot();
}
"""
with tempfile.TemporaryDirectory() as tmp:
    cpp = Path(tmp) / "fixture.cpp"
    exe = Path(tmp) / "fixture.exe"
    cpp.write_text("\n".join([stub, *parts, main]), encoding="utf-8")
    subprocess.run(["g++", "-std=c++17", str(cpp), "-o", str(exe)], check=True)
    Path(__file__).with_name("firmware.jsonl").write_bytes(
        subprocess.check_output([str(exe)])
    )
