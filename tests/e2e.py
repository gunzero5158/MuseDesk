"""端到端测试：需要先启动 mock_upstream.py 和 app.py。
用法：python tests/e2e.py http://127.0.0.1:7861
"""
import sys
import time

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:7860"
MOCK = "http://127.0.0.1:9900"
c = httpx.Client(base_url=BASE, timeout=30)
PNG = "data:image/png;base64," + "iVBORw0KGgo" * 40


def ok(cond, msg):
    print(("  ✅ " if cond else "  ❌ ") + msg)
    if not cond:
        sys.exit(1)


def settings(protocol, base, key="sk-test-123456789"):
    r = c.post("/api/settings", json={"base_url": base, "protocol": protocol, "api_key": key, "custom_models": ["seedance-2.0"]})
    r.raise_for_status()
    return r.json()


def wait(tid, timeout=40):
    t0 = time.time()
    seen = set()
    while time.time() - t0 < timeout:
        d = c.get(f"/api/tasks/{tid}").json()
        seen.add(d["status"])
        if d["status"] in ("succeeded", "failed"):
            return d, seen
        time.sleep(1)
    raise TimeoutError(tid)


print("1. 设置与连通性")
cfg = settings("ark", f"{MOCK}/api/v3", key="bad")
ok("api_key" not in cfg["settings"] and cfg["settings"]["api_key_masked"] == "***", "key 不下发，只返回掩码")
r = c.post("/api/settings/test").json()
ok(not r["ok"] and "鉴权失败" in r["message"], f"错误 key 被识别：{r['message'][:40]}")
cfg = settings("ark", MOCK)  # 只填域名，自动补 /api/v3
ok(cfg["settings"]["effective_base"] == f"{MOCK}/api/v3", "只填域名时自动补全 /api/v3")
r = c.post("/api/settings/test").json()
ok(r["ok"], f"正确 key 连通：{r['message'][:50]}")
ok(any(m["id"] == "seedance-2.0" for m in cfg["models"]), "自定义模型出现在列表")

print("2. 方舟格式 · 文生视频（2.5，自动时长，返回尾帧）")
t = c.post("/api/tasks", json={
    "model": "doubao-seedance-2-5-260628", "prompt": "一只柴犬在雪地里奔跑，电影感",
    "ratio": "16:9", "resolution": "1080p", "duration": -1, "seed": 42,
    "generate_audio": True, "watermark": False, "return_last_frame": True,
}).json()
ok(t["status"] == "queued" and t["upstream_id"].startswith("cgt-"), f"已创建 {t['id']} → {t['upstream_id']}")
ok(t["params"]["duration"] == -1 and t["params"]["seed"] == 42, "参数原样保存")
d, seen = wait(t["id"])
ok(d["status"] == "succeeded" and d["has_video"] and d["has_last_frame"], f"成功并已转存，经历状态 {sorted(seen)}")
v = c.get(f"/api/tasks/{t['id']}/video?download=1")
ok(v.status_code == 200 and "attachment" in v.headers["content-disposition"] and len(v.content) > 1000, f"下载视频 {len(v.content)} 字节，{v.headers['content-disposition']}")
ok(c.get(f"/api/tasks/{t['id']}/last_frame").status_code == 200, "尾帧图可访问")

print("3. 方舟格式 · 首尾帧（base64 图）+ 多模态参考（2.0）")
t2 = c.post("/api/tasks", json={
    "model": "doubao-seedance-2-0-260128", "prompt": "从首帧平滑过渡到尾帧",
    "media": [{"kind": "image", "role": "first_frame", "url": PNG}, {"kind": "image", "role": "last_frame", "url": "https://x/b.jpg"}],
    "ratio": "adaptive", "resolution": "720p", "duration": 5,
}).json()
ok(t2["params"]["content"][1]["role"] == "first_frame" and t2["params"]["content"][1]["image_url"]["url"].startswith("[base64"), "首尾帧 role 正确，base64 未存入数据库")
t3 = c.post("/api/tasks", json={
    "model": "doubao-seedance-2-0-fast-260128", "prompt": "[图片1]的人物跟着[音频1]跳舞，镜头参考[视频1]",
    "media": [{"kind": "image", "url": "https://x/a.jpg"}, {"kind": "video", "url": "https://x/v.mp4"}, {"kind": "audio", "url": "https://x/a.mp3"}],
    "duration": 8, "extra": {"service_tier": "default"},
}).json()
roles = [x.get("role") for x in t3["params"]["content"][1:]]
ok(roles == ["reference_image", "reference_video", "reference_audio"], f"参考素材 role：{roles}")
ok(t3["params"].get("service_tier") == "default", "额外 JSON 参数已合并")

print("4. 失败任务")
tf = c.post("/api/tasks", json={"model": "doubao-seedance-2-0-260128", "prompt": "FAIL 测试"}).json()
d, _ = wait(tf["id"])
ok(d["status"] == "failed" and "审核" in (d["error"] or ""), f"失败原因透出：{d['error']}")

print("5. 参数错误透出")
r = c.post("/api/tasks", json={"model": "doubao-seedance-2-0-260128", "prompt": ""})
ok(r.status_code == 400, f"空提示词被拒：{r.json()['detail']}")

print("6. OpenAI /v1/videos 格式")
settings("openai", f"{MOCK}/v1")
to = c.post("/api/tasks", json={"model": "seedance-2.0", "prompt": "海边日落延时", "duration": 6, "ratio": "9:16"}).json()
ok(to["protocol"] == "openai" and to["params"]["seconds"] == "6", "OpenAI 请求体含 seconds")
d, seen = wait(to["id"])
ok(d["status"] == "succeeded" and d["has_video"], f"通过 /videos/{{id}}/content 转存成功，状态 {sorted(seen)}")

print("7. 列表 / 删除")
lst = c.get("/api/tasks").json()
ok(lst["total"] >= 5, f"任务总数 {lst['total']}")
ok(c.delete(f"/api/tasks/{tf['id']}").json()["ok"], "删除任务")
ok(c.get(f"/api/tasks/{tf['id']}").status_code == 404, "删除后 404")
for x in (t2, t3):
    wait(x["id"])
settings("ark", f"{MOCK}/api/v3")
print("\n全部通过 🎉")
