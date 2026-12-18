import os,tempfile,sys,threading,socket,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
os.environ.update(DATA_DIR=tempfile.mkdtemp(),HOST="127.0.0.1",WEBUI_PASSWORD="",OPEN_BROWSER="0",SETTINGS_LOCKED="false",UPSTREAM_API_KEY="")
import app,httpx,uvicorn
from playwright.sync_api import sync_playwright
turns=[]
import asyncio
async def mock(r):
    print(r.url)
    if r.url.path.endswith("/images/generations") and b"image400" in r.content:
        return httpx.Response(400,headers={"x-request-id":"req_test400"},
                              json={"error":{"param":"size","message":"private image400 dummy-credential"}})
    if r.url.path.endswith("/models"):
        if "fail" in r.url.path:return httpx.Response(int(r.url.path.split("/")[2]))
        assert r.headers["authorization"]=="Bearer dummy-credential"
        return httpx.Response(200,json={"data":[{"id":"model1"},{"id":"other"}]})
    if r.url.path.endswith("completions"):
        import json
        payload=json.loads(r.content)
        if payload["model"]=="model1":
            assert payload["temperature"]==0.6
        else:
            assert payload["model"]=="model2" and "temperature" not in payload
        if payload["messages"][-1]["content"]=="quick":
            assert payload["model"]=="model2"
        if payload["messages"][-1]["content"]=="slow":
            assert payload["model"]=="model1"
        msgs=json.loads(r.content)["messages"]
        if msgs[0]["role"]=="system":
            assert "虚构小说" in msgs.pop(0)["content"]
            assert "微信公众号编辑" not in msgs[-1]["content"]
        elif msgs[-1]["content"].startswith("你是微信公众号编辑"):
            assert all(m["role"]!="system" for m in msgs)
        elif msgs[-1]["content"]=="first":
            raise AssertionError("missing novel system instruction")
        if msgs[-1]["content"].endswith("接着写第四章"):
            return httpx.Response(200,json={"choices":[{"message":{"content":"## 第四章 清晨\n\n钟声响起。\n\n船又出发了。"}}]})
        if msgs[-1]["content"].endswith("核对指定章节"):
            data=msgs[-1]["content"]
            assert "灯塔亮起" in data and "码头更新" in data and "不应引用" not in data
            assert data.index("灯塔亮起")<data.index("码头更新")
            return httpx.Response(200,json={"choices":[{"message":{"content":"参考范围正确"}}]})
        if "续写小说，" in msgs[-1]["content"]:
            if "模拟权限" in msgs[-1]["content"] or ("部分失败" in msgs[-1]["content"] and payload["model"]=="model2"):
                return httpx.Response(403,json={"error":{"message":"Access requires an eligible paid billing account in a supported region"}})
            if "模拟并发续写" in msgs[-1]["content"]:
                await asyncio.sleep(.7)
            suffix="版本甲" if payload["model"]=="model1" else "版本乙"
            return httpx.Response(200,json={"choices":[{"message":{"content":suffix}}]})
        if msgs[-1]["content"].endswith("普通发送失败"):
            return httpx.Response(429,json={"error":{"message":"dummy-credential","code":"insufficient_quota"}})
        if "本轮只创作一章衔接剧情" in msgs[-1]["content"]:
            prompt=msgs[-1]["content"]
            assert "灯塔亮起" in prompt and "船靠岸" in prompt and "远征结束" not in prompt
            return httpx.Response(200,json={"choices":[{"message":{"content":"## 迷雾\n她点亮了舷灯。\n【完稿】"}}]})
        if "统稿编辑" in msgs[-1]["content"]:
            text=msgs[-1]["content"]
            if "本次在书末新增章节" in text or "本次在书中插入新章" in text:
                assert all(x not in text for x in ("私有原文","当前范围的完整正文","完整替换稿"))
                reply="## 潮声\n码头的钟响了。\n【完稿】"
                if "本次在书中插入新章" in text:
                    reply="## 旧信\n邮差登岸。\n## 来客\n小船靠岸。\n【完稿】"
            elif text.endswith("段落排序测试"):
                assert "段落索引" in text and "[3] 终点" in text
                reply="## 第一章 开始\n@2,1\n+第二天。\n## 第二章 航行\n@3\n【完稿】"
            elif text.endswith("跨对话统稿"):
                assert "白帆" in text and "航海图" in text and "旧灯塔" in text
                assert all(x not in text for x in ("范围外", "已排除", "全篇检查", "再写一段","禁用附件"))
                reply=json.dumps(dict(complete=True,chapters=[dict(title="第二章 回航",body="白帆和旧灯塔。")]))
            elif text.endswith("测试中断"):
                reply='{"chapters":['
            else:
                if text.endswith("测试并发"):
                    await asyncio.sleep(.6)
                else:
                    assert "乙章修改" in text and "甲章原文" not in text and "丙章原文" not in text
                    assert "file snippet" in text and "夜行者" in text
                    assert "再写一段" not in text and "全篇检查" in text
                reply=json.dumps(dict(complete=True,chapters=[dict(title="第二章 回航",body="合并后的版本。")]))
            return httpx.Response(200,json={"choices":[{"message":{"content":reply}}]})
        assert len(msgs)==[1,3,5,1,7,3,4,1,3,1,1,3][len(turns)]
        turns.append(msgs)
        if msgs[-1]["content"]=="slow":
            await asyncio.sleep(1.7)
            return httpx.Response(200,json={"choices":[{"message":{"content":"slow reply"}}]})
    if r.url.path.endswith(("/tasks","/videos")):return httpx.Response(200,json={"id":"mock"})
    if r.url.path.endswith("/mock"):return httpx.Response(200,json={"status":"running"})
    return httpx.Response(200,json={"choices":[{"message":{"content":"test result"}}],"data":[{"b64_json":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="}]})
sock=socket.socket()
sock.bind(("127.0.0.1",0))
url="http://127.0.0.1:"+str(sock.getsockname()[1])
opened=[]
app.preview_dir=tempfile.TemporaryDirectory()
app.os.startfile=lambda path,op: opened.append((Path(path),op))
server=uvicorn.Server(uvicorn.Config(app.app,log_level="warning"))
threading.Thread(target=server.run,kwargs={"sockets":[sock]},daemon=True).start()
while not server.started:time.sleep(.05)
app.client=httpx.AsyncClient(transport=httpx.MockTransport(mock))
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    for tag,lang,manage in [("en-US","en","Manage models"),("ja-JP","ja","モデル管理"),("zh-HK","zh-TW","模型管理"),("zh-Hans","zh-CN","模型管理"),("fr-FR","en","Manage models")]:
        page=browser.new_page(locale=tag,viewport=dict(width=390,height=844))
        page.goto(url)
        page.wait_for_selector("#version")
        assert page.locator("html").get_attribute("lang")==lang,tag
        assert page.inner_text("#manage")==manage
        assert page.evaluate("document.body.scrollWidth")<=390,tag
        assert "MuseDesk" in page.title() and "MuseDesk" in page.inner_text("header")
        assert not page.locator("header a[href*=apimax]").count()
        page.click("#manage")
        assert page.is_visible("#partner") and "Claude" in page.inner_text("#partnerUse")
        assert page.locator("#partner a").first.get_attribute("href")=="https://apimax.io/"
        page.select_option("#provider","claude")
        assert page.is_hidden("#partner")
        assert page.locator("#manager").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        assert page.locator("#provider option").count()==7
        page.click("#close")
        page.fill("#manuscript","新对话")
        page.fill("#message","模型")
        page.select_option("#language","ja")
        assert page.input_value("#manuscript")=="新对话" and page.input_value("#message")=="模型"
        assert page.inner_text("#manage")=="モデル管理"
        page.select_option("#language","zh-CN")
        assert page.inner_text("#manage")=="模型管理"
        page.select_option("#language","auto")
        assert page.inner_text("#manage")==manage
        page.close()
    print("Language selection, mobile layout and unsaved text passed")
    p=browser.new_page(locale="zh-CN")
    p.set_default_timeout(3500)
    p.on("pageerror",lambda err:print("ERROR",err))
    p.goto(url)
    p.wait_for_selector("#version")
    print(p.inner_text("#version"))
    p.wait_for_selector("#chapterShelf")
    for width in [1920,1440,1280,1024,961,820,690,390]:
        p.set_viewport_size({"width":width,"height":900})
        boxes=p.locator("#writing > section").evaluate_all("nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON())")
        assert len(boxes)==4 and p.locator("#writing > #paper + #chapterShelf").count()==1
        assert p.evaluate("document.body.scrollWidth")<=width, width
        if width>960:
            assert all(a["right"]<=b["left"] and a["top"]==b["top"] for a,b in zip(boxes,boxes[1:])),width
        elif width>680:
            assert boxes[0]["right"]<=boxes[1]["left"] and boxes[2]["right"]<=boxes[3]["left"]
        else:
            assert all(a["bottom"]<=b["top"] for a,b in zip(boxes,boxes[1:]))
    p.set_viewport_size({"width":1280,"height":720})
    print("Novel layout passed")
    p.click("#manage")
    for provider,kind,protocol,base in [
        ("openai","text","openai","https://api.openai.com/v1"),
        ("claude","text","anthropic","https://api.anthropic.com/v1"),
        ("gemini","text","gemini","https://generativelanguage.googleapis.com/v1beta"),
        ("seedance","video","ark","https://ark.cn-beijing.volces.com/api/v3"),
        ("deepseek","text","openai","https://api.deepseek.com"),
        ("apimax","text","openai","https://apimax.io/v1")
    ]:
        p.fill("[name=api_key]","do-not-transfer")
        p.fill("[name=models]","old-model")
        p.select_option("#provider",provider)
        obj=p.evaluate("payload()")
        assert (obj["kind"],obj["protocol"],obj["base_url"])==(kind,protocol,base)
        assert not obj["api_key"] and not obj["models"] and obj["name"]
        assert not p.is_editable("[name=base_url]")
    p.select_option("#provider","custom")
    assert p.is_editable("[name=base_url]") and p.is_enabled("[name=protocol]")
    p.fill("[name=base_url]","https://example.org/v1")
    p.fill("[name=api_key]","dummy-credential")
    p.fill("[name=base_url]","https://example.net/v1")
    assert not p.input_value("[name=api_key]")
    p.click("#close")
    print("Model presets, routing and credential isolation passed")
    for kind in ["text","image","video"]:
        p.click("[data-tab="+kind+"]")
        p.click("#manage")
        if kind!="text":
            assert p.is_visible("#profileList") and p.is_hidden("#newProfile")
            p.click("#addProfile")
            assert p.is_hidden("#saved") and p.is_visible("#newProfile")
        assert p.inner_text("#managerTitle")=="添加模型"
        assert p.is_visible("#partner")
        assert {"text":"DeepSeek","image":"GPT Image","video":"Seedance"}[kind] in p.inner_text("#partnerUse")
        assert p.input_value("[name=base_url]")=="https://apimax.io/v1"
        assert p.input_value("[name=protocol]")=="openai"
        for field,value in dict(label="test",api_key="dummy-credential",models="model1,model2").items():
            p.fill("[name="+field+"]",value)
        p.fill("[name=models]","")
        p.click("#fetchModels")
        p.fill("#modelFilter","MODEL1")
        p.check("#modelOptions input")
        assert p.input_value("[name=models]")=="model1"
        p.fill("#modelFilter","other")
        p.check("#modelOptions input")
        assert "other" in p.input_value("[name=models]")
        p.fill("[name=models]","model1,model2")
        p.click("#newProfile .primary")
        p.wait_for_function("k=>Object.values(config.profiles).some(p=>p.kind===k)",arg=kind)
        if kind=="text":
            p.click("#manage")
            assert p.is_hidden("#newProfile") and p.is_visible("#addProfile")
            p.click("#addProfile")
            p.fill("[name=api_key]","temporary")
            p.click("#cancelProfile")
            assert p.is_visible("#saved") and not p.input_value("[name=api_key]")
            p.click("[data-edit]")
            assert p.inner_text("#managerTitle")=="编辑模型"
            assert p.is_hidden("#profileList") and p.is_hidden("#partner")
            assert p.inner_text("#saveProfile")=="保存修改"
            assert p.input_value("#provider")=="apimax"
            assert not p.input_value("[name=api_key]")
            p.select_option("#provider","openai")
            assert p.locator("[name=api_key]").evaluate("el=>el.required")
            p.click("#profileBack")
            p.click("[data-edit]")
            p.fill("[data-tune=model1] [data-field=temperature]","0.6")
            p.click("#probe")
            p.wait_for_selector("#problem:has-text('model2')")
            obj=p.evaluate("payload()")
            for code in [401,404,429,500]:
                obj.update(base_url=f"https://example.org/fail/{code}",api_key="dummy-credential")
                check=p.request.post(url+"/api/profiles/test",data=obj).json()
                assert not check["ok"] and str(code) in check["message"]
            obj.update(api_key="")
            assert p.request.post(url+"/api/profiles/test",data=obj).status==400
            p.click("#saveProfile")
            p.wait_for_function("Object.values(config.profiles)[0].params.model1?.temperature===0.6")
            p.fill("#message","first")
            p.click("#send")
            p.wait_for_selector("#dialogue .assistant")
            p.fill("#message","second")
            p.press("#message","Enter")
            p.wait_for_selector("#dialogue article:nth-child(4)")
            assert p.locator("#extract,#dialogue p button").count()==0
            p.fill("#message","third")
            p.click("#send")
            p.wait_for_selector("#dialogue article:nth-child(6)")
            para=p.locator("#dialogue .assistant p").last
            para.click(click_count=3,position={"x":15,"y":10})
            para.drag_to(p.locator("#manuscript"),source_position={"x":15,"y":10})
            assert p.input_value("#manuscript").strip()=="test result"
            assert not p.request.get(url+"/api/works/text").json()
            p.fill("#subject","title")
            p.fill("#manuscript","edited")
            p.click("#commit")
            p.wait_for_selector("#exports")
            p.fill("#manuscript","updated")
            p.click("#commit")
            p.wait_for_selector("#exports")
            p.click("#copyDoc")
            p.wait_for_function("document.querySelector('#library').options.length===3")
            p.reload()
            p.wait_for_function("document.querySelector('#library').options.length===3")
            p.select_option("#library",index=2)
            p.wait_for_function("document.querySelector('#manuscript').value==='updated'")
            p.click("#threads button")
            p.wait_for_selector("#dialogue article:nth-child(6)")
            p.click("#fresh")
            p.set_input_files("#files",dict(name="notes.txt",mimeType="text/plain",buffer=b"private notes"))
            p.wait_for_selector("#attachments button")
            assert p.input_value("#message")==""
            p.fill("#message","summarize")
            p.click("#send")
            p.wait_for_function("document.querySelectorAll('#threads button').length===2")
            p.wait_for_selector("#dialogue .assistant")
            p.wait_for_selector("#send:enabled")
            assert "private notes" in turns[-1][0]["content"]
            assert "private notes" not in p.inner_text("#dialogue")
            assert "notes.txt" in p.inner_text("#dialogue")
            with p.expect_response(lambda r:r.url.endswith("/model") and r.request.method=="PUT") as update:
                p.select_option("#writer",index=1)
            assert update.value.ok
            p.wait_for_selector("#writer:enabled")
            p.reload()
            p.wait_for_function("document.querySelector('#library').options.length===3")
            p.select_option("#library",index=2)
            p.click("#threads button:has-text('summarize')")
            p.wait_for_selector("#dialogue .assistant")
            assert p.input_value("#writer").endswith("|model2")
            p.click("#threads button:has-text('first')")
            p.wait_for_selector("#dialogue article:nth-child(6)")
            p.select_option("#library",index=1)
            p.wait_for_function("document.querySelectorAll('#threads button').length===0")
            p.select_option("#library",index=2)
            p.wait_for_function("document.querySelectorAll('#threads button').length===2")
            p.click("#threads button:has-text('first')")
            p.wait_for_selector("#dialogue article:nth-child(6)")
            assert p.input_value("#writer").endswith("|model1")
            p.fill("#message","slow")
            p.click("#send")
            p.click("#threads button:has-text('summarize')")
            p.wait_for_selector("#writer:enabled")
            assert p.input_value("#writer").endswith("|model2")
            p.fill("#message","quick")
            p.click("#send")
            p.wait_for_selector("#dialogue article:nth-child(4)")
            assert "回复中" in p.inner_text("#threads")
            p.fill("#message","unsent")
            p.wait_for_selector("#threads button:has-text('新回复')")
            assert p.input_value("#message")=="unsent"
            assert "slow reply" not in p.inner_text("#dialogue")
            p.fill("#message","")
            p.click("#threads button:has-text('first')")
            p.wait_for_selector("#dialogue p:has-text('slow reply')")
            assert len(turns)==6
            p.on("dialog",lambda d:d.accept())
            def edit(index,action):
                article=p.locator("#dialogue article").nth(index)
                article.hover()
                article.locator("summary").click()
                with p.expect_response(lambda r:r.url.endswith("/messages")) as response:
                    article.locator("[data-action="+action+"]").click()
                assert response.value.ok
                p.wait_for_selector("#send:enabled")
            edit(1,"delete")
            edit(0,"round")
            edit(2,"truncate")
            assert p.locator("#dialogue article").count()==2
            assert "second" in p.inner_text("#dialogue")
            p.click("#threads button:has-text('summarize')")
            p.wait_for_selector("#dialogue article:nth-child(4)")
            edit(0,"exclude")
            edit(0,"restore")
            edit(0,"exclude")
            p.fill("#message","check")
            p.click("#send")
            p.wait_for_selector("#dialogue article:nth-child(6) summary")
            assert "private notes" not in str(turns[-1]) and "summarize" not in str(turns[-1])
            p.locator(".appendReply").last.click()
            assert p.input_value("#manuscript").endswith("updated\ntest result")
            p.click("#undoInsert")
            assert p.input_value("#manuscript")=="updated"
            p.click("#inspectNovel")
            p.fill("#storyNotes","夜行者不能看见太阳")
            p.click("#storyDone")
            p.select_option("#novelMode","recent")
            p.click("#commit")
            p.wait_for_selector("#exports")
            p.reload()
            p.wait_for_function("document.querySelector('#library').options.length===3")
            p.select_option("#library",index=2)
            p.wait_for_function("document.querySelector('#novelMode').value==='recent'")
            p.fill("#manuscript","已省略的开头"+"雾"*12000+"他离开码头")
            p.click("#fresh")
            p.fill("#message","续写")
            p.click("#send")
            p.wait_for_selector("#dialogue .appendReply")
            text=turns[-1][-1]["content"]
            assert "他离开码头" in text and "夜行者" in text and "已省略的开头" not in text
            p.select_option("#novelMode","off")
            p.fill("#message","仅讨论")
            p.click("#send")
            p.wait_for_selector("#dialogue article:nth-child(4) .appendReply")
            assert "夜行者" not in str(turns[-1]) and "码头" not in str(turns[-1])
            p.click("[data-tab=article]")
            assert not p.is_visible("#novelMode")
            assert not p.input_value("#article-manuscript")
            assert not p.locator("#article-threads button").count()
            plain="一、出发之前\n重点：备好行李。\n• 地图\n• 相机\n“路还很长。”\n"+"雨后沿河散步。"*30+"\n\n~~~\n一、不动代码\n~~~"
            p.fill("#article-manuscript",plain)
            p.click("#article-autoWX")
            assert p.locator("#wechat h2").count()==1
            assert p.locator("#wechat li").count()==2
            assert p.locator("#wechat blockquote").count()==1
            assert p.locator("#wechat strong").count()==1
            assert p.locator("#wechat p").count()>=5
            assert "一、不动代码" in p.inner_text("#wechat pre")
            assert p.input_value("#article-manuscript")==plain
            p.click("#wxApply")
            assert p.input_value("#article-manuscript").startswith("## 一、")
            p.click("#article-undoInsert")
            assert p.input_value("#article-manuscript")==plain
            print("Formatting passed")
            p.fill("#article-manuscript","## 清晨的来信\n\n这是**一封信**。\n\n> 现在出发。\n\n- 海风\n- 潮汐\n\n"+"潮水退去，岸边只剩下一串脚印。"*78)
            p.context.grant_permissions(["clipboard-read","clipboard-write"])
            p.click("#article-previewWX")
            p.click("#wxCopy")
            p.wait_for_function("document.querySelector('#pubInfo').textContent.includes('已复制')")
            html=p.evaluate("async()=>await (await (await navigator.clipboard.read())[0].getType('text/html')).text()")
            assert "<strong" in html and "style=" in html and "<h2" in html and "<blockquote" in html
            p.click("#pubClose")
            p.click("#article-previewCards")
            n=p.locator("#cards canvas").count()
            assert n>=3
            with p.expect_download(timeout=15000) as ev:
                p.click("#zipCards")
            import zipfile,struct
            with zipfile.ZipFile(ev.value.path()) as archive:
                assert len(archive.namelist())==n
                for name in archive.namelist():
                    assert struct.unpack(">II",archive.read(name)[16:24])==(1080,1440)
            print("Publication checks passed",n)
            p.click("#pubClose")
            p.check("#article-includeArticle")
            p.fill("#article-message","普通发送失败")
            p.click("#article-send")
            p.wait_for_selector("#noticeCount")
            p.click("#noticeBell")
            p.wait_for_selector("#notices:has-text('429')")
            assert p.input_value("#article-message")=="普通发送失败"
            p.keyboard.press("Escape")
            p.wait_for_selector("#notices",state="hidden")
            p.fill("#article-message","写引言")
            p.click("#article-send")
            p.wait_for_selector("#article-dialogue .appendReply")
            assert "公众号编辑" in str(turns[-1]) and "清晨的来信" in str(turns[-1]) and "夜行者" not in str(turns[-1])
            p.click("#article-commit")
            p.wait_for_selector("#article-exports")
            p.click("[data-tab=text]")
            assert "他离开码头" in p.input_value("#manuscript")
            assert not p.is_visible("#article-previewWX")
            p.click("[data-tab=article]")
            p.click("#article-moveDoc")
            p.wait_for_function("document.querySelector('#article-library').options.length===1")
            assert not p.request.get(url+"/api/chats?scene=article").json()
            assert len(p.request.get(url+"/api/works/text").json())==3
            p.click("[data-tab=text]")
            p.set_viewport_size({"width":1440,"height":920})
            p.fill("#subject","雾海")
            original="扉页\n\n第一章 船票\n甲章原文\n\n第 2 章 潮汐\n乙章原文\n\n## 终点\n丙章原文"
            p.fill("#manuscript",original)
            p.click("#chapterList button:has-text('潮汐')")
            assert p.input_value("#manuscript")=="乙章原文"
            p.fill("#manuscript","乙章修改。")
            p.click("#chapterNext")
            assert p.input_value("#manuscript")=="丙章原文"
            p.click("#chapterPrev")
            assert p.input_value("#manuscript")=="乙章修改。"
            p.click("#chapterFull")
            assert p.input_value("#manuscript")==original.replace("乙章原文","乙章修改。")
            p.fill("#chapterSearch","乙章修改")
            p.press("#chapterSearch","Enter")
            assert p.input_value("#manuscript")=="乙章修改。"
            p.fill("#chapterSearch","")
            p.select_option("#novelMode","chapter")
            p.click("#fresh")
            p.fill("#message","再写一段")
            p.click("#send")
            p.wait_for_selector("#dialogue .appendReply")
            text=turns[-1][-1]["content"]
            assert "乙章修改。" in text and "甲章原文" not in text and "丙章原文" not in text
            p.click("#dialogue .appendReply")
            assert "test result" in p.input_value("#manuscript")
            p.click("#undoInsert")
            p.select_option("#novelMode","full")
            p.fill("#message","全篇检查")
            p.click("#send")
            p.wait_for_selector("#dialogue article:nth-child(4) .appendReply")
            assert original.replace("乙章原文","乙章修改。").replace("\n","\\n") in turns[-1][-1]["content"]
            p.click("#organizeToggle")
            p.click('[data-place=update]')
            p.select_option("#fromChat","2")
            p.set_input_files("#files",dict(name="draft.txt",mimeType="text/plain",buffer=b"file snippet"))
            p.wait_for_selector("#attachments button")
            p.click("#organizeExample")
            p.click("#send")
            p.wait_for_selector(".draftActions")
            assert p.input_value("#manuscript")=="乙章修改。"
            p.click(".draftActions button:has-text('查看差异')")
            p.wait_for_selector("#historyBefore .changed")
            assert "合并后的版本。" in p.inner_text("#historyAfter")
            p.click("#historyApply")
            p.wait_for_selector("#undoOrganize")
            assert p.input_value("#manuscript")=="合并后的版本。"
            p.click("#chapterFull")
            assert p.input_value("#manuscript")==original.replace("乙章原文","合并后的版本。").replace("第 2 章 潮汐","第二章 回航")
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")=="乙章修改。"
            p.click("#organizeToggle")
            p.click('[data-place=update]')
            p.check("#autoDraft")
            p.fill("#message","测试并发")
            p.click("#send")
            p.fill("#manuscript","手动改动")
            p.wait_for_selector("#send:enabled")
            assert p.input_value("#manuscript")=="手动改动"
            p.click("#organizeToggle")
            p.click('[data-place=update]')
            p.fill("#message","测试中断")
            with p.expect_response("**/api/organize") as fail:
                p.click("#send")
            assert fail.value.status==502
            p.wait_for_selector("#send:enabled")
            assert p.input_value("#manuscript")=="手动改动"
            p.fill("#message","")
            p.click("#organizeToggle")
            p.fill("#manuscript","乙章修改。")
            assert "JSON" in p.request.get(url+"/api/notices").json()[0]["detail"]
            print("Organize tests passed")
            import json
            def seed_chat(name,items):
                cid=p.request.post(url+"/api/chats/new",data=dict(title=name)).json()
                app.db_exec("update chats set messages=? where id=?",(json.dumps(items),cid))
                return cid
            a=seed_chat("帆船资料",[dict(role="user",content="范围外"),dict(role="assistant",content="白帆",attachments=[dict(name="map.txt",text="航海图")]),dict(role="user",content="已排除",excluded=True,attachments=[dict(name="hide.txt",text="禁用附件")]),dict(role="assistant",content="归途")])
            b=seed_chat("海岸资料",[dict(role="user",content="旧灯塔"),dict(role="assistant",content="范围外")])
            before=[p.request.get(url+"/api/chats/"+c).json() for c in [a,b]]
            p.click("#organizeToggle")
            p.click('[data-place=update]')
            p.uncheck("#includeCurrent")
            p.click("#pickSources")
            p.fill("#sourceSearch","资料")
            for name in ["帆船资料","海岸资料"]:
                p.locator("#sourceRows label",has_text=name).locator("input").check()
                p.wait_for_selector("#sourceConfirm:enabled")
            p.locator("#sourceRows>div",has_text="帆船资料").locator("select").first.select_option("1")
            p.locator("#sourceRows>div",has_text="海岸资料").locator("select").last.select_option("0")
            assert "3 条消息" in p.inner_text("#sourceStats") and "1 个附件" in p.inner_text("#sourceStats")
            p.click("#sourceConfirm")
            p.check("#autoDraft")
            p.fill("#message","跨对话统稿")
            with p.expect_request("**/api/organize") as req:
                p.click("#send")
            p.wait_for_selector("#undoOrganize")
            assert p.input_value("#manuscript")=="白帆和旧灯塔。"
            assert before==[p.request.get(url+"/api/chats/"+c).json() for c in [a,b]]
            p.click("#undoOrganize")
            payload=req.value.post_data_json
            payload["count"]+=2
            app.db_exec("update chats set messages='[]' where id=?",(b,))
            assert p.request.post(url+"/api/organize",data=payload).status==409
            print("Cross-chat sources and stale selection passed")
            p.locator("#manuscript").evaluate("el=>el.setSelectionRange(2,2)")
            p.click("#continueToggle")
            p.select_option("#continueAt","光标")
            p.select_option("#continueCount","2")
            p.select_option("#moreModels select",index=2)
            p.fill("#message","模拟续写")
            p.click("#send")
            p.wait_for_selector(".variantChoice")
            p.select_option(".variantChoice","1")
            p.wait_for_selector("#dialogue p:has-text('版本乙')")
            p.click("#dialogue .insertVariant")
            assert p.input_value("#manuscript")=="乙章版本乙修改。"
            p.click("#undoOrganize")
            p.click("#continueToggle")
            p.select_option("#continueAt","下一章")
            p.check("#continueDirect")
            p.fill("#message","模拟新章")
            p.click("#send")
            p.wait_for_selector("#undoOrganize")
            assert p.input_value("#manuscript")=="版本甲"
            p.click("#undoOrganize")
            p.click("#continueToggle")
            p.fill("#message","模拟权限")
            p.click("#send")
            p.wait_for_selector("#noticeCount")
            assert not p.is_visible("#notices")
            p.locator("#noticeBell").scroll_into_view_if_needed()
            pos=p.locator("#message").bounding_box()
            p.click("#noticeBell")
            p.wait_for_selector("#notices:has-text('403')")
            assert p.locator("#message").bounding_box()==pos
            assert not p.locator(".errorMark,.sendNotice").count()
            assert p.input_value("#message")=="模拟权限"
            assert p.input_value("#manuscript")=="乙章修改。"
            assert "付费账户" in p.locator("#notices").text_content()
            p.click("#noticeList article:first-child button")
            p.wait_for_selector("#notices:has-text('403')",state="hidden")
            p.wait_for_selector("#noticeCount",state="hidden")
            p.keyboard.press("Escape")
            p.click("#continueToggle")
            p.fill("#message","普通发送失败")
            p.click("#send")
            p.wait_for_selector("#noticeCount")
            assert not p.is_visible("#notices")
            p.locator("#noticeBell").scroll_into_view_if_needed()
            pos=p.locator("#message").bounding_box()
            p.click("#noticeBell")
            p.wait_for_selector("#notices:has-text('429')")
            assert p.locator("#message").bounding_box()==pos
            assert not p.locator(".errorMark,.sendNotice").count()
            assert p.input_value("#message")=="普通发送失败"
            assert "dummy-credential" not in p.request.get(url+"/api/chats").text()
            assert "额度不足" in p.request.get(url+"/api/chats").text()
            p.wait_for_selector("#noticeCount",state="hidden")
            p.keyboard.press("Escape")
            p.click("#continueToggle")
            p.select_option("#continueCount","2")
            p.select_option("#moreModels select",index=2)
            p.fill("#message","部分失败")
            p.click("#send")
            p.wait_for_selector("#noticeCount")
            assert not p.is_visible("#notices")
            p.locator("#noticeBell").scroll_into_view_if_needed()
            pos=p.locator("#message").bounding_box()
            p.click("#noticeBell")
            p.wait_for_selector("#notices:has-text('部分版本失败')")
            assert p.locator("#message").bounding_box()==pos
            assert not p.locator(".errorMark,.sendNotice").count()
            assert "model2" in p.locator("#notices").text_content()
            p.keyboard.press("Escape")
            assert "版本甲" in p.locator("#dialogue .assistant").last.text_content()
            p.click("#continueToggle")
            p.check("#continueDirect")
            p.fill("#message","模拟并发续写")
            p.click("#send")
            p.fill("#manuscript","手动修改。")
            p.wait_for_selector("#send:enabled")
            assert p.input_value("#manuscript")=="手动修改。"
            p.wait_for_selector("#noticeCount",state="hidden")
            assert not any(c["failure"] for c in p.request.get(url+"/api/chats").json())
            p.fill("#manuscript","乙章修改。")
            p.fill("#message","")
            print("Continuation, variant selection and error hint passed")
            p.click("#chapterEdit")
            p.fill("#chapterName","第二章 回航")
            p.click("#chapterForm .primary")
            p.click("#commit")
            p.wait_for_selector("#exports")
            saved=p.input_value("#library")
            expected=original.replace("乙章原文","乙章修改。").replace("第 2 章 潮汐","第二章 回航")
            assert p.request.get(url+"/api/content/"+saved).text()==expected
            p.reload()
            p.wait_for_selector("#version")
            p.select_option("#library",value=saved)
            p.wait_for_selector("#chapterLabel:has-text('回航')")
            assert p.input_value("#manuscript")=="乙章修改。"
            p.locator("#manuscript").evaluate("(el)=>el.setSelectionRange(2,2)")
            p.click("#chapterSplit")
            p.fill("#chapterName","分界线")
            p.click("#chapterForm .primary")
            assert p.input_value("#manuscript")=="修改。"
            p.click("#chapterNew")
            p.fill("#chapterName","尾声")
            p.click("#chapterForm .primary")
            p.fill("#manuscript","丁章")
            p.click("#chapterFull")
            text=p.input_value("#manuscript")
            assert "乙章\n\n## 分界线\n修改。" in text and text.endswith("尾声\n丁章")
            p.set_default_timeout(20000)
            p.locator("#manuscript").evaluate("""el=>{
                el.value=Array.from({length:300},(_,j)=>"第"+(j+1)+"章 岛屿\\n"+"船".repeat(2000)+"灯塔"+(j+1)+"。").join("\\n\\n")
                el.dispatchEvent(new Event("input"))
            }""")
            p.fill("#chapterSearch","灯塔299。")
            p.click("#chapterList button:has-text('第299章')")
            assert p.input_value("#manuscript").endswith("灯塔299。")
            assert p.locator("#manuscript").evaluate("el=>el.scrollTop")>0
            print("Chapter editing and 300 chapter search passed")
            p.click("#chapterFull")
            long_body="白帆"*49000
            p.fill("#manuscript",long_body+"\n开船\n终点")
            p.click("#organizeToggle")
            p.click('[data-place=update]')
            p.uncheck("#includeCurrent")
            p.check("#autoDraft")
            p.fill("#message","段落排序测试")
            p.click("#send")
            p.wait_for_selector("#undoOrganize")
            p.click("#chapterFull")
            assert p.input_value("#manuscript")=="第一章 开始\n开船\n"+long_body+"\n第二天。\n\n第二章 航行\n终点"
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")==long_body+"\n开船\n终点"
            print("Long manuscript preview and undo passed")
            p.reload()
            p.wait_for_selector("#version")
            p.select_option("#library",value=saved)
            p.wait_for_selector("#exports")
            p.click("#openHistory")
            p.fill("#historyFilter","合并后的版本")
            p.wait_for_selector("#historyAfter:has-text('合并后的版本')")
            p.select_option("#historyStart","2")
            p.click("[data-write=append]")
            p.click("#historyApply")
            assert p.input_value("#manuscript")=="乙章修改。\n合并后的版本。"
            p.click("#undoOrganize")
            p.click("#openHistory")
            p.fill("#historyFilter","合并后的版本")
            p.select_option("#historyStart","2")
            p.click("[data-write=insert]")
            p.fill("#historyName","新篇章")
            p.click("#historyApply")
            assert p.input_value("#manuscript")=="合并后的版本。"
            p.click("#chapterFull")
            assert "## 新篇章" in p.input_value("#manuscript")
            p.click("#undoOrganize")
            p.click("#openHistory")
            p.fill("#historyFilter","合并后的版本")
            p.select_option("#historyStart","2")
            p.select_option("#historyEnd","2")
            p.click("#historyApply")
            assert p.input_value("#manuscript")=="合并后的版本。"
            p.click("#openHistory")
            p.wait_for_selector("#historyItems button:has-text('已入稿未保存')")
            p.click("#historyClose")
            p.click("#commit")
            p.wait_for_selector("#exports")
            p.click("#openHistory")
            p.wait_for_selector("#historyItems button:has-text('已保存')")
            p.click("#historyVersions")
            p.click("#historyItems button:has-text('历史版本')")
            p.wait_for_selector("#historyAfter:has-text('乙章修改。')")
            p.click("#historyApply")
            assert p.input_value("#manuscript")==expected
            assert p.request.get(url+"/api/content/"+saved).text()!=expected
            p.click("#undoOrganize")
            assert "合并后的版本。" in p.input_value("#manuscript")
            print("History recovery, append, insert, replace, save and restore passed")
            p.click("#chapterFull") if p.is_visible("#chapterFull") else None
            old_book="第一章 出发\n灯塔亮起\n\n第二章 岛屿\n船靠岸\n\n第三章 海湾\n文中的第三章原文不变。\n第四章 退潮\n潮退。\n第五章 黑夜\n天黑。\n第六章 返航\n远征结束"
            p.fill("#manuscript",old_book)
            p.select_option("#novelMode","off")
            p.click("#fresh")
            p.fill("#message","在小说正文第一章和第二章之间，写一段衔接的章节，然后把小说第二章开始都顺次后移章节数。")
            p.wait_for_selector(".bridgeHint:visible")
            p.fill("#message","在1和2之间写一段新的2")
            p.wait_for_selector(".bridgeHint:visible")
            p.click("#send")
            p.wait_for_selector(".confirmBridge:enabled")
            assert p.input_value("#manuscript")==old_book
            assert "船靠岸" not in p.inner_text("#dialogue")
            p.click(".draftActions button:has-text('预览目录')")
            p.wait_for_selector("#historyAfter:has-text('第七章 返航')")
            p.click("#historyClose")
            p.click(".confirmBridge")
            assert p.input_value("#manuscript")=="她点亮了舷灯。"
            p.click("#chapterFull")
            assert p.input_value("#manuscript")=="第一章 出发\n灯塔亮起\n\n第二章 迷雾\n她点亮了舷灯。\n\n第三章 岛屿\n船靠岸\n\n第四章 海湾\n文中的第三章原文不变。\n第五章 退潮\n潮退。\n第六章 黑夜\n天黑。\n第七章 返航\n远征结束"
            assert p.is_disabled(".confirmBridge")
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")==old_book
            p.fill("#manuscript",old_book.replace("灯塔亮起","天亮了"))
            assert p.is_disabled(".confirmBridge")
            print("Bridge proposal, insert, renumber, undo and conflict prevention passed")
            manual=old_book+"\n\n第二章 新加的章\n一句。\n\n二句。\n\n三句。"
            p.fill("#manuscript",manual)
            p.wait_for_selector("#chapterList [data-chapter='6']")
            p.drag_and_drop("#chapterList [data-chapter='6']","#chapterList [data-chapter='1']")
            p.wait_for_selector("#chapterLabel:has-text('新加的章')")
            assert p.input_value("#manuscript")=="一句。\n\n二句。\n\n三句。"
            p.click("#chapterFull")
            moved=p.input_value("#manuscript")
            assert moved.index("第二章 新加的章")<moved.index("第三章 岛屿")<moved.index("第七章 返航")
            assert "文中的第三章原文不变。" in moved
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")==manual
            p.click("#chapterMove")
            p.select_option("#moveFrom","6")
            p.select_option("#moveTo","1")
            p.click("#applyMove")
            p.click("#tidyNovel")
            assert p.input_value("#manuscript")=="一句。\n二句。\n三句。"
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")=="一句。\n\n二句。\n\n三句。"
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")==manual
            p.fill("#manuscript","")
            p.evaluate("""()=>{const dt=new DataTransfer();dt.setData('text/plain','一段。\\n\\n　\\n二段。');document.querySelector('#manuscript').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,cancelable:true}))}""")
            assert p.input_value("#manuscript")=="一段。\n二段。"
            print("Drag and move whole chapters, tidy and paste passed")
            p.fill("#manuscript","第八章 灯塔\n灯塔亮起\n\n第九章 码头\n船靠岸")
            p.click("#fresh")
            p.fill("#message","错了，应该是第八章和第九章之间，加入一段类似第五章的过渡")
            assert p.input_value(".bridgeHint select")=="9"
            p.click(".bridgeHint button:has-text('取消此功能')")
            p.press("#message","End")
            p.type("#message","。")
            assert not p.is_visible(".bridgeHint")
            p.fill("#message","")
            p.fill("#message","中间插一章节，后面的章节数顺延")
            assert p.input_value(".bridgeHint select")==""
            p.select_option(".bridgeHint select","9")
            p.click("#send")
            p.wait_for_selector(".confirmBridge:enabled")
            p.fill("#message","中间插一章节，后面的章节数顺延")
            assert p.input_value(".bridgeHint select")=="9"
            p.fill("#message","新写的这个变成第九章，插入正文，原本的第九章变成第十章")
            assert p.input_value(".bridgeHint select")=="9"
            p.click("#send")
            p.wait_for_selector("#replyChapter[open]")
            assert "舷灯" in p.input_value("#replyText")
            assert "原第 9 章" in p.inner_text("#replyShift")
            p.click("#applyReplyChapter")
            p.click("#chapterFull")
            assert p.input_value("#manuscript")=="第八章 灯塔\n灯塔亮起\n\n第九章 迷雾\n她点亮了舷灯。\n\n第十章 码头\n船靠岸"
            p.click("#undoOrganize")
            result=p.evaluate("""()=>chapterBridge.intent('中间插一章节，后面的章节数顺延',[
            {role:'user',content:'第八章和第九章之间的剧情讨论一下'},
            {role:'user',excluded:true,content:'第五章和第六章之间'}])""")
            assert result["number"]==9
            print("Context, cancellation, existing reply and renumber passed")
            p.click("#fresh")
            p.fill("#manuscript","第一章 海面\n灯塔亮起\n\n第二章 夜雨\n不应引用\n\n第三章 渡口\n码头")
            p.click("#chapterList button:has-text('夜雨')")
            p.select_option("#novelMode","selection")
            p.fill("#refQuery","码头")
            p.check("#refList input")
            p.fill("#refQuery","海面")
            p.check("#refList input")
            p.click("#refApply")
            p.wait_for_selector("#pickRefs:has-text('已选 2 章')")
            assert p.input_value("#manuscript")=="不应引用"
            p.click("#chapterNext")
            p.fill("#manuscript","码头更新")
            p.click("#chapterPrev")
            p.fill("#message","核对指定章节")
            with p.expect_request("**/api/chats?stream=true") as sent:
                p.click("#send")
            material=sent.value.post_data_json["novel"]
            assert material["mode"]=="selection" and material["body"]=="第一章 海面\n灯塔亮起\n\n第三章 渡口\n码头更新"
            p.wait_for_selector("#dialogue .assistant:has-text('参考范围正确')")
            p.click("#commit")
            p.wait_for_selector("#exports")
            wid=p.input_value("#library")
            p.reload()
            p.wait_for_function("id=>Array.from(document.querySelector('#library').options).some(o=>o.value===id)",arg=wid)
            p.select_option("#library",value=wid)
            p.wait_for_selector("#pickRefs:has-text('已选 2 章')")
            p.click("#pickRefs")
            assert p.locator("#refList input:checked").count()==2
            p.click("#refClear")
            p.click("#refCancel")
            p.wait_for_selector("#pickRefs:has-text('已选 2 章')")
            p.click("#chapterFull") if p.is_visible("#chapterFull") else None
            p.fill("#manuscript","第一章 改名\n甲\n第二章 夜雨\n乙\n第三章 渡口\n丙")
            assert "重选" in p.inner_text("#novelHint")
            p.fill("#message","不要误发")
            p.click("#send")
            p.wait_for_selector("#refDialog[open]")
            p.click("#refCancel")
            assert p.input_value("#message")=="不要误发"
            print("Selected chapters, scope, persistence, cancel and stale chapter protection passed")
            p.select_option("#novelMode","off")
            p.click("#chapterList button:has-text('改名')")
            p.fill("#message","接着写第四章")
            p.click("#send")
            p.wait_for_selector("#dialogue .assistant:has-text('钟声响起') .appendReply")
            p.click("#dialogue .assistant:has-text('钟声响起') .appendReply")
            assert p.input_value("#manuscript")=="钟声响起。\n船又出发了。"
            assert "第四章 清晨" in p.inner_text("#chapterLabel")
            p.click("#dialogue .assistant:has-text('钟声响起') .appendReply")
            p.click("#chapterFull")
            assert p.input_value("#manuscript")=="第一章 改名\n甲\n第二章 夜雨\n乙\n第三章 渡口\n丙\n\n第四章 清晨\n钟声响起。\n船又出发了。"
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")=="甲"
            p.click("#continueToggle")
            assert p.inner_text("#send")=="续写"
            p.click("#organizeToggle")
            assert p.inner_text("#send")=="开始整理"
            assert p.locator("#writingModes [aria-pressed=true]").count()==1
            p.click("#organizeToggle")
            assert p.inner_text("#send")=="发送"
            print("Append next chapter, duplicate protection and mode controls passed")
            p.click("#chapterFull")
            novel="第一章 候船\n不该回到这里。\n\n第二章 航行\n"+"海"*12100+"\n\n第三章 下船\n她刚抵达港口。"
            p.fill("#manuscript",novel)
            p.click("#chapterList button:has-text('候船')")
            p.select_option("#novelMode","recent")
            p.click("#continueToggle")
            assert p.input_value("#continueAt")=="全书末尾"
            assert p.input_value("#continueScope")=="recent"
            assert "第三章 下船" in p.inner_text("#anchorTitle")
            assert "刚抵达港口" in p.inner_text("#anchorLine")
            assert not p.is_checked("#includeCurrent")
            with p.expect_request("**/api/continue") as req:
                p.click("#send")
            sent=req.value.post_data_json
            assert sent["novel"]["body"]==novel[-12000:] and sent["novel"]["mode"]=="recent"
            assert sent["last"]==-1 and sent["after"]=="" and sent["before"]==novel[-2400:]
            p.click(".insertVariant:has-text('写入全书末尾')")
            assert p.input_value("#manuscript")=="她刚抵达港口。\n版本甲"
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")=="不该回到这里。"
            p.click("#continueToggle")
            p.select_option("#continueScope","latest")
            with p.expect_request("**/api/continue") as req:
                p.click("#send")
            sent=req.value.post_data_json
            assert sent["before"]==sent["novel"]["body"]=="第三章 下船\n她刚抵达港口。"
            assert sent["target"]=="第三章 下船" and sent["after"]==""
            p.wait_for_selector("#send:enabled")
            p.click("#chapterFull")
            p.locator("#manuscript").evaluate("el=>el.setSelectionRange(0,0)")
            p.click("#continueToggle")
            assert p.input_value("#continueScope")=="recent"
            assert "第三章 下船" in p.inner_text("#anchorTitle")
            p.select_option("#continueAt","光标")
            assert "第一章 候船" in p.inner_text("#anchorTitle")
            p.select_option("#continueAt","下一章")
            assert "第三章 下船" in p.inner_text("#anchorTitle")
            p.click("#continueToggle")
            print("Book tail, final chapter, cursor and end insertion passed")
            p.click("#continueToggle")
            assert p.is_enabled("#continueScope option[value=selection]")
            p.select_option("#continueScope","selection")
            p.click("#refCancel")
            assert p.input_value("#continueScope")=="recent"
            p.select_option("#continueScope","selection")
            p.locator("#refList input").last.check()
            p.locator("#refList input").first.check()
            p.click("#refApply")
            p.wait_for_selector("#pickContinueRefs:has-text('已选 2 章')")
            assert "第一章 候船" in p.inner_text("#continueTitles")
            assert "第三章 下船" in p.inner_text("#continueTitles")
            p.click("#pickContinueRefs")
            p.click("#refClear")
            p.click("#refCancel")
            p.wait_for_selector("#pickContinueRefs:has-text('已选 2 章')")
            p.select_option("#continueAt","下一章")
            with p.expect_request("**/api/continue") as req:
                p.click("#send")
            data=req.value.post_data_json
            assert data["novel"]["mode"]=="selection"
            assert data["novel"]["body"]=="第一章 候船\n不该回到这里。\n\n第三章 下船\n她刚抵达港口。"
            assert data["position"]=="下一章" and data["target"]=="第三章 下船"
            p.wait_for_selector("#send:enabled")
            assert p.input_value("#novelMode")=="recent"
            print("Independent multi-chapter continuation, cancel, payload and anchor passed")
            novel="第九章 岸边\n甲\n\n第十章 雾\n乙\n\n第十一章 局中人\n私有原文。"
            p.fill("#manuscript",novel)
            p.click("#chapterList button:has-text('岸边')")
            p.click("#organizeToggle")
            assert p.is_hidden("#fromPart") and p.is_hidden("#insertBefore")
            assert p.is_checked("#autoDraft") and "第十二章" in p.inner_text("#draftAction")
            p.select_option("#fromChat",p.input_value("#toChat"))
            with p.expect_request("**/api/organize") as req:
                p.click("#send")
            data=req.value.post_data_json
            assert data["placement"]=="add" and data["chapter_number"]==12 and not data["novel"]["body"]
            p.wait_for_selector("#chapterLabel:has-text('第十二章 潮声')")
            p.click("#chapterFull")
            assert p.input_value("#manuscript")==novel+"\n\n第十二章 潮声\n码头的钟响了。"
            p.click("button:has-text('预览书末新增')")
            p.wait_for_selector("#historyApply:disabled")
            p.click("#historyClose")
            p.click("#undoOrganize")
            p.click("#chapterFull")
            assert p.input_value("#manuscript")==novel
            p.click("#organizeToggle")
            p.click('[data-place=insert]')
            assert not p.is_checked("#autoDraft") and p.is_hidden("#fromPart")
            p.select_option("#insertBefore","1")
            p.select_option("#fromChat",p.input_value("#toChat"))
            with p.expect_request("**/api/organize") as req:
                p.click("#send")
            data=req.value.post_data_json
            assert data["placement"]=="insert" and data["chapter_number"]==10 and not data["novel"]["body"]
            p.wait_for_selector("button:has-text('预览插入并顺延')")
            assert p.input_value("#manuscript")==novel
            p.click("button:has-text('预览插入并顺延')")
            p.wait_for_selector("#historyApply:enabled")
            assert "第十三章 局中人" in p.inner_text("#historyAfter")
            p.click("#historyApply")
            p.click("#chapterFull")
            assert p.input_value("#manuscript")=="第九章 岸边\n甲\n\n第十章 旧信\n邮差登岸。\n\n第十一章 来客\n小船靠岸。\n\n第十二章 雾\n乙\n\n第十三章 局中人\n私有原文。"
            p.click("#undoOrganize")
            assert p.input_value("#manuscript")==novel
            print("Add, duplicate guard, preview, insert two chapters, renumber and undo passed")
            p.click("#commit")
            p.wait_for_selector("#exports")
            saved_work=p.input_value("#library")
            assert saved_work
            unfiled=seed_chat("归档检查",[dict(role="user",content="待归档")])
            p.reload()
            p.wait_for_function("id=>Array.from(document.querySelector('#library').options).some(o=>o.value===id)",arg=saved_work)
            p.select_option("#library",value=saved_work)
            p.click("#threads button:has-text('归档检查')")
            p.click("#assign")
            p.wait_for_selector("#assign",state="hidden")
            rows=p.request.get(url+"/api/chats?scene=text").json()
            assert next(row["work"] for row in rows if row["id"]==unfiled)==saved_work
            print("Archive previously unfiled chat in current work passed")
        elif kind=="image":
            p.fill("#draft","image400")
            p.click("#run")
            msg=p.wait_for_selector("#imageError").inner_text()
            assert all(x in msg for x in ("400","size","req_test400")),msg
            assert "image400" not in msg and "dummy-credential" not in msg
            assert p.input_value("#draft")=="image400"
            p.fill("#draft","test")
            p.click("#run")
            p.wait_for_selector("#works p:text('test result')" if kind=="text" else "#works img")
            assert p.is_hidden("#imageError")
            img=p.locator("#works img").first
            src=img.get_attribute("src")
            assert p.request.post(url+src+"/open").status==403
            assert p.request.post(url+src+"/open",headers={"Origin":url,"X-Forwarded-For":"192.0.2.1"}).status==403
            for _ in range(2):
                with p.expect_response(lambda r:r.url.endswith("/open")) as res:
                    img.click()
                assert res.value.ok
            assert len(opened)==2 and opened[0]==opened[1]
            path,op=opened[0]
            assert op=="open" and path.suffix==".png" and path.read_bytes()==p.request.get(url+src).body()
            print("Local viewer click and origin guards passed")
        else:
            assert p.input_value("#model")=="model1"
            profile=p.input_value("#route")
            r=p.request.post(url+"/api/tasks",data=dict(profile=profile,model="model1",prompt="test"))
            assert r.ok,r.text()
            p.request.delete(url+"/api/profiles/"+profile)
            assert p.request.post(url+"/api/tasks/"+r.json()["id"]+"/refresh").ok
        assert "dummy-credential" not in p.request.get(url+"/api/studio").text()
        p.set_viewport_size({"width":390,"height":844})
        print(kind,p.evaluate("document.body.scrollWidth"))
    browser.close()
server.should_exit=True


