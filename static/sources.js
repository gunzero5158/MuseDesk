function createSourcePicker(state,refresh){
 const dialog=$("#sourcePicker"), list=$("#sourceRows"), search=$("#sourceSearch"), filter=$("#sourceFilter")
 const stats=$("#sourceStats"), confirm=$("#sourceConfirm")
 let chosen=[], draft, rows, session=0
 const selected=s=>s.items.filter(m=>m.index>=s.first&&m.index<=s.last)
 function totals(items){
  const messages=items.flatMap(selected)
  return {
   count:messages.length,
   attachments:messages.reduce((n,m)=>n+m.files.length,0),
   chars:messages.reduce((n,m)=>n+m.chars,0)
  }
 }
 function updateStats(){
  const ready=[...draft.values()].filter(s=>s.items)
  const {count,attachments,chars}=totals(ready)
  confirm.disabled=ready.length!==draft.size
  stats.textContent=confirm.disabled?"正在读取消息…":
   "已选 "+ready.length+" 个对话 · "+count+" 条消息 · "+attachments+" 个附件 · 约 "+chars.toLocaleString()+" 字"
 }
 function ranges(box,source){
  const range=document.createElement("div")
  range.className="sourceRange"
  const options=source.items.map(m=>[String(m.index), (m.index+1)+" · "+(m.role==="user"?"我":"AI")+" · "+(m.files.length?"📎 "+m.files.join("、")+" ":"")+m.preview])
  const a=document.createElement("select"), b=document.createElement("select")
  for(const select of [a,b]){
   select.setAttribute("aria-label",select===a?"素材起始消息":"素材结束消息")
   fillSelect(select,options)
  }
  a.value=source.first
  b.value=source.last
  const preview=document.createElement("small")
  function update(){
   source.first=+a.value
   source.last=+b.value
   const {count,attachments,chars}=totals([source])
   preview.textContent=count+" 条 · "+attachments+" 个附件 · 约 "+chars.toLocaleString()+" 字"
   updateStats()
  }
  a.onchange=()=>{if(+b.value<+a.value)b.value=a.value;update()}
  b.onchange=()=>{if(+a.value>+b.value)a.value=b.value;update()}
  range.append(a,"至",b)
  box.append(range,preview)
  update()
 }
 function draw(){
  const q=search.value.trim().toLowerCase()
  const {wid,cid}=state()
  list.replaceChildren()
  for(const row of rows){
   if(row.id===cid)continue
   const picked=draft.get(row.id)
   if(filter.value==="picked"&&!picked)continue
   if(filter.value==="local"&&row.work&&row.work!==wid&&!picked)continue
   const book=row.work?row.book||"其他小说":"未归档"
   if(!(row.title+" "+book).toLowerCase().includes(q))continue
   const box=document.createElement("div"), label=document.createElement("label")
   const check=document.createElement("input"), detail=document.createElement("small")
   check.type="checkbox"
   check.checked=!!picked
   detail.textContent=book+" · "+new Date(row.updated*1000).toLocaleString()
   label.append(check,row.title)
   box.append(label,detail)
   if(picked?.items)ranges(box,picked)
   if(picked&&!picked.items)detail.textContent="读取中…"
   check.onchange=async()=>{
    const token=session
    if(check.checked){
     const item={chat:row.id,title:row.title}
     draft.set(row.id,item)
     updateStats()
     try{
      const data=await api("/api/organize/sources/"+row.id)
      if(token!==session||draft.get(row.id)!==item)return
      if(!data.items.length)throw Error("此对话没有可用消息")
      Object.assign(item,data,{first:data.items[0].index,last:data.items.at(-1).index})
     }catch(e){
      if(token!==session||draft.get(row.id)!==item)return
      draft.delete(row.id)
      draw()
      stats.textContent=e.message
      return
     }
    }else draft.delete(row.id)
    draw()
   }
   list.append(box)
  }
  if(!list.childElementCount)list.textContent="没有匹配的其他对话"
  updateStats()
 }
 $("#pickSources").onclick=async()=>{
  const token=++session
  draft=new Map(chosen.map(s=>[s.chat,{...s}]))
  search.value=""
  filter.value="local"
  rows=[]
  list.textContent="正在读取对话…"
  stats.textContent=""
  confirm.disabled=true
  dialog.showModal()
  try{
   const chats=await api("/api/chats?scene=text")
   if(token!==session)return
   rows=chats
   for(const s of chosen){
    if(!rows.some(r=>r.id===s.chat))rows.push({id:s.chat,title:"已失效 · "+s.title,updated:Date.now()/1000})
   }
   draw()
  }catch(e){list.textContent=e.message}
 }
 search.oninput=filter.onchange=draw
 dialog.onclose=()=>{session++;list.replaceChildren()}
 $("#sourceCancel").onclick=()=>dialog.close()
 confirm.onclick=()=>{
  chosen=[...draft.values()]
  dialog.close()
  refresh()
 }
 function summary(){
  const out=$("#sourceSummary")
  out.hidden=!chosen.length
  out.replaceChildren(...chosen.map((s,i)=>{
   const button=document.createElement("button")
   button.textContent=(i+1)+". "+s.title+" · "+(s.first+1)+"–"+(s.last+1)+" ×"
   button.title="移除此来源"
   button.onclick=()=>{chosen=chosen.filter(c=>c!==s);refresh()}
   return button
  }))
  $("#pickSources").textContent=chosen.length?"已选 "+chosen.length+" 个其他对话":"＋ 添加其他对话"
  return totals(chosen)
 }
 return {summary,get:()=>chosen,set:items=>{chosen=items}}
}
