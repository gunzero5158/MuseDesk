// Show changes by paragraph. Match equal lines in order, including repeated lines.
function compareProse(before,after){
 const left=before.split("\n"),right=after.split("\n"),positions=new Map(),common=new Set()
 right.forEach((line,i)=>{
  if(!line.trim())return
  if(!positions.has(line))positions.set(line,[])
  positions.get(line).push(i)
 })
 const same=new Set()
 let next=0
 left.forEach((line,i)=>{
  const queue=positions.get(line)
  if(!queue)return
  let lo=0,hi=queue.length
  while(lo<hi){
   const mid=(lo+hi)>>1
   if(queue[mid]<next)lo=mid+1
   else hi=mid
  }
  if(lo===queue.length)return
  same.add(i);common.add(queue[lo]);next=queue[lo]+1
 })
 function paint(el,lines,matched){
  const nodes=document.createDocumentFragment()
  let start=0
  for(let i=1;i<=lines.length;i++){
   if(i<lines.length&&matched.has(i)===matched.has(start))continue
   const span=document.createElement("span")
   span.textContent=lines.slice(start,i).join("\n")+(i<lines.length?"\n":"")
   if(!matched.has(start)&&span.textContent.trim())span.className="changed"
   nodes.append(span)
   start=i
  }
  el.replaceChildren(nodes)
  el.scrollTop=0
 }
 paint($("#historyBefore"),left,same)
 paint($("#historyAfter"),right,common)
}

function manuscriptHistory(chapters,organize,state){
 const button=document.createElement("button")
 button.id="openHistory"
 button.textContent="入稿历史"
 $("#blank").before(button)
 const dialog=$("#historyDialog"),empty=$("#historyEmpty"),detail=$("#historyDetail")
 const first=$("#historyStart"),last=$("#historyEnd"),name=$("#historyName"),apply=$("#historyApply")
 const list=$("#historyItems"),filter=$("#historyFilter"),hint=$("#historyHint")
 const modes=Array.from(dialog.querySelectorAll("[data-write]"))
 const date=t=>new Date(t*1000).toLocaleString(document.documentElement.lang,{hour12:false})
 const heading=text=>text.split("\n",1)[0].replace(/^#+\s*/,"").trim()
 const prose=text=>text.slice(text.indexOf("\n")+1).trim()
 let saved="",book,records,current,version=false,action="replace",preview,request=0
 const adding=item=>item.placement==="add"||item.placement==="insert"
 function status(item,source){
  if(adding(item)){
   const parts=chapters.parse(novelText(item.content))
   const present=value=>parts.length===item.chapters&&parts.every(p=>value.includes(p.text.trim()))
   return !present(source)?"待入稿":present(saved)?"已保存":"已入稿未保存"
  }
  const text=novelText(prose(item.content))
  const raw=prose(item.content)
  if(!text||(!source.includes(text)&&!source.includes(raw)))return "待入稿"
  return saved.includes(text)||saved.includes(raw)?"已保存":"已入稿未保存"
 }
 function sync(messages){
  button.disabled=state().locked
  const badges=$("#dialogue").querySelectorAll("[data-history-turn]")
  if(!badges.length)return
  const source=chapters.full()
  for(const badge of badges){
   const item=messages.find(m=>m.role==="assistant"&&m.turn===badge.dataset.historyTurn)
   if(!item)continue
   badge.textContent=status(item,source)
   if(item.bridge){
    const proposal=chapterBridge.project({...chapters.outline(),wid:state().wid},item)
    const insert=badge.parentElement.querySelector(".confirmBridge")
    insert.disabled=!!proposal.error||state().locked
    badge.parentElement.querySelector(".bridgeNote").textContent=proposal.error||proposal.shift+"，仅改章号"
   }
  }
 }
 function actions(el,item){
  const bar=document.createElement("div")
  bar.className="draftActions"
  const badge=document.createElement("small")
  badge.dataset.historyTurn=item.turn
  badge.title="按当前正文是否包含完整整理稿判断"
  bar.append(badge)
  if(adding(item)){
   const view=document.createElement("button")
   view.textContent=item.placement==="add"?"预览书末新增":"预览插入并顺延"
   view.onclick=()=>open(item.turn)
   bar.append(view)
   el.append(bar)
   return
  }
  if(item.bridge){
   const note=document.createElement("small"),insert=document.createElement("button"),view=document.createElement("button")
   note.className="bridgeNote"
   insert.className="confirmBridge"
   insert.textContent="确认插入并顺延"
   insert.onclick=()=>{
    if(state().locked)return
    const plan=chapterBridge.project({...chapters.outline(),wid:state().wid},item)
    if(plan.error)return sync([item])
    organize.stage(plan.updated,plan.index,undefined,"已插入新章")
   }
   view.textContent="预览目录"
   view.onclick=()=>open(item.turn)
   bar.append(note,view,insert)
   el.append(bar)
   return
  }
  for(const [label,mode] of [["查看差异","replace"],["替换原章节","replace"],["追加到章末","append"],["插入为新章","insert"]]){
   const b=document.createElement("button")
   b.textContent=label
   b.onclick=()=>open(item.turn,mode)
   bar.append(b)
  }
  el.append(bar)
 }
 function message(text){
  current=preview=null
  empty.hidden=false;detail.hidden=true
  empty.textContent=text
 }
 async function open(turn,mode="replace"){
  if(state().locked)return
  const seq=++request
  book={...chapters.outline(),wid:state().wid}
  $("#historyWork").textContent=state().title||"新草稿"
  filter.value=""
  list.replaceChildren()
  message("正在读取历史…")
  dialog.showModal()
  try{
   const data=await api("/api/organize/history?work="+encodeURIComponent(book.wid))
   if(seq!==request||!dialog.open)return
   records=data
   records.versions.unshift({content:saved,chars:saved.length,current:true})
   if(!book.wid)records.versions=[]
   show(false,turn,mode)
  }catch(e){message(e.message)}
 }
 function show(isVersion,turn,mode){
  if(!records)return
  version=isVersion
  filter.hidden=version
  $("#historyDrafts").setAttribute("aria-pressed",String(!version))
  $("#historyVersions").setAttribute("aria-pressed",String(version))
  const term=filter.value.trim().toLowerCase()
  const rows=version?records.versions:records.drafts.filter(r=>[r.title,r.target,r.content].some(v=>v.toLowerCase().includes(term)))
  list.replaceChildren()
  message(version?"保存作品后可查看正文版本。":term?"没有匹配的整理稿。":"本书和未归档的小说对话中还没有整理稿。")
  for(const item of rows){
   const b=document.createElement("button")
   b.innerHTML="<b></b><small></small><small></small>"
   b.firstChild.textContent=version?(item.current?"当前保存版":"历史版本"):heading(item.content)
   b.children[1].textContent=version?(item.current?"服务器正文":date(item.archived)+" 更新前"):(item.created?date(item.created):"旧记录")+" · "+(item.work?"本书":"未归档")
   b.lastChild.textContent=version?item.chars+" 字":item.chapters+" 章 · "+item.content.length+" 字 · "+status(item,book.source)
   b.onclick=()=>select(item,b)
   list.append(b)
  }
  const index=turn?rows.findIndex(item=>item.turn===turn):0
  if(index<0)return message("当前作品找不到这篇整理稿，请检查所属作品或原对话。")
  if(rows.length)select(rows[index],list.children[index],mode)
 }
 async function select(item,b,mode="replace"){
  const seq=++request
  for(const node of list.children)node.setAttribute("aria-current",String(node===b))
  b.scrollIntoView({block:"nearest"})
  if(version&&item.content===undefined){
   message("正在读取正文…")
   try{
    const data=await api("/api/manuscripts/"+book.wid+"/versions/"+item.id)
    if(seq!==request||!dialog.open)return
    item.content=data.text
   }catch(e){if(seq===request)message(e.message);return}
  }
  current=item
  action=mode
  detail.hidden=false;empty.hidden=true
  $("#historyActions").hidden=version||!!item.bridge||adding(item)
  $("#historyMeta").textContent=version?"仅恢复全书正文，标题和设定保持不变。":"来源 · "+item.title+"　/　"+item.model+"　/　原目标 · "+item.target
  if(!version){
   const options=book.ranges.map((p,i)=>[String(i),p.title])
   fillSelect(first,options);fillSelect(last,options)
   const match=book.ranges.findIndex(p=>p.title===item.target)
   const start=match>=0?match:Math.max(0,book.active)
   first.selectedIndex=last.selectedIndex=start
   if(item.first>0&&item.last>=item.first&&item.last<=book.ranges.length){
    const a=book.ranges[item.first-1],b=book.ranges[item.last-1]
    if(item.target===(a===b?a.title:a.title+" 至 "+b.title)){
     first.selectedIndex=item.first-1;last.selectedIndex=item.last-1
    }
   }
   const h=heading(item.content)
   name.value=book.ranges.some(p=>p.title===h)?h.slice(0,135)+"（续）":h.slice(0,140)
  }
  update()
 }
 function update(){
  if(!current)return
  const {source,ranges}=book
  if(adding(current)){
   const add=current.placement==="add"
   preview=chapterBridge.newChapters(book,current,chapters.parse)
   $("#beforeCount").textContent=add?"当前书末":"原章节"
   $("#afterCount").textContent=add?"书末新增":"插入后目录及新章"
   $("#historyBefore").textContent=preview.old||ranges.at(-1).title
   $("#historyAfter").textContent=preview.content&&!add?preview.titles+"\n\n"+preview.content:preview.content||current.content
   hint.textContent=preview.error||preview.shift+"。原章正文不变，写入后请手动保存。"
   apply.textContent=add?"确认追加至书末":"确认插入并顺延"
   apply.disabled=!!preview.error
   return
  }
  if(current.bridge){
   preview=chapterBridge.project(book,current)
   $("#beforeCount").textContent="当前目录"
   $("#afterCount").textContent="插入后目录"
   $("#historyBefore").textContent=preview.old||"当前目录无法应用本次顺延"
   $("#historyAfter").textContent=preview.titles||heading(current.content)
   const sample=document.createElement("p")
   sample.textContent="新章正文\n\n"+prose(current.content)
   $("#historyAfter").append(sample)
   hint.textContent=preview.error||preview.shift+"。原章正文不变，写入后请手动保存。"
   apply.textContent="确认插入并顺延"
   apply.disabled=!!preview.error
   return
  }
  const replace=action==="replace",insert=action==="insert"
  for(const b of modes)b.setAttribute("aria-pressed",String(b.dataset.write===action))
  last.hidden=$("#historyTo").hidden=!replace
  name.hidden=!insert
  $("#historyWhere").textContent=insert?"插在此章后":replace?"替换范围":"追加至"
  const nextChapter=!version&&action==="append"&&current.chapters===1?chapterBridge.latest(book,current):null
  first.disabled=!!nextChapter?.updated
  if(first.disabled){
   first.selectedIndex=ranges.length-1
   preview={...nextChapter,index:-1}
   $("#historyWhere").textContent="书末新章"
   $("#beforeCount").textContent="当前末章"
   $("#afterCount").textContent="将新增 · "+nextChapter.title
   $("#historyBefore").textContent=source.slice(ranges.at(-1).start)
   $("#historyAfter").textContent=nextChapter.content
   hint.textContent="已识别下一章，将保留现有章节并在书末新建。"
   apply.textContent="新建并写入草稿"
   apply.disabled=false
   return
  }
  const a=ranges[first.selectedIndex],z=replace?ranges[last.selectedIndex]:a
  const start=version?0:a.start,end=version?source.length:z.end
  const before=source.slice(start,end)
  let next=version?current.content:novelText(current.content),offset
  const title=name.value.trim().replace(/^#+\s*/,"")
  if(!version&&!replace){
   const prefix=before.trimEnd() ? before.trimEnd()+(insert?"\n\n":"\n"):""
   const text=(insert?"## "+title+"\n":"")+novelText(prose(current.content))
   next=prefix+text
   offset=start+prefix.length+(insert?title.length+4:0)+1
  }
  const tail=source.slice(end)
  const updated=source.slice(0,start)+next+(tail?"\n\n":"")+tail
  preview={updated,index:version?-1:first.selectedIndex,offset}
  $("#beforeCount").textContent="当前正文 · "+before.trimEnd().length+" 字"
  $("#afterCount").textContent="写入后 · "+next.trimEnd().length+" 字"
  compareProse(before.trimEnd(),next.trimEnd())
  const invalid=!version&&insert&&(!title||ranges.some(p=>p.title===title))
  const unchanged=before.trimEnd()===next.trimEnd()
  hint.textContent=invalid?"请填写不重复的新章名":unchanged?"正文与此版本一致":"红色为移除的段落，绿色为新增的段落。写入后可撤销，需手动保存。"
  apply.textContent=version?"恢复到草稿":"写入草稿"
  apply.disabled=invalid||unchanged
 }
 apply.onclick=()=>{
  if(!preview||!current||state().locked)return
  if(book.wid!==state().wid||book.source!==chapters.full()){
   hint.textContent="正文已变化，请重新打开历史核对。"
   apply.disabled=true
   return
  }
  if(adding(current)){
   if(preview.error)return
   dialog.close()
   organize.stage(preview.updated,preview.index,preview.offset,preview.shift)
   return
  }
  if(current.bridge){
   dialog.close()
   organize.stage(preview.updated,preview.index,undefined,"已插入新章")
   return
  }
  if(!version&&action!=="replace"&&book.source.includes(novelText(prose(current.content)))&&!ui.confirm("当前正文已包含这篇整理稿，仍要重复写入吗？"))return
  if(version&&!ui.confirm("用所选版本替换全书草稿？保存前可撤销。"))return
  if(!version&&action==="replace"&&current.content.length<(book.ranges[last.selectedIndex].end-book.ranges[first.selectedIndex].start)*0.55&&!ui.confirm("整理稿比所选范围短了近一半或更多，确定替换草稿？"))return
  const {updated,index,offset}=preview
  dialog.close()
  organize.stage(updated,index,offset,version?"已恢复正文":action==="insert"?"已插入新章":action==="append"?"已追加":"已替换")
 }
 first.onchange=()=>{if(first.selectedIndex>last.selectedIndex)last.selectedIndex=first.selectedIndex;update()}
 last.onchange=()=>{if(first.selectedIndex>last.selectedIndex)first.selectedIndex=last.selectedIndex;update()}
 for(const b of modes)b.onclick=()=>{action=b.dataset.write;update()}
 name.oninput=update
 $("#historyClose").onclick=()=>dialog.close()
 dialog.onclose=()=>{request++;records=book=current=preview=null;list.replaceChildren();$("#historyAfter").replaceChildren();$("#historyBefore").replaceChildren()}
 $("#historyDrafts").onclick=()=>show(false)
 $("#historyVersions").onclick=()=>show(true)
 filter.oninput=()=>show(false)
 button.onclick=()=>open()
 return {actions,sync,saved:text=>{saved=text}}
}
