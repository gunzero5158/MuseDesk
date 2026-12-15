"""模拟中转站：用于在没有真实 key 的情况下验证 WebUI 全流程。

运行：.venv/bin/python tests/mock_upstream.py   （监听 127.0.0.1:9900）
WebUI 设置：方舟格式 Base URL = http://127.0.0.1:9900/api/v3，Key 随便填（"bad" 会返回 401）
         OpenAI 格式 Base URL = http://127.0.0.1:9900/v1
提示词包含 "FAIL" 时任务会失败。
"""
import time
import uuid
from pathlib import Path

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse

app = FastAPI()
TASKS: dict[str, dict] = {}
SAMPLE = Path(__file__).with_name("sample.mp4")
LAST = Path(__file__).with_name("sample_last.jpg")
DONE_AFTER = 6
# 没有真实样片时写入占位字节（只用于验证下载/转存流程）
if not SAMPLE.exists():
    SAMPLE.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 2048)
if not LAST.exists():
    LAST.write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 512)


def check(auth: str | None):
    if not auth or not auth.startswith("Bearer ") or auth.endswith(" bad"):
        raise HTTPException(401, detail={"error": {"code": "AuthenticationError", "message": "invalid api key"}})


def text_of(body: dict) -> str:
    if "prompt" in body:
        return body["prompt"]
    return " ".join(c.get("text", "") for c in body.get("content", []) if c.get("type") == "text")


def state(t: dict) -> str:
    age = time.time() - t["created"]
    if age < 2:
        return "queued"
    if age < DONE_AFTER:
        return "running"
    return "failed" if "FAIL" in text_of(t["body"]) else "succeeded"


@app.post("/api/v3/contents/generations/tasks")
async def ark_create(req: Request, authorization: str | None = Header(None)):
    check(authorization)
    body = await req.json()
    if not body.get("model") or not body.get("content"):
        raise HTTPException(400, detail={"error": {"code": "InvalidParameter", "message": "model/content required"}})
    tid = "cgt-" + uuid.uuid4().hex[:12]
    TASKS[tid] = {"created": time.time(), "body": body}
    print("CREATE ark", tid, {k: v for k, v in body.items() if k != "content"}, [c.get("role", c["type"]) for c in body["content"]])
    return {"id": tid}


@app.get("/api/v3/contents/generations/tasks/{tid}")
async def ark_get(tid: str, req: Request, authorization: str | None = Header(None)):
    check(authorization)
    if tid not in TASKS:
        raise HTTPException(404, detail={"error": {"code": "ResourceNotFound", "message": "task not found"}})
    t = TASKS[tid]
    st = state(t)
    out = {"id": tid, "model": t["body"]["model"], "status": st, "created_at": int(t["created"])}
    base = str(req.base_url).rstrip("/")
    if st == "succeeded":
        out["content"] = {"video_url": f"{base}/files/{tid}.mp4?sig=abc"}
        if t["body"].get("return_last_frame"):
            out["content"]["last_frame_url"] = f"{base}/files/{tid}_last.jpg?sig=abc"
        out["usage"] = {"completion_tokens": 87300, "total_tokens": 87300}
    if st == "failed":
        out["error"] = {"code": "OutputVideoSensitiveContentDetected", "message": "模拟失败：内容审核未通过"}
    return out


@app.post("/v1/videos")
async def oa_create(req: Request, authorization: str | None = Header(None)):
    check(authorization)
    body = await req.json()
    tid = "video_" + uuid.uuid4().hex[:12]
    TASKS[tid] = {"created": time.time(), "body": body}
    print("CREATE openai", tid, {k: v for k, v in body.items() if k != "content"})
    return {"id": tid, "object": "video", "status": "queued"}


@app.get("/v1/videos/{tid}")
async def oa_get(tid: str, authorization: str | None = Header(None)):
    check(authorization)
    if tid not in TASKS:
        raise HTTPException(404, detail={"error": {"message": "not found"}})
    st = {"queued": "queued", "running": "in_progress", "succeeded": "completed", "failed": "failed"}[state(TASKS[tid])]
    out = {"id": tid, "object": "video", "status": st, "progress": 50}
    if st == "failed":
        out["error"] = {"message": "模拟失败"}
    return out


@app.get("/v1/videos/{tid}/content")
async def oa_content(tid: str, authorization: str | None = Header(None)):
    check(authorization)
    return FileResponse(SAMPLE, media_type="video/mp4")


@app.get("/files/{name}")
async def files(name: str):
    if name.endswith(".jpg"):
        return FileResponse(LAST, media_type="image/jpeg")
    return FileResponse(SAMPLE, media_type="video/mp4")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=9900, log_level="warning")
