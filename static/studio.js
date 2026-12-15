let scene="text", config, presets, revision=0
const titles={text:"写作",image:"图片生成",video:"视频生成"}
const form=$("#newProfile"), fields=form.elements
const protocols={
 openai:["OpenAI 兼容",null],
 anthropic:["Claude Messages","https://api.anthropic.com/v1"],
 gemini:["Google Gemini","https://generativelanguage.googleapis.com/v1beta"],
 ark:["火山方舟","https://ark.cn-beijing.volces.com/api/v3"]
}
const drafts={text:"",image:""}, choices={}, busy={}
function warn(e){toast(e.message,true)}
function options(kind){
 return Object.entries(config.profiles).filter(([,p])=>p.kind===kind)
}
function routeVideo(){
 const p=config.profiles[$("#route").value]
 state.config.models=p?p.models.map(id=>presets.find(m=>m.id===id)||{id,label:id,duration:[4,30],auto_duration:true,resolutions:["480p","720p","1080p"],max_images:30,max_videos:10,max_audios:10,audio_only:true,custom:true}):presets
 fillSelect($("#model"),state.config.models.map(m=>[m.id,m.label]),true)
 onModelChange()
 $("#connBadge").hidden=!!p||scene!=="video"
}
$("#route").onchange=routeVideo
async function loadStudio(){
 config=await api("/api/studio")
 noticeCenter.refresh()
 $("#version").textContent="v"+config.version
 presets=state.config.models
 fillSelect($("#route"),[["","默认视频接口"],...options("video").map(([k,p])=>[k,p.name])],true)
 routeVideo()
 show(scene)
}
function show(kind){
 scene=kind
 document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===kind))
 const video=kind==="video"
 $("#desk").hidden=kind!=="image"
 $("#writing").hidden=kind!=="text"
 $("#article-writing").hidden=kind!=="article"
 $("#video").hidden=!video
 $("#btnSettings").hidden=!video
 $("#connBadge").hidden=!video||!!$("#route").value
 if(video)return
 if(kind==="text")return writing.open()
 if(kind==="article")return articleWriting.open()
 const items=options(kind).flatMap(([k,p])=>p.models.map(m=>[k+"|"+m,p.name+" · "+m]))
 fillSelect($("#choice"),items.length?items:[["","尚未配置接口"]])
 if(items.some(([v])=>v===choices[kind]))$("#choice").value=choices[kind]
 $("#heading").textContent=titles[kind]
 $("#draft").placeholder=kind==="text"?"想写点什么？描述主题、读者和语气…":"描述画面主体、环境、光线和风格…"
 $("#draft").value=drafts[kind]
 $("#draft").oninput()
 $("#run").disabled=!!busy[kind]
 $("#run").textContent=busy[kind]?"生成中…":!items.length?"添加接口":kind==="text"?"开始写作":"生成图片"
 historyPage().catch(warn)
}
$("#draft").oninput=()=>{$("#count").textContent=(drafts[scene]=$("#draft").value).length+" 字"}
$("#choice").onchange=e=>choices[scene]=e.target.value
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>config&&show(b.dataset.tab))
let editId="", probeSeq=0
const modelIds=()=>[...new Set(fields.models.value.trim().split(/[，,\s]+/).filter(Boolean))]
function parameters(){
 const params=Object.create(null)
 for(const box of form.querySelectorAll("[data-tune]")){
  const values={}
  for(const input of box.querySelectorAll("input,select")){
   if(input.value)values[input.dataset.field]=input.type==="number"?Number(input.value):input.value
  }
  if(Object.keys(values).length)params[box.dataset.tune]=values
 }
 return params
}
function tune(params={}){
 const definitions={
  text:[["temperature","温度",0,fields.protocol.value==="anthropic"?1:2,"any"],["top_p","Top P",0,1,"any"],["max_tokens","最大输出 Token",1,1000000,1]],
  image:fields.protocol.value==="gemini"?[["aspectRatio","比例","16:9"],["imageSize","尺寸","1K"]]:[["size","尺寸","1024x1024"],["quality","质量","high"]],
  video:[["duration","时长（秒）",1,120,1],["resolution","分辨率",["480p","720p","1080p"]],["ratio","比例",state.config.ratios]]
 }
 $("#tuning").innerHTML=modelIds().map(m=>`<fieldset data-tune="${esc(m)}"><legend>${esc(m)}</legend><div class="params">${definitions[fields.kind.value].map(([k,label,h,max,step])=>{
  const value=params[m]?.[k]??""
  const control=Array.isArray(h)?`<select data-field="${k}"><option value="">默认</option>${h.map(v=>`<option ${value===v?"selected":""}>${esc(v)}</option>`).join("")}</select>`:
   `<input data-field="${k}" value="${esc(value)}" ${step?`type="number" min="${h}" max="${max}" step="${step}" placeholder="默认"`:`placeholder="如 ${h}"`}>`
  return "<label>"+label+control+"</label>"
 }).join("")}</div></fieldset>`).join("")
}
let catalog=[], catalogSeq=0
function clearCatalog(){
 catalogSeq++
 catalog=[]
 $("#catalog").hidden=true
 $("#catalogInfo").textContent=""
 $("#fetchModels").disabled=false
 $("#modelFilter").value=""
 $("#modelOptions").replaceChildren()
}
function drawModels(){
 const selected=new Set(modelIds())
 const query=$("#modelFilter").value.toLowerCase().trim()
 const filtered=catalog.filter(m=>m.toLowerCase().includes(query))
 $("#modelOptions").innerHTML=filtered.map(m=>
  `<label><input type="checkbox" value="${esc(m)}" ${selected.has(m)?"checked":""}>${esc(m)}</label>`
 ).join("")||"<small>未找到匹配模型</small>"
 $("#modelTotal").textContent=`匹配 ${filtered.length} / ${catalog.length} · 已选 ${selected.size}`
}
$("#modelFilter").oninput=drawModels
$("#modelFilter").onkeydown=e=>{if(e.key==="Enter")e.preventDefault()}
$("#modelOptions").onchange=e=>{
 const ids=new Set(modelIds())
 if(e.target.checked)ids.add(e.target.value)
 else ids.delete(e.target.value)
 const old=parameters()
 fields.models.value=[...ids].join(", ")
 tune(old)
 drawModels()
}
fields.models.oninput=()=>{tune(parameters());drawModels()}
$("#fetchModels").onclick=async()=>{
 if(!fields.base_url.reportValidity()||!fields.api_key.reportValidity())return
 clearCatalog()
 const seq=catalogSeq
 const info=$("#catalogInfo")
 $("#fetchModels").disabled=true
 info.textContent="读取中…"
 try{
  const result=await api("/api/profiles/test",{method:"POST",json:{...payload(),models:[],params:{}}})
  if(seq!==catalogSeq)return
  if(!result.ok)throw Error(result.message)
  catalog=result.models
  info.textContent="读取到 "+catalog.length+" 个模型"
  $("#catalog").hidden=false
  drawModels()
  $("#modelFilter").focus()
 }catch(e){if(seq===catalogSeq)info.textContent=e.message}
 finally{if(seq===catalogSeq)$("#fetchModels").disabled=false}
}
for(const field of [fields.api_key,fields.base_url])field.addEventListener("input",clearCatalog)
function editProfile(id=""){
 const p=config.profiles[id]
 form.reset()
 editId=id
 probeSeq++
 fields.kind.value=p?.kind||(scene==="article"?"text":scene)
 fields.kind.onchange()
 fields.api_key.required=!p
 fields.api_key.placeholder=p?"留空保留原密钥，换地址或协议需重新填写":"填写密钥"
 if(p){
  fields.protocol.value=p.protocol
  fields.label.value=p.name
  fields.base_url.value=p.base_url
  fields.models.value=p.models.join(", ")
 }
 tune(p?.params)
 $("#problem").textContent=""
 $("#saveProfile").textContent=p?"保存修改":"添加接口"
}
$("#resetProfile").onclick=()=>editProfile()
function payload(){
 return {...Object.fromEntries(new FormData(form)),name:fields.label.value,id:editId,models:modelIds(),params:parameters()}
}
form.oninput=()=>{probeSeq++;$("#problem").textContent=""}
$("#probe").onclick=async()=>{
 if(!fields.base_url.reportValidity()||!fields.api_key.reportValidity())return
 const seq=++probeSeq
 const out=$("#problem")
 out.textContent="正在查询模型列表…"
 try{
  const r=await api("/api/profiles/test",{method:"POST",json:{...payload(),name:fields.label.value.trim()||"API test"}})
  if(seq===probeSeq)out.textContent=(r.ok?"✓ ":"⚠ ")+r.message
 }catch(e){if(seq===probeSeq)out.textContent=e.message}
}
fields.kind.onchange=()=>{
 const types={text:["openai","anthropic","gemini"],image:["openai","gemini"],video:["openai","ark"]}
 fillSelect(fields.protocol,types[fields.kind.value].map(k=>[k,protocols[k][0]]))
 fields.protocol.onchange()
}
fields.protocol.onchange=()=>{
 clearCatalog()
 fields.base_url.value=protocols[fields.protocol.value][1]||config.default_base
 fields.api_key.value=""
 fields.models.value=""
 tune()
}
$("#manage").onclick=()=>{
 if(!config)return
 editProfile()
 $("#problem").textContent=""
 $("#saved").innerHTML=Object.entries(config.profiles).map(([id,p])=>`<div class="bar"><span>${titles[p.kind]} · ${esc(p.name)}<br><small>${esc(p.base_url)} · ${esc(p.models.join(", "))}</small></span><button type="button" data-edit="${id}">编辑</button><button type="button" data-remove="${id}">移除</button></div>`).join("")
 $("#manager").showModal()
}
$("#close").onclick=()=>$("#manager").close()
$("#manager").onclose=()=>form.reset()
$("#saved").onclick=async e=>{
 if(e.target.dataset.edit){editProfile(e.target.dataset.edit);fields.label.focus();return}
 const id=e.target.dataset.remove
 if(!id||!ui.confirm("移除此接口？进行中的视频任务将继续。"))return
 try{
  await api("/api/profiles/"+id,{method:"DELETE"})
  await loadConfig()
  await loadStudio()
  $("#manage").click()
 }catch(e){$("#problem").textContent=e.message}
}
form.onsubmit=async e=>{
 e.preventDefault()
 const p=payload(),models=p.models
 try{
  const id=await api("/api/profiles",{method:"POST",json:p})
  const target=scene==="article"&&p.kind==="text"?"article":p.kind
  choices[target]=id+"|"+models[0]
  $("#manager").close()
  await loadConfig()
  await loadStudio()
  show(target)
  if(p.kind==="video"){$("#route").value=id;routeVideo()}
 }catch(e){$("#problem").textContent=e.message}
}
$("#run").onclick=async()=>{
 if(!$("#choice").value)return $("#manage").click()
 const kind=scene,prompt=drafts[kind]
 if(!prompt.trim())return toast("请填写创作要求",true)
 const [profile,model]=$("#choice").value.split("|")
 busy[kind]=true
 show(kind)
 try{
  await api("/api/generate",{method:"POST",json:{kind,prompt,profile,model}})
  toast(titles[kind]+"已保存")
 }catch(e){warn(e)}
 finally{busy[kind]=false;if(scene===kind)show(kind)}
}
async function checked(url,opts){
 const response=await fetch(url,opts)
 if(!response.ok)throw Error("读取或上传失败 HTTP "+response.status)
 return response
}
async function historyPage(offset=0){
 const n=++revision, kind=scene, root=$("#works")
 if(!offset)root.replaceChildren()
 $("#more").hidden=true
 const list=await api("/api/works/"+kind+"?offset="+offset)
 if(n!==revision)return
 if(!offset&&!list.length)root.innerHTML='<div class="empty"><b>✧</b>生成的'+(kind==="text"?"文字":"图片")+'将显示在这里</div>'
 for(const w of list){
  const url="/api/content/"+w.id, el=document.createElement("article")
  const name=w.id+"."+(kind==="text"?"txt":w.mime.split("/")[1])
  el.innerHTML=`<small>${esc(w.model)} · ${esc(w.prompt.slice(0,100))}</small>${kind==="text"?"<p></p>":'<img loading="lazy" src="'+url+'" alt="生成作品">'}<div class="bar"><button>复用提示词</button><a download="${name}" href="${url}">下载</a><button>存入 Drive</button><button>删除</button></div>`
  root.append(el)
  const [reuse,save,del]=el.querySelectorAll("button")
  reuse.onclick=()=>{$("#draft").value=w.prompt;$("#draft").oninput();$("#draft").focus()}
  save.onclick=()=>toDrive(url,name)
  del.onclick=async()=>{
   if(!ui.confirm("删除服务器上的作品？"))return
   try{await api(url,{method:"DELETE"});show(scene)}catch(e){warn(e)}
  }
  if(kind==="text")checked(url).then(r=>r.text()).then(v=>el.querySelector("p").textContent=v).catch(warn)
 }
 $("#more").hidden=list.length<30
 $("#more").onclick=()=>historyPage(offset+30).catch(warn)
}
function insertText(text,name){
 if(scene==="article")return articleWriting.attach(name||"文本",text)
 if(scene==="text")return writing.attach(name||"文本",text)
 const input=scene==="video"?$("#prompt"):scene==="text"?$("#message"):$("#draft")
 input.value+=(input.value?"\n":"")+text
 input.dispatchEvent(new Event("input"))
}
$("#import").onclick=()=>{
 const file=document.createElement("input")
 file.type="file";file.accept=".txt,.md"
 file.onchange=async()=>insertText(await file.files[0].text())
 file.click()
}
let token,expires=0,libraries
function script(src){
 return new Promise((resolve,reject)=>{
  const s=document.createElement("script")
  s.src=src;s.onload=resolve;s.onerror=()=>reject(Error("Google 服务加载失败"))
  document.head.append(s)
 })
}
async function authorize(){
 const [client_id,key,project]=config.drive
 if(!client_id||!key||!project)throw Error("请先在服务器 .env 配置 Google Drive，详见部署说明")
 if(Date.now()<expires)return token
 libraries??=Promise.all([script("https://accounts.google.com/gsi/client"),script("https://apis.google.com/js/api.js")])
 await libraries
 return new Promise((resolve,reject)=>{
  const fail=()=>reject(Error("Google 授权失败，请检查弹窗和来源域名"))
  google.accounts.oauth2.initTokenClient({client_id,scope:"https://www.googleapis.com/auth/drive.file",error_callback:fail,callback:r=>{
   if(!r.access_token)return fail()
   expires=Date.now()+(r.expires_in-60)*1000
   resolve(token=r.access_token)
  }}).requestAccessToken()
 })
}
async function toDrive(url,name){
 try{
  const Authorization="Bearer "+await authorize()
  const blob=await (await checked(url)).blob()
  const start=await checked("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",{method:"POST",headers:{Authorization,"Content-Type":"application/json"},body:JSON.stringify({name,mimeType:blob.type.split(";")[0]})})
  const location=start.headers.get("Location")
  if(!location)throw Error("未获得上传地址")
  await checked(location,{method:"PUT",body:blob})
  toast("已保存到 Google Drive")
 }catch(e){warn(e)}
}
$("#drive").onclick=async()=>{
 try{
  const auth=await authorize()
  gapi.load("picker",()=>{
   new google.picker.PickerBuilder().setAppId(config.drive[2]).setDeveloperKey(config.drive[1]).setOAuthToken(auth)
    .addView(new google.picker.DocsView().setMimeTypes("text/plain,text/markdown,application/vnd.google-apps.document,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav"))
    .setCallback(async r=>{
     if(r.action!=="picked")return
     try{
      const doc=r.docs[0]
      const suffix=doc.mimeType==="application/vnd.google-apps.document"?"/export?mimeType=text/plain":"?alt=media"
      const blob=await (await checked("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(doc.id)+suffix,{headers:{Authorization:"Bearer "+auth}})).blob()
      if(blob.type.startsWith("text/")||/\.(txt|md)$/i.test(doc.name))return insertText(await blob.text(),doc.name)
      const item=await fileToMedia(new File([blob],doc.name,{type:blob.type}))
      show("video");setMode("ref");addRef(item)
     }catch(e){warn(e)}
    }).build().setVisible(true)
  })
 }catch(e){warn(e)}
}
