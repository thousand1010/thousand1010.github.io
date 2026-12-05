"""HTTP API example. Set ROI_API_BASE and ROI_API_KEY in your environment."""
import json
import os
import urllib.request

base = os.environ.get("ROI_API_BASE", "http://127.0.0.1:3002").rstrip("/")
key = os.environ["ROI_API_KEY"]
payload = {
    "symbol": "BTC",
    "input": {
        "side": "long", "quantity": "0.01", "leverage": "10",
        "account": "1000", "target": "5", "fundingCount": "1",
    },
}
request = urllib.request.Request(
    base + "/v1/calculate", data=json.dumps(payload).encode("utf-8"),
    headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
    method="POST",
)
with urllib.request.urlopen(request, timeout=15) as response:
    result = json.load(response)
print(json.dumps(result, ensure_ascii=False, indent=2))
