import os
import threading
import webbrowser
import urllib.request
import time
import uvicorn
from backend.app.database import init


def open_when_ready(url):
    for _ in range(40):
        try:
            with urllib.request.urlopen(url + "/api/health", timeout=1):
                webbrowser.open(url)
            return
        except OSError:
            time.sleep(0.3)


if __name__ == "__main__":
    init()
    host = os.getenv("HOST_IP", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    if host != "127.0.0.1" and not os.getenv("READ_TOKEN"):
        raise SystemExit("局域网模式请在 .env 设置独立的 READ_TOKEN")
    url = f"http://{host}:{port}"
    print("检测平台", url, flush=True)
    if os.getenv("OPEN_BROWSER", "1") == "1":
        threading.Thread(target=open_when_ready, args=(url,), daemon=True).start()
    uvicorn.run("backend.app.main:app", host=host, port=port, access_log=False)
