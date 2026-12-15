// Reference a chapter by its position and title. Never silently substitute another chapter.
function chapterReferences(chapters,mode,sync){
 const dialog=$("#refDialog"),pick=$("#pickRefs"),list=$("#refList")
 const query=$("#refQuery"),apply=$("#refApply"),summary=$("#refSummary")
 let selected=[],previous=mode.value,entries=[],candidate=new Set()
 function read(){
  if(!selected.length)return ""
  const {source,ranges}=chapters.outline()
  if(selected.some(([i,title])=>ranges[i]?.title!==title))return ""
  return selected.map(([i])=>source.slice(ranges[i].start,ranges[i].end).trimEnd()).join("\n\n")
 }
 function update(){
  const chosen=entries.filter(e=>candidate.has(e.index))
  const count=chosen.reduce((n,e)=>n+e.size,0)+Math.max(0,chosen.length-1)*2
  summary.textContent="已选 "+chosen.length+" 章 · 正文 "+count.toLocaleString()+" 字"
  apply.disabled=!chosen.length
 }
 function draw(){
  list.replaceChildren()
  const keyword=query.value.trim().toLowerCase()
  for(const e of entries){
   if(keyword&&!e.text.toLowerCase().includes(keyword)&&!e.title.toLowerCase().includes(keyword))continue
   const row=document.createElement("label"),box=document.createElement("input")
   box.type="checkbox"
   box.checked=candidate.has(e.index)
   box.onchange=()=>{
    if(box.checked)candidate.add(e.index)
    else candidate.delete(e.index)
    update()
   }
   const size=document.createElement("small")
   size.textContent=e.size.toLocaleString()+" 字"
   row.append(box,document.createTextNode(e.title),size)
   list.append(row)
  }
  if(!list.childElementCount)list.textContent=entries.length?"没有匹配章节":"请先在右侧正文中新建章节，或用「第一章」「## 章名」等独立标题分章。"
  update()
 }
 function open(){
  const {source,ranges}=chapters.outline()
  entries=ranges.filter(p=>p.raw!==undefined).map((p,index)=>{
   const text=source.slice(p.start,p.end).trimEnd()
   return {title:p.title,index,text,size:Array.from(text).length}
  })
  candidate=new Set(selected.filter(([i,t])=>entries[i]?.title===t).map(([i])=>i))
  query.value=""
  draw()
  dialog.showModal()
 }
 query.oninput=draw
 $("#refClear").onclick=()=>{candidate.clear();draw()}
 $("#refCancel").onclick=()=>dialog.close()
 dialog.onclose=()=>{entries=[];list.replaceChildren();mode.value=previous;sync()}
 apply.onclick=()=>{
  selected=entries.filter(e=>candidate.has(e.index)).map(e=>[e.index,e.title])
  previous="selection"
  dialog.close()
 }
 pick.onclick=open
 mode.onchange=()=>{
  if(mode.value==="selection")return open()
  previous=mode.value
  sync()
 }
 return {
  open,read,
  restore(items){selected=items;previous=mode.value},
  data:()=>mode.value==="selection"?selected:[],
  display(body,locked){
   pick.hidden=mode.value!=="selection"
   pick.disabled=locked
   if(pick.hidden){if(!dialog.open)previous=mode.value;return ""}
   pick.textContent=body?"已选 "+selected.length+" 章":"重选章节"
   const titles=selected.map(([,t])=>t).join("、")
   pick.title=titles
   return titles.length>50?titles.slice(0,50)+"…":titles
  }
 }
}
