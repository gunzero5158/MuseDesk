// Reuse the editor markup with separate element IDs and state per scene.
const articleRoot=$("#writing").cloneNode(true)
articleRoot.id="article-writing"
articleRoot.hidden=true
articleRoot.querySelector(".novelBar").outerHTML='<label class="articleContext"><input type="checkbox" id="includeArticle"> 每轮附上当前文章草稿</label>'
articleRoot.querySelector("#novelHint").remove()
articleRoot.querySelectorAll("h2")[1].textContent="公众号写作"
articleRoot.querySelector("#paper h2").textContent="我的文章"
articleRoot.querySelector("#blank").textContent="＋ 新文章"
articleRoot.querySelector("#subject").placeholder="文章标题"
articleRoot.querySelector("#moveDoc").textContent="移到小说"
articleRoot.querySelector("#message").placeholder="讨论选题、标题、结构，或请 AI 写一篇文章…"
articleRoot.querySelector("#manuscript").placeholder="粘贴纯文本或 Markdown，点击「一键排版」生成公众号版式…"
articleRoot.querySelector("#previewWX").insertAdjacentHTML("beforebegin",'<button id="autoWX" class="primary">一键排版</button>')
articleRoot.querySelectorAll("[id]").forEach(el=>el.id="article-"+el.id)
$("#writing").after(articleRoot)
$("#previewWX").remove()
$("#previewCards").remove()

function createWriting(space){
 const article=space==="article"
 const root=article?articleRoot:document.querySelector("#writing")
 const $=selector=>{
  if(selector.startsWith("#")){
   const local=root.querySelector(article?"#article-"+selector.slice(1):selector)
   if(local)return local
  }
  return document.querySelector(selector)
 }
 const title=$("#subject"), body=$("#manuscript"), library=$("#library")
 const input=$("#message"), log=$("#dialogue"), threads=$("#threads"), writer=$("#writer")
 let cid="", messages=[], wid="", original='["","","","off"]', pending=false, saving=false, loading=false
 function report(id,model,operation,error){
  const detail=error instanceof TypeError?"未能连接工作台或网络已中断，请检查服务状态。":error.message
  noticeCenter.report({scene:space,cid:id,title:rows.find(r=>r.id===id)?.title,operation,model,detail})
 }
 const running=new Map(), failed=new Map(), unread=new Set()
 let rows=[], files=[], draftChats=new Set()
 function attach(name,text){
  if(pending||saving)return toast("请等待当前操作完成",true)
  if(!text.trim()||new Blob([...files.map(f=>f.text),text]).size>2097152)return toast("请使用非空文本，合计不超过 2 MB",true)
  files.push({name,text})
  sync()
 }
 $("#files").onchange=async e=>{
  const selected=Array.from(e.target.files)
  e.target.value=""
  for(const f of selected){
   if(!/\.(txt|md|markdown|csv|json)$/i.test(f.name)||f.size>2097152){toast("请选择 2 MB 以内的文本文件",true);continue}
   try{attach(f.name,new TextDecoder("utf-8",{fatal:true}).decode(await f.arrayBuffer()))}
   catch{toast("请使用 UTF-8 文本",true)}
  }
 }
 const notes=article?{value:""}:$("#storyNotes"), mode=article?{value:"off"}:$("#novelMode"), undo=$("#undoInsert")
 const chapters=article?null:chapterEditor(body,()=>{
  undo.hidden=true
  undo.onclick=null
  sync()
 })
 const organize=article?null:organizeTool(chapters,input,()=>({cid,writer,messages,files,wid,saving,notes:notes.value,title:title.value,material,references,mode:mode.value}))
 chapters?.enableOrdering(organize?.stage,()=>saving||loading)
 const manuscript=()=>chapters?chapters.full():body.value
 const historyTool=article?null:manuscriptHistory(chapters,organize,()=>({wid,title:title.value,locked:saving||loading}))
 const bridgeHint=document.createElement("small")
 bridgeHint.className="bridgeHint"
 bridgeHint.hidden=true
 let plain=false,slot=""
 if(!article){
  input.before(bridgeHint)
  input.addEventListener("input",()=>{
   if(!input.value.trim()){plain=false;slot=""}
   showBridge()
  })
 }
 function bridgeMatch(){
  if(article||plain||organize.enabled())return
  const pair=chapterBridge.intent(input.value,messages)
  if(!pair)return
  const book=chapters.outline(),options=chapterBridge.positions(book)
  const selected=slot?chapterBridge.pair(+slot):pair
  const info=selected.number?chapterBridge.locate(book,selected):{error:"请先选择插入位置。"}
  return {...info,options,reuse:pair.reuse,reply:pair.reply}
 }
 function showBridge(){
  if(article)return
  const match=bridgeMatch()
  bridgeHint.hidden=!match
  if(!match)return
  const cancel=document.createElement("button")
  cancel.textContent="取消此功能"
  cancel.onclick=()=>{plain=true;slot="";showBridge();input.focus()}
  const pick=document.createElement("select")
  pick.setAttribute("aria-label","插章位置")
  fillSelect(pick,[["","请选择相邻章节"],...match.options])
  pick.value=String(match.bridge?.number||"")
  pick.onchange=()=>{slot=pick.value;showBridge()}
  bridgeHint.replaceChildren(match.reuse?"采用上一条回复 · 无需调用模型":"衔接新章 · 引用相邻两章、设定、最近 4 条非整理消息及本次附件",cancel,pick,
    match.error||("确认后"+match.shift+"。"))
 }
 function useReply(item,preferred,onDone){
  if(saving||loading||pending)return
  const dialog=$("#replyChapter"),select=$("#replySlot"),name=$("#replyTitle"),text=$("#replyText")
  const confirm=$("#applyReplyChapter"),note=$("#replyShift")
  const book={...chapters.outline(),wid}
  const parsed=chapterBridge.splitReply(item.content)
  const options=chapterBridge.positions(book)
  fillSelect(select,[["","选择插入位置"],...options])
  const n=String(preferred||parsed.number||"")
  if(options.some(([v])=>v===n))select.value=n
  name.value=parsed.name
  text.value=parsed.body
  function proposal(){
   if(book.wid!==wid||book.source!==chapters.full())return {error:"正文已修改，请重新打开预览。"}
   if(!select.value)return {error:options.length?"请选择插入位置":"需要相邻的编号章节，请检查目录。"}
   const match=chapterBridge.locate(book,chapterBridge.pair(+select.value))
   if(match.error)return match
   const prose=novelText(text.value).trim()
   if(!prose)return {error:"请填写本章正文。"}
   if(/^[ \t]*(?:#{1,3}\s+|第\s*[零〇一二三四五六七八九十百千万两\d０-９]+\s*章)/m.test(prose))return {error:"检测到其他章节标题，请只保留一章正文。"}
   const title=match.bridge.prefix+" "+name.value.trim()
   return chapterBridge.project(book,{content:title.trim()+"\n"+prose,bridge:match.bridge})
  }
  function refresh(){
   const plan=proposal()
   note.textContent=plan.error||("新章 · "+plan.titles.split("\n")[0]+"　"+plan.shift)
   confirm.disabled=!!plan.error
  }
  select.onchange=name.oninput=text.oninput=refresh
  $("#cancelReplyChapter").onclick=()=>dialog.close()
  confirm.onclick=()=>{
   const plan=proposal()
   if(plan.error||saving||loading||pending)return refresh()
   dialog.close()
   organize.stage(plan.updated,plan.index,undefined,"已插入新章")
   onDone?.()
  }
  refresh()
  dialog.showModal()
 }
 const references=article?null:chapterReferences(chapters,mode,sync)
 const serialize=()=>{
  const values=[title.value,manuscript(),notes.value,mode.value]
  const refs=references?.data()
  if(refs?.length)values.push(refs)
  return JSON.stringify(values)
 }
 function material(scope=mode.value){
  if(scope==="off")return {mode:"off"}
  const text=scope==="selection"?references.read():scope==="recent"?Array.from(manuscript().slice(-24000)).slice(-12000).join(""):scope==="full"?manuscript():scope==="chapter"?chapters.chapter():""
  return {mode:scope,notes:notes.value,title:title.value,body:text}
 }
 function appendReply(item,index){
  let text=item.content
  if(saving||loading)return
  if(!article){
   const request=messages[index-1]
   const next=chapterBridge.latest(chapters.outline(),item,request?.role==="user"&&!request.excluded?request.content:"")
   if(next?.error)return toast(next.error,true)
   if(next)return organize.stage(next.updated,-1,next.offset,"已新建「"+next.title+"」")
   text=novelText(text)
  }
  const before=body.value
  if(before.trimEnd().endsWith(text.trim())&&!ui.confirm("正文末尾已有这段回复，要再次追加吗？"))return
  body.value=article?before+(before.trim()?"\n\n":"")+text:
   before.trimEnd()+(before.trim()?(/^(?:#{1,3}\s+|第\s*[零〇一二三四五六七八九十百千万两\d]+\s*章)/.test(text)?"\n\n":"\n"):"")+text
  undo.textContent="撤销追加"
  undo.hidden=false
  undo.onclick=()=>{body.value=before;undo.hidden=true;undo.onclick=null;chapters?.changed();sync()}
  chapters?.changed()
  body.scrollTop=body.scrollHeight
  sync()
  toast("整条回复已追加，保存作品后生效")
 }
 if(!article){
 notes.oninput=()=>sync()
 $("#inspectNovel").onclick=()=>$("#storyPanel").showModal()
 $("#storyDone").onclick=()=>$("#storyPanel").close()
 $("#storyTemplate").onclick=()=>{
  notes.value+=(notes.value?"\n\n":"")+"【人物、关系、称谓与知情范围】\n\n【时间线与已发生事件】\n\n【世界规则与禁忌】\n\n【当前场景、伤势、关键物品】\n\n【伏笔及尚未揭晓的信息】\n\n【叙述视角与风格】\n"
  sync();notes.focus()
 }
 $("#checkStory").onclick=()=>{
  if(mode.value==="off"||mode.value==="notes")mode.value="recent"
  input.value+=(input.value?"\n":"")+"请检查所附正文和设定的一致性。按时间线、人物知情范围、称谓、物品与伏笔逐项核查。只列有原文依据的问题，附短引文、冲突原因和最小修改建议。区分明确矛盾和信息不足，不要改写全文。"
  $("#storyPanel").close();sync();input.focus()
 }
 }
 const dirty=()=>serialize()!==original
 const canLeave=()=>!dirty()||ui.confirm("放弃当前作品未保存的修改？")
 function sync(){
  pending=loading||running.has(cid)
  $("#attachments").replaceChildren(...files.map((f,i)=>{
   const b=document.createElement("button")
   b.textContent=f.name+" ×"
   b.disabled=pending
   b.onclick=()=>{files.splice(i,1);sync()}
   return b
  }))
  if(!article){
  const mat=material()
  $("#novelHint").hidden=mat.mode==="off"
  const refNames=references.display(mat.body,saving||loading)
  const source=refNames||(mat.mode==="recent"?"全书末尾":mat.mode==="chapter"?mat.body.split("\n",1)[0].slice(0,32):"正文")
  $("#novelHint").textContent=mat.mode==="off"?"":(mat.mode==="notes"?"":source+" "+Array.from(mat.body).length.toLocaleString()+" 字 · ")+"设定 "+mat.notes.length+" 字 · 当前对话历史另计"
  if(mode.value==="selection"&&!mat.body)$("#novelHint").textContent="引用章节已变化或尚未选择，请重选章节。"
  if(mode.value==="chapter"&&!mat.body)$("#novelHint").textContent="请先在目录中选择章节，或将光标放入该章正文"
  $("#checkStory").disabled=pending||saving
  $("#inspectNovel").disabled=mode.disabled=saving
  }
  undo.disabled=saving
  $("#moveDoc").disabled=pending||saving||running.size>0
  $("#pickText").disabled=pending||saving
  $("#savedState").textContent=(chapters?.focused()?"本章 "+body.value.length+" 字 · 全书 ":"")+manuscript().length+" 字 · "+(dirty()?"未保存":wid?"已保存":"新草稿")
  $("#exports").hidden=!wid||dirty()
  $("#commit").disabled=saving||pending||!dirty()
  $("#copyDoc").disabled=saving||pending||!wid
  $("#discard").disabled=saving||pending||!wid
  library.disabled=$("#blank").disabled=saving||pending
  title.disabled=body.disabled=saving
  $("#forget").disabled=pending||saving||!cid
  $("#fresh").disabled=loading||saving
  $("#send").disabled=input.disabled=pending||saving

  organize?.sync(pending||saving,saving)
  historyTool?.sync(messages)
  showBridge()
  writer.disabled=pending||saving
  $("#send").textContent=pending?(running.get(cid)?.activity||"回复中…"):writer.value?(organize?.enabled()?(organize.continuing()?"续写":"开始整理"):"发送"):options("text").length?"选择模型":"模型管理"
 }
 body.oninput=()=>{chapters?.changed();undo.hidden=true;undo.onclick=null;sync()}
 title.oninput=sync
 if(chapters){
  const tidy=document.createElement("button")
  tidy.id="tidyNovel";tidy.textContent="统一段距"
  tidy.title="按当前编辑范围整理段落，章间空一行，段间单换行"
  $("#chapterNav").append(tidy)
  tidy.onclick=()=>{
   if(saving||loading)return
   const before=body.value,updated=novelText(before)
   if(updated===before)return toast("段落间距已统一")
   body.value=updated
   const text=chapters.full()
   body.value=before
   organize.stage(text,chapters.position(),undefined,"已统一段距")
  }
  body.addEventListener("paste",e=>{
   const text=e.clipboardData.getData("text/plain")
   if(!/[\r\n]/.test(text))return
   e.preventDefault()
   body.setRangeText(novelText(text),body.selectionStart,body.selectionEnd,"end")
   body.dispatchEvent(new Event("input",{bubbles:true}))
  })
  body.addEventListener("input",e=>{
   if(e.inputType!=="insertFromDrop"||!e.data)return
   const end=body.selectionEnd,raw=e.data.replace(/\r\n?/g,"\n")
   if(body.value.slice(end-raw.length,end)===raw){
    body.setRangeText(novelText(raw),end-raw.length,end,"end")
    chapters.changed();sync()
   }
  })
 }
 if(chapters)body.addEventListener("selectionchange",()=>{if(organize.continuing()||mode.value==="chapter"&&!chapters.focused())sync()})
 window.addEventListener("beforeunload",e=>{
  if(dirty()||input.value||files.length||pending||running.size||failed.size){e.preventDefault();e.returnValue=true}
 })
 async function editMessage(index,action){
  if(pending||saving)return
  const {turn,role}=messages[index]
  const counts={delete:1,round:messages.filter(m=>m.turn===turn).length,truncate:messages.length-index}
  const labels={delete:"删除此条",round:"删除本轮",truncate:"从此条开始截断"}
  if(counts[action]&&!ui.confirm(labels[action]+"？将永久删除 "+counts[action]+" 条消息及所附文件，作品不受影响。"))return
  const scroll=log.scrollTop
  loading=true;sync()
  try{
   messages=await api("/api/chats/"+cid+"/messages",{method:"PATCH",json:{index,turn,role,count:messages.length,action}})
   render()
   log.scrollTop=scroll
   await listChats()
  }catch(e){warn(e)}
  finally{loading=false;sync()}
 }
 function menuFor(item,index){
  const menu=document.createElement("details")
  menu.className="msgMenu"
  menu.innerHTML='<summary aria-label="消息操作">•••</summary>'
  const actions=[[item.excluded?"restore":"exclude",item.excluded?"恢复上下文":"排除上下文"],["delete","删除此条"],["round","删除本轮"],["truncate","从此处截断"]]
  for(const [key,label] of actions){
   const b=document.createElement("button")
   b.dataset.action=key
   b.textContent=label
   const help=document.createElement("small")
   help.textContent={exclude:"保留记录，后续不发给模型",restore:"让模型重新看到这条消息",delete:"只删这一条",round:"删除这次提问和回复",truncate:"删除这条及之后所有消息"}[key]
   b.append(help)
   b.onclick=()=>{menu.open=false;editMessage(index,key)}
   menu.append(b)
  }
  menu.ontoggle=()=>{if(menu.open)menu.scrollIntoView({block:"nearest"})}
  return menu
 }
 document.addEventListener("click",e=>{
  log.querySelectorAll("details[open]").forEach(m=>{if(!m.contains(e.target))m.open=false})
 })
 function render(){
  const waiting=running.get(cid)?.prompt
  log.replaceChildren()
  if(!messages.length&&!waiting)log.innerHTML='<div class="empty"><b>✧</b>从一个想法开始<br><small>聊几轮，再把喜欢的段落加入作品</small></div>'
  const visible=waiting?[...messages,{role:"user",content:waiting},{role:"assistant",content:running.get(cid).text||"正在回复…"}]:messages
  for(const [index,item] of visible.entries()){
   const el=document.createElement("article")
   el.className=item.role
   const label=document.createElement("small")
   label.textContent=item.role==="user"?"我":item.model?"AI · "+item.model:"AI"
   if(item.skill==="organize")label.textContent+=(item.bridge?" · 衔接新章":item.placement==="add"?" · 书末新增":item.placement==="insert"?" · 插入新章":" · 整理入稿")+(item.chapters?" · "+item.chapters+" 章":"")
   if(item.skill==="continue"){
    label.textContent+=" · 智能续写"
    if(item.position)label.textContent+=" · "+item.position+"（"+item.target+"） · 参考正文 "+item.reference_chars.toLocaleString()+" 字"
   }
   if(item.extra_chats)label.textContent+=" · 另引 "+item.extra_chats+" 段对话"
   if(item.excluded){
    el.classList.add("excluded")
    label.textContent+=" · 已排除上下文"
   }
   if(!waiting)el.append(menuFor(item,index))
   el.append(label)
   for(const f of item.attachments||[]){const chip=document.createElement("small");chip.textContent=" · 📎 "+f.name;el.append(chip)}
   for(const text of waiting&&item===visible.at(-1)?[item.content]:item.content.split(/\n\s*\n/)){
    if(!text.trim())continue
    const p=document.createElement("p")
    p.textContent=text
    el.append(p)
   }
   if(item.variants?.length>1&&!waiting){
    const choose=document.createElement("select")
    choose.className="variantChoice"
    fillSelect(choose,item.variants.map((v,i)=>[String(i),"版本 "+(i+1)+" · "+v.model+" · "+v.content.length+" 字"]))
    choose.value=String(item.selected)
    choose.onchange=async()=>{
     if(loading||saving)return
     loading=true;sync()
     try{messages[index]=await api("/api/chats/"+cid+"/variant?turn="+encodeURIComponent(item.turn)+"&index="+choose.value,{method:"PUT"})}
     catch(e){warn(e)}
     finally{loading=false;render()}
    }
    el.insertBefore(choose,el.querySelector("p"))
   }
   if(item.skill==="continue"&&item.role==="assistant"&&organize?.canInsert(item.turn)){
    const insert=document.createElement("button")
    insert.textContent=item.position==="全书末尾"?"写入全书末尾":item.position==="下一章"?"在书末新建下一章":"写入指定位置"
    insert.className="insertVariant"
    insert.onclick=()=>{if(!loading&&organize.insert(item))insert.hidden=true}
    el.append(insert)
   }
   if(item.role==="assistant"&&item.skill==="organize"){
    const copy=document.createElement("button")
    copy.className="appendReply"
    copy.textContent="复制整理稿"
    copy.onclick=()=>navigator.clipboard.writeText(item.content).then(()=>toast("已复制整理稿")).catch(warn)
    el.append(copy)
    historyTool?.actions(el,item)
   }else if(item.role==="assistant"&&index<messages.length&&!(item.skill==="continue"&&organize?.canInsert(item.turn))){
    const append=document.createElement("button")
    append.className="appendReply"
    append.textContent="＋ 追加到正文"
    append.onclick=()=>appendReply(item,index)
    el.append(append)
    if(!article){
     const insert=document.createElement("button")
     insert.className="replyInsert"
     insert.textContent="插入并顺延"
     insert.onclick=()=>useReply(item)
     el.append(insert)
    }
   }
   log.append(el)
  }
  log.scrollTop=log.scrollHeight
  sync()
 }
 function drawChats(){
  threads.replaceChildren()
  const group=(label,items)=>{
   const h=document.createElement("small")
   h.textContent=label+" · "+items.length
   threads.append(h)
   for(const r of items){
    const b=document.createElement("button")
    b.className=r.id===cid?"selected":""
    b.textContent=(running.has(r.id)?"回复中 · ":unread.has(r.id)?"新回复 · ":"")+r.title
    const tag=document.createElement("small")
    const profile=config.profiles[r.profile]
    tag.textContent=r.model?(profile?.name||"接口已移除")+" · "+r.model:"未指定模型"
    b.append(tag)
    b.title=r.title+" · "+new Date(r.updated*1000).toLocaleString()
    b.onclick=()=>changeChat(r.id)
    threads.append(b)

   }
  }
  if(wid)group("当前作品",rows.filter(r=>r.work===wid))
  group("未归档",rows.filter(r=>!r.work))
  $("#assign").hidden=!cid||!wid||rows.find(r=>r.id===cid)?.work===wid
  $("#forget").hidden=!cid
 }
 let listVersion=0
 async function listChats(){
  const version=++listVersion
  const next=await api("/api/chats?scene="+space)
  if(version!==listVersion)return
  rows=next
  if(!loading)restoreModel()
  drawChats()
  sync()
 }
 function clearChat(){
  organize?.close()
  plain=false;slot="";cid="";messages=[];input.value="";files=[]
  restoreModel();drawChats();render()
 }
 async function changeChat(id){
  if(loading||saving||id===cid&&id)return
  if((input.value||files.length)&&!ui.confirm("放弃未发送的内容和附件？"))return
  loading=true;sync()
  try{
   messages=running.get(id)?.history || (id?await api("/api/chats/"+id):[])
   organize?.close()
   plain=false;slot="";cid=id;input.value=failed.get(id)?.prompt||"";files=failed.get(id)?.attachments||[]
   if(failed.get(id)?.plan&&!failed.get(id).plan.bridge)organize?.open(failed.get(id).plan)
   failed.delete(id);unread.delete(id)
   restoreModel()

  }catch(e){warn(e)}
  finally{loading=false;drawChats();render()}
 }
 $("#fresh").onclick=()=>changeChat("")
 $("#assign").onclick=async()=>{
  try{await api("/api/chats/"+cid+"/work?work="+wid,{method:"PUT"});await listChats()}catch(e){warn(e)}
 }
 $("#forget").onclick=async()=>{
  if(!ui.confirm("删除这段对话及其中的整理稿？已保存的作品会保留。"))return
  try{await api("/api/chats/"+cid,{method:"DELETE"});clearChat();noticeCenter.refresh();await listChats()}catch(e){warn(e)}
 }
 async function send(){
  if(pending||saving)return
  if(!writer.value){
   if(!options("text").length)return $("#manage").click()
   writer.focus()
   return toast("请为当前对话选择模型",true)
  }
  const [profile,model]=writer.value.split("|"),prompt=input.value.trim()?input.value:organize?.enabled()?organize.defaultPrompt():""
  if(!prompt.trim())return input.focus()
  let plan=organize?.enabled()?organize.plan():null
  const match=bridgeMatch()
  if(match?.error){showBridge();bridgeHint.querySelector("select").focus();return}
  if(match?.reuse){
   if(!match.reply)return toast("当前对话没有可用的上一条回复，请先生成章节。",true)
   return useReply(match.reply,match.bridge.number,()=>{input.value="";slot="";plain=false;sync()})
  }
  if(match)plan={bridge:true,data:{target:match.target,bridge:match.bridge,novel:{mode:"selection",title:title.value,notes:notes.value,body:match.body}}}
  if(organize?.enabled()&&!plan)return
  const novel=plan?.data.novel||material()
  if(!plan&&novel.mode==="selection"&&!novel.body)return references.open()
  if(novel.mode==="chapter"&&!novel.body)return toast("请先选择章节或切换引用范围",true)
  const article_body=article&&$("#includeArticle").checked?body.value:""
  if(!cid){
   loading=true;sync()
   try{
    cid=await api("/api/chats/new",{method:"POST",json:{title:prompt,work:wid,scene:space,profile,model}})
    if(!wid)draftChats.add(cid)
    listVersion++
    rows.unshift({id:cid,profile,model,title:prompt.slice(0,45),work:wid,updated:Date.now()/1000})
   }catch(e){report("",model,"新对话失败",e);drawChats();return}
   finally{loading=false;sync()}
  }
  const id=cid
  const request={profile,model,prompt,novel,scene:space,article_body,chat:id,count:messages.length,attachments:files,work:wid}
  if(plan&&!plan.bridge)organize.close()
  plain=false;slot=""
  running.set(id,{profile,model,prompt,history:messages,activity:plan?.bridge?"写新章…":plan?.continuing?"续写中…":plan?"整理中…":"",text:plan?.bridge?"正在衔接前后两章，仅生成新章…":plan?.continuing?"正在续写，请稍候…":plan?"正在核对素材、合并重复内容并整理章节…":""})
  input.value="";files=[]
  drawChats();render()
  try{
   const job=running.get(id)
   if(plan){
    const result=await api(plan.continuing?"/api/continue":"/api/organize",{method:"POST",json:{...request,...plan.data}})
    if(cid===id)messages=[...job.history,...result.messages]
    else unread.add(id)
    if(result.errors?.length)report(id,model,"部分版本失败",new Error(result.errors.join("；")))
    if(!plan.bridge)organize.apply(plan,result.messages[1])
    return
   }
   const response=await fetch("/api/chats?stream=true",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(request)})
   if(!response.ok){
    const problem=await response.json().catch(()=>null)
    const reason={401:"请重新登录工作台",413:"请求过大，请减少附件或正文",502:"网关连接失败",504:"网关等待超时"}
    throw Error(typeof problem?.detail==="string"?problem.detail:"HTTP "+response.status+" · "+(reason[response.status]||"工作台请求失败"))
   }
   const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
   let buffer="",finished=false
   while(true){
    const {value,done}=await reader.read()
    if(done)break
    const lines=(buffer+value).split("\n")
    buffer=lines.pop()
    for(const line of lines){
     if(!line)continue
     const event=JSON.parse(line)
     if(event.error)throw Error(event.error)
     if(event.done)finished=event.turn
     if(!event.delta)continue
     job.text+=event.delta
     if(cid===id){
      const follow=log.scrollHeight-log.scrollTop-log.clientHeight<64
      const node=log.querySelector("article:last-child p")
      if(node)node.textContent=job.text
      if(follow)log.scrollTop=log.scrollHeight
     }
    }
   }
   if(!finished)throw Error("连接中断，请重新打开对话核对记录")
   if(cid===id)messages=[...job.history,{role:"user",turn:finished,content:prompt,attachments:request.attachments},{role:"assistant",turn:finished,model,content:job.text}]
   else unread.add(id)
  }catch(e){
   if(cid===id){input.value=prompt;files=request.attachments;if(plan&&!plan.bridge)organize.open(plan)}
   else failed.set(id,{...request,plan})
   report(id,model,plan?.bridge?"衔接新章失败":plan?.continuing?"续写失败":plan?"整理失败":"发送失败",e)
  }finally{
   running.delete(id)
   if(cid===id){render();if(scene===space&&!loading)input.focus({preventScroll:true})}
   drawChats()
   listChats().catch(e=>report(id,model,"对话列表同步失败",e))
  }
 }
 $("#send").onclick=send
 input.onkeydown=e=>{
  if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();send()}
 }
 $("#pickText").onclick=()=>$("#files").click()
 function restoreModel(){
  const items=options("text").flatMap(([k,p])=>p.models.map(m=>[k+"|"+m,p.name+" · "+m]))
  const bound=running.get(cid)||rows.find(r=>r.id===cid)
  const value=cid?(bound?.model?bound.profile+"|"+bound.model:""):choices[space]
  const valid=items.some(([v])=>v===value)
  if(cid&&!valid)items.unshift(["",bound?.model?"原模型不可用，请重新选择":"请为此对话选择模型"])
  fillSelect(writer,items.length?items:[["","请选择或添加写作模型"]],false)
  if(valid)writer.value=value
 }
 writer.onchange=async()=>{
  if(!cid){choices[space]=writer.value;sync();return}
  if(!writer.value)return restoreModel()
  const [profile,model]=writer.value.split("|")
  const id=cid
  loading=true;sync()
  try{
   await api("/api/chats/"+id+"/model",{method:"PUT",json:{profile,model}})
   const row=rows.find(r=>r.id===id)
   if(row)Object.assign(row,{profile,model})
   await listChats()
  }catch(e){warn(e)}
  finally{loading=false;restoreModel();sync()}
 }
 async function listDocs(){
  const rows=[]
  let batch
  do{batch=await api("/api/works/"+space+"?offset="+rows.length);rows.push(...batch)}while(batch.length===30)
  fillSelect(library,[["","新草稿"],...rows.map(r=>[r.id,r.prompt])])
  library.value=wid
 }
 function load(id,name,text,story="",scope="off",keep=false,refs=[]){
  organize?.reset()
  undo.hidden=true;undo.onclick=null
  notes.value=story;mode.value=scope
  references?.restore(refs)
  if(id!==wid||!id){
   if(article)$("#includeArticle").checked=false
   if(wid||!id)clearChat()
   draftChats.clear()
  }
  wid=id
  drawChats()
  title.value=name
  if(chapters)chapters.load(id,text,keep)
  else body.value=text
  original=serialize()
  historyTool?.saved(manuscript())
  sync()
  library.value=id
  $("#downloadDoc").href="/api/content/"+id
  $("#downloadDoc").download=name+".txt"
  sync()
 }
 library.onchange=async()=>{
  const id=library.value
  library.value=wid
  if(!canLeave())return
  if((input.value||files.length)&&!ui.confirm("放弃未发送的内容和附件？"))return
  if(!id)return load("","","")

  saving=true;sync()
  try{
   const doc=await api("/api/manuscripts/"+id)
   if(doc.scene!==space)throw Error("作品已移到其他场景")
   load(id,doc.title,doc.text,doc.notes,doc.mode,false,doc.refs)
  }
  catch(e){warn(e)}
  finally{saving=false;sync()}
 }
 $("#blank").onclick=()=>{library.value="";library.onchange()}
 $("#discard").onclick=async()=>{
  if(!ui.confirm(article?"删除当前作品并放弃未保存的修改？":"删除当前作品、全部保存版本并放弃未保存的修改？"))return
  try{await api("/api/content/"+wid,{method:"DELETE"});load("","","");await Promise.all([listDocs(),listChats()])}catch(e){warn(e)}
 }
 async function save(copy){
  saving=true;sync()
  try{
   const r=await api("/api/manuscripts",{method:"POST",json:{scene:space,id:copy?"":wid,title:title.value,text:manuscript(),notes:notes.value,mode:mode.value,refs:references?.data()||[],original,chats:wid?[]:[...draftChats]}})
   load(r.id,r.title,manuscript(),notes.value,mode.value,true,references?.data())
   toast("作品已保存")
   await Promise.all([listDocs(),listChats()])
  }catch(e){warn(e)}
  finally{saving=false;sync()}
 }
 $("#moveDoc").onclick=async()=>{
  if(!wid||dirty()||running.size||saving)return
  if(input.value||files.length)return toast("请先处理未发送的消息或附件",true)
  if(!ui.confirm("将已保存的作品及关联对话移到"+(article?"小说创作":"公众号写作")+"？小说设定会保留，正文引用将关闭。"))return
  saving=true;sync()
  try{
   await api("/api/manuscripts/"+wid+"/move?target="+(article?"text":"article"),{method:"POST"})
   load("","","")
   await Promise.all([listDocs(),listChats()])
   toast("已移动，可在另一场景的作品列表打开")
  }catch(e){warn(e)}
  finally{saving=false;sync()}
 }
 $("#commit").onclick=()=>save(false)
 $("#copyDoc").onclick=()=>save(true)
 $("#cloudDoc").onclick=()=>toDrive("/api/content/"+wid,wid+".txt")
 document.addEventListener("keydown",e=>{
  if(scene===space&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"&&!$("dialog[open]")){
   e.preventDefault()
   $("#commit").click()
  }
 })
 function open(){
  restoreModel()
  render()
  Promise.all([listChats(),listDocs()]).catch(warn)
 }
 function applyFormat(text){
  if(!article||saving||loading||text===body.value)return false
  const before=body.value
  body.value=text
  undo.textContent="撤销排版"
  undo.hidden=false
  undo.onclick=()=>{body.value=before;undo.hidden=true;undo.onclick=null;chapters?.changed();sync()}
  sync()
  return true
 }
 return {open,attach,applyFormat}
}
const writing=createWriting("text")
const articleWriting=createWriting("article")

