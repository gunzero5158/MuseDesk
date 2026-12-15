// Keep the chat original intact. Normalize only text entering the novel.
function novelText(text){
 const lines=text.replace(/\r\n?/g,"\n").split("\n")
 const out=[]
 let fence=""
 for(const line of lines){
  const clean=line.trim()
  if(fence){
   out.push(line)
   if(clean.startsWith(fence))fence=""
   continue
  }
  if(!clean)continue
  if(/^(?:\x60{3}|~~~)/.test(clean))fence=clean.slice(0,3)
  if(out.length&&/^(?:#{1,3}\s+|第\s*[零〇一二三四五六七八九十百千万两\d０-９]+\s*[章节回卷部篇]|序章|尾声|终章|番外|chapter\s+\d+)/i.test(clean))out.push("")
  out.push(line.trimEnd())
 }
 return out.join("\n")
}
function chapterEditor(body,notify){
 const fragment=$("#chapterTools").content.cloneNode(true)
 $("#paper").after(fragment.querySelector("#chapterShelf"))
 body.before(fragment.querySelector("#chapterNav"))
 const list=$("#chapterList"), search=$("#chapterSearch"), label=$("#chapterLabel")
 const modal=$("#chapterModal"), name=$("#chapterName")
 const heading=/^(?:#{1,3}[ \t]+\S|第[ \t]*[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾\d０-９]+[ \t]*[章节回卷部篇]|(?:序章|序言|楔子|尾声|终章|后记|番外)(?:$|[\s：:·（(一二三四五六七八九十\d])|chapter\s+(?:\d+|[ivxlcdm]+)\b)/i
 const isHeading=line=>line.length<=160&&heading.test(line.trim())
 let parts=[],active=-1,work="",cached="",timer=null
 const key=()=>"novel:chapter:"+work
 function parse(source){
  const result=[]
  let fence=""
  for(const match of source.matchAll(/^.+$/gm)){
   const raw=match[0], line=raw.trim()
   if(/^(\x60{3}|~{3})/.test(line)){
    if(!fence)fence=line[0]
    else if(line[0]===fence)fence=""
    continue
   }
   if(!fence&&isHeading(raw)){
    result.push({start:match.index,raw,title:line.replace(/^#{1,3}\s+/,"")})
   }
  }
  if(result.length&&result[0].start>0)result.unshift({start:0,raw:"",title:"卷首"})
  for(const [i,p] of result.entries()){
   p.end=result[i+1]?.start??source.length
   p.from=p.start+p.raw.length
   if(p.raw&&source[p.from]==="\n")p.from++
   const block=source.slice(p.from,p.end)
   p.text=i===result.length-1?block:block.replace(/\n+$/,"")
  }
  return result
 }
 function full(){
  if(active<0)return body.value
  const p=parts[active]
  if(p.text===body.value)return cached
  const prefix=cached.slice(0,p.from)
  const tail=cached.slice(p.from+p.text.length)
  const headGap=prefix&&!prefix.endsWith("\n")&&body.value?"\n":""
  const endGap=tail&&!tail.startsWith("\n")&&body.value&&!body.value.endsWith("\n")?"\n":""
  return prefix+headGap+body.value+endGap+tail
 }
 function refresh(){
  clearTimeout(timer)
  const source=full()
  if(source!==cached){
   cached=source
   parts=parse(source)
   if(active>=parts.length)active=-1
  }
 }
 function current(){
  if(active>=0)return active
  refresh()
  return parts.findLastIndex(p=>p.start<=body.selectionStart)
 }
 function chapter(){
  if(active>=0)return (parts[active].raw+"\n"+body.value).trim()
  const p=parts[current()]
  return p?cached.slice(p.start,p.end):""
 }
 function draw(){
  clearTimeout(timer)
  if(active<0)refresh()
  const term=search.value.trim().toLowerCase()
  $("#chapterMove").disabled=parts.filter(p=>p.raw).length<2
  const nodes=document.createDocumentFragment()
  function entry(i,title,content){
   const b=document.createElement("button")
   b.type="button"
   const text=document.createElement("span"),count=document.createElement("small")
   text.textContent=title
   count.textContent=content.length.toLocaleString()+" 字"
   b.title=title
   b.dataset.chapter=i
   b.setAttribute("aria-current",String(i===active))
   b.append(text,count)
   if(parts[i]?.raw){
    b.draggable=true
    b.title=title+" · 拖到目标位置，整章移动并顺排章号"
   }
   b.onclick=()=>show(i,term)
   nodes.append(b)
  }
  entry(-1,"全文",full())
  let found=0
  parts.forEach((p,i)=>{
   const content=active===i?body.value:p.text
   if(term&&!p.title.toLowerCase().includes(term)&&!content.toLowerCase().includes(term))return
   entry(i,p.title,content)
   found++
  })
  if(!found){
   const hint=document.createElement("small")
   hint.textContent=term?"没有找到匹配章节":"独立一行的「第一章」「## 章名」会自动生成目录。也可把光标放在段落前，点击「分章」。"
   nodes.append(hint)
  }
  list.replaceChildren(nodes)
  label.toggleAttribute("data-empty",active<0)
  label.textContent=active<0?"全文 · "+parts.filter(p=>p.raw).length+" 章":parts[active].title
  label.title=label.textContent
  $("#chapterPrev").disabled=active<=0
  $("#chapterNext").disabled=active+1>=parts.length
  $("#chapterEdit").hidden=active<0
  $("#chapterFull").hidden=active<0
  $("#chapterSplit").disabled=!body.value
 }
 function display(index,term="",caret=0){
  active=parts[index]?index:-1
  body.value=active<0?cached:parts[active].text
  if(work)try{localStorage.setItem(key(),String(active))}catch{}
  draw()
  const pos=term?body.value.toLowerCase().indexOf(term):-1
  const start=pos<0?caret:pos
  body.focus({preventScroll:true})
  body.setSelectionRange(start,pos<0?caret:pos+term.length)
  body.scrollTop=0
  if(start>0){
   const mirror=body.cloneNode(false)
   mirror.removeAttribute("id")
   const styles=getComputedStyle(body)
   for(const prop of ["font","lineHeight","padding","letterSpacing","wordBreak","overflowWrap","whiteSpace"])mirror.style[prop]=styles[prop]
   Object.assign(mirror.style,{position:"fixed",visibility:"hidden",boxSizing:"border-box",border:"none",
    width:body.clientWidth+"px",height:"1px",minHeight:"0",overflow:"hidden"})
   mirror.value=body.value.slice(0,start)+"|"
   document.body.append(mirror)
   body.scrollTop=mirror.scrollHeight-body.clientHeight/2
   mirror.remove()
  }
  if(matchMedia("(max-width:960px)").matches)body.scrollIntoView({block:"center"})
  const selected=list.querySelector('[aria-current="true"]')
  if(selected){
   const delta=selected.getBoundingClientRect().top-list.getBoundingClientRect().top
   if(delta<0||delta+selected.offsetHeight>list.clientHeight)list.scrollTop+=delta
  }
  notify()
 }
 function show(index,term=""){
  if(body.disabled)return
  const anchor=active<0?0:parts[active].start
  const target=parts[index]?.start
  const change=full().length-cached.length
  const offset=active>=0&&index>active?change:0
  refresh()
  display(index<0?-1:parts.findIndex(p=>p.start===target+offset),term,index<0?anchor:0)
 }
 function load(id,source,keep){
  const previous=active, scroll=body.scrollTop, cursor=body.selectionStart
  work=id
  cached=source
  parts=parse(source)
  let index=-1
  if(keep)index=previous
  else if(id)try{index=Number(localStorage.getItem(key())??-1)}catch{}
  active=parts[index]?index:-1
  body.value=active<0?source:parts[active].text
  if(work)try{localStorage.setItem(key(),String(active))}catch{}
  if(!keep)search.value=""
  body.setSelectionRange(keep?cursor:0,keep?cursor:0)
  body.scrollTop=keep?scroll:0
  draw()
 }
 function edit(action){
  if(body.disabled)return
  const p=parts[active]
  const cursor=body.selectionStart
  const source=full()
  const offset=active<0?cursor:p.from+cursor+(cursor&&p.raw&&cached[p.from-1]!=="\n"?1:0)
  const index=parse(source).filter(c=>c.raw&&c.start<offset).length
  $("#chapterAction").textContent={add:"新建章节",split:"从光标处分章",rename:"修改章名"}[action]
  $("#chapterHelp").textContent={
   add:"在全书末尾添加章节。自定义标题会自动加上 ## 标记。",
   split:"光标后的文字将归入新章，后面已有章节保持独立。不会自动改后续章节编号。",
   rename:"只修改本章标题。可在全文视图中删除标题行以合并章节。"
  }[action]
  const number=action==="add"?parse(source).filter(c=>c.raw).length+1:index+1
  name.value=action==="rename"?p.title:"第"+number+"章 "
  name.setCustomValidity("")
  name.oninput=()=>name.setCustomValidity("")
  $("#chapterForm").onsubmit=e=>{
   e.preventDefault()
   const title=name.value.trim()
   if(!title){name.setCustomValidity("请输入章名");name.reportValidity();return}
   const raw=isHeading(title)?title:"## "+title
   let start
   if(action==="rename"){
    start=p.start
    cached=source.slice(0,start)+raw+(p.raw?"":"\n")+source.slice(start+p.raw.length)
   }else{
    const point=action==="add"?source.length:offset
    const left=source.slice(0,point)
    const pad=!left||left.endsWith("\n\n")?"":left.endsWith("\n")?"\n":"\n\n"
    start=left.length+pad.length
    cached=left+pad+raw+"\n"+source.slice(point)
   }
   parts=parse(cached)
   search.value=""
   modal.close()
   display(parts.findIndex(c=>c.start===start))
  }
  modal.showModal()
  name.focus()
  if(action==="rename")name.select()
  else name.setSelectionRange(name.value.length,name.value.length)
 }
 $("#chapterCancel").onclick=()=>modal.close()
 $("#chapterNew").onclick=()=>edit("add")
 $("#chapterEdit").onclick=()=>edit("rename")
 $("#chapterSplit").onclick=()=>edit("split")
 $("#chapterIndex").onclick=()=>{search.focus();search.select()}
 $("#chapterPrev").onclick=()=>show(active-1)
 $("#chapterNext").onclick=()=>show(active+1)
 $("#chapterFull").onclick=()=>show(-1)
 search.oninput=draw
 search.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();list.querySelector("button:nth-child(2)")?.click()}}
 function changed(){clearTimeout(timer);timer=setTimeout(draw,180)}
 draw()
 function outline(){
  const source=full()
  const ranges=parse(source)
  if(!ranges.length)ranges.push({start:0,end:source.length,title:source?"未分章正文":"空白正文"})
  return {source,ranges,active}
 }
 function insertion(position){
  const {source,ranges}=outline()
  const caret=active<0?body.selectionStart:parts[active].from+body.selectionStart+
    (body.selectionStart&&parts[active].raw&&cached[parts[active].from-1]!=="\n"?1:0)
  const atEnd=position==="全书末尾"||position==="下一章"
  const index=atEnd?ranges.length-1:Math.max(0,ranges.findLastIndex(p=>p.start<=caret))
  const p=ranges[index]
  const at=position==="光标"?caret:Math.max(p.from||0,source.slice(0,p.end).trimEnd().length)
  const number=ranges.slice(0,index+1).filter(r=>r.raw).length+1
  return {at,index,target:p.title,number,before:Array.from(source.slice(Math.max(0,at-4800),at)).slice(-2400).join(""),
    after:atEnd?"":Array.from(source.slice(at,at+1800)).slice(0,900).join("")}
 }
 function replaceDraft(source,index,offset){
  load(work,source,false)
  if(offset!==undefined){
   index=parts.findLastIndex(p=>p.start<offset)
   display(index,"",Math.max(0,offset-(parts[index]?.from||0)))
   return
  }
  display(index)
 }
 function enableOrdering(stage,locked){
  const dialog=$("#moveChapterDialog"),from=$("#moveFrom"),to=$("#moveTo")
  let book,drag=-1
  function commit(a,b,renumber){
   if(a===b||locked()||!book?.ranges[a]?.raw||!book.ranges[b]?.raw)return
   if(work!==book.wid||full()!==book.source)return toast("正文已变化，请重新移动章节",true)
   const move=chapterBridge.reorder(book,a,b,renumber)
   if(dialog.open)dialog.close()
   search.value=""
   stage(move.updated,move.index,undefined,"已移动章节")
  }
  function snapshot(){
   book={...outline(),wid:work}
   if(book.ranges.length!==parts.length||book.ranges.some((p,i)=>p.raw!==parts[i]?.raw)){
    toast("目录已更新，请切换到全文后重新移动",true)
    return false
   }
   return true
  }
  function clean(){
   list.querySelectorAll(".moveBefore,.moveAfter").forEach(el=>el.classList.remove("moveBefore","moveAfter"))
  }
  list.ondragstart=e=>{
   const b=e.target.closest("button[draggable=true]")
   if(!b||locked()||!snapshot()){e.preventDefault();return}
   drag=+b.dataset.chapter
   e.dataTransfer.effectAllowed="move"
   e.dataTransfer.setData("application/x-motai-chapter",String(drag))
  }
  list.ondragover=e=>{
   if(drag<0)return
   const b=e.target.closest("button[draggable=true]")
   clean()
   if(!b||+b.dataset.chapter===drag)return
   e.preventDefault()
   e.dataTransfer.dropEffect="move"
   b.classList.add(+b.dataset.chapter<drag?"moveBefore":"moveAfter")
   const rect=list.getBoundingClientRect()
   if(e.clientY<rect.top+18)list.scrollTop-=12
   if(e.clientY>rect.bottom-18)list.scrollTop+=12
  }
  list.ondragleave=e=>{if(!list.contains(e.relatedTarget))clean()}
  list.ondragend=()=>{drag=-1;clean()}
  list.ondrop=e=>{
   const b=e.target.closest("button[draggable=true]")
   if(!b||drag<0)return
   e.preventDefault()
   const i=drag
   drag=-1;clean()
   commit(i,+b.dataset.chapter,true)
  }
  function describe(){
   $("#applyMove").disabled=from.value===to.value
   $("#moveSummary").textContent="将「"+book.ranges[+from.value].title+"」移到第 "+(to.selectedIndex+1)+" 位。"
  }
  from.onchange=to.onchange=describe
  $("#chapterMove").onclick=()=>{
   if(locked()||!snapshot())return
   const options=book.ranges.flatMap((p,i)=>p.raw?[[String(i),p.title]]:[])
   const items=options.map(([id,title],i)=>[id,(i+1)+" · "+title])
   fillSelect(from,items);fillSelect(to,items)
   const i=active>=0?active:current()
   if(book.ranges[i]?.raw)from.value=to.value=String(i)
   $("#moveNumber").checked=true
   describe()
   dialog.showModal()
  }
  $("#applyMove").onclick=()=>commit(+from.value,+to.value,$("#moveNumber").checked)
  $("#closeMove").onclick=()=>dialog.close()
 }
 return {full,load,changed,chapter,parse,outline,replaceDraft,insertion,enableOrdering,position:()=>active,focused:()=>active>=0}
}
