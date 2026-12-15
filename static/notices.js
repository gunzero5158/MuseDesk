const noticeCenter=(()=>{
 const panel=$("#notices"),bell=$("#noticeBell"),count=$("#noticeCount"),list=$("#noticeList"),status=$("#noticeState")
 let saved=[],local=[],request=0
 const open=()=>panel.matches(":popover-open")
 function place(){
  const box=bell.getBoundingClientRect()
  const top=Math.max(8,Math.min(box.bottom+9,innerHeight/2))
  Object.assign(panel.style,{top:top+"px",right:Math.min(innerWidth-panel.offsetWidth-12,Math.max(12,innerWidth-box.right))+"px",maxHeight:(innerHeight-top-12)+"px"})
 }
 function draw(){
  const entries=[...local,...saved].sort((a,b)=>b.at-a.at).slice(0,30)
  const unread=entries.filter(e=>!e.seen).length
  count.hidden=!unread
  count.textContent=String(unread)
  bell.setAttribute("aria-label",unread?"消息中心，"+unread+" 条未读":"消息中心")
  list.replaceChildren()
  if(!entries.length)list.textContent="暂无消息"
  for(const item of entries){
   const card=document.createElement("article")
   card.innerHTML='<div><button type="button">清除</button><strong></strong></div><small></small><div></div><small></small>'
   card.querySelector("strong").textContent=(item.scene==="article"?"公众号":"小说")+" · "+item.operation
   card.querySelector("small").textContent=item.title||"新对话"
   card.children[2].textContent=item.detail
   card.lastChild.textContent=new Date(item.at*1000).toLocaleString()+(item.operation==="部分版本失败"?"":" · "+item.model)
   card.querySelector("button").onclick=async()=>{
    try{
     if(item.id)await api("/api/notices/"+item.id,{method:"DELETE"})
     local=local.filter(e=>e!==item)
     saved=saved.filter(e=>e.id!==item.id)
     draw()
    }catch{status.textContent="清除失败，请稍后重试"}
   }
   list.append(card)
  }
 }
 const questions=new Map()
 let readThrough=0
 function markRead(){
  local.forEach(e=>e.seen=true)
  if(saved.some(e=>!e.seen)){
   const through=saved[0].id
   readThrough=Math.max(readThrough,through)
   saved.forEach(e=>e.seen=true)
   api("/api/notices/read?through="+through,{method:"POST"}).catch(()=>{
    readThrough=0
    status.textContent="已读状态未同步"
   })
  }
 }
 async function refresh(){
  const seq=++request
  try{
   const rows=await api("/api/notices")
   if(seq!==request)return
   saved=rows
   saved.forEach(e=>{if(e.id<=readThrough)e.seen=true})
   local=local.filter(e=>{
    const match=rows.find(r=>r.cid===e.cid&&Math.abs(r.at-e.at)<15&&
      (r.detail===e.detail||r.detail.endsWith("模型需要补充说明")&&e.detail.startsWith(r.detail.split("模型需要补充说明")[0])))
    if(match&&match.detail!==e.detail)questions.set(match.id,e.detail)
    return !match
   })
   for(const row of saved)if(questions.has(row.id))row.detail=questions.get(row.id)
   status.textContent=""
  }catch{status.textContent="暂时无法同步历史消息"}
  if(open())markRead()
  draw()
 }
 bell.addEventListener("click",()=>{if(!open()){markRead();draw()}})
 panel.ontoggle=()=>{if(open()){place();markRead();draw();refresh()}}
 window.addEventListener("resize",()=>{if(open())place()})
 function report(item){
  local.unshift({...item,at:Date.now()/1000})
  local.length=Math.min(local.length,30)
  draw()
  refresh()
 }
 return {refresh,report}
})()
