import base64
import json
import sys
from curl_cffi import requests


def main() -> None:
    session = requests.Session(impersonate="chrome")

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue

        req_id = None
        try:
            payload = json.loads(line)
            if payload.get("cmd") == "quit":
                break

            req_id = payload.get("id")
            url = payload["url"]
            headers = payload.get("headers") or {}
            timeout = float(payload.get("timeout", 30))
            proxy = payload.get("proxy")

            proxies = {"http": proxy, "https": proxy} if proxy else None
            resp = session.get(
                url,
                headers=headers,
                proxies=proxies,
                timeout=timeout,
                allow_redirects=True,
            )

            content_type = resp.headers.get("content-type", "")
            body_b64 = base64.b64encode(resp.content).decode("ascii")
            out = {
                "id": req_id,
                "ok": 200 <= resp.status_code < 300,
                "status": resp.status_code,
                "statusText": getattr(resp, "reason", "") or "",
                "contentType": content_type,
                "bodyBase64": body_b64,
            }
        except Exception as exc:
            out = {
                "id": req_id,
                "ok": False,
                "status": 0,
                "statusText": "PythonFetchError",
                "contentType": "",
                "bodyBase64": "",
                "error": str(exc),
            }

        sys.stdout.write(json.dumps(out) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
