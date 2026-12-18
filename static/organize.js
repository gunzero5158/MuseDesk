function organizeTool(chapters,input,state){
 const fragment=$("#organizeTools").content.cloneNode(true)
 $("#pickText").after(fragment.querySelector("#writingModes"))
 input.before(fragment.querySelector("#organizePanel"))
 $("#manuscript").before(fragment.querySelector("#organizeResult"))
 const toggle=$("#organizeToggle"), panel=$("#organizePanel"), result=$("#organizeResult")
 const from=$("#fromPart"), to=$("#toPart"), first=$("#fromChat"), last=$("#toChat")
 const placeholder=input.placeholder
 const before=$("#insertBefore"),auto=$("#autoDraft")
 let placement="add"
 const examples={
  add:"把所选对话和附件中的小说片段整理为新章节，去重并理顺情节，保留原文细节。",
  update:"把附件、对话片段和所选正文合并，保留原有细节，去重并理顺前后逻辑。",
  insert:"将所选对话和附件整理为要插入的新章节，保留细节，只输出新章。"
 }
 const defaultPrompt=()=>continuing?"接续当前故事。":examples[placement]
 function choose(value,checked=value==="add"){
  placement=value
  auto.checked=checked
  $("#placements").hidden=continuing
  $("#insertRow").hidden=continuing||value!=="insert"
  $("#rangeLabel").parentElement.hidden=continuing||value!=="update"
  for(const b of $("#placements").children)b.setAttribute("aria-pressed",String(b.dataset.place===value))
  input.placeholder=continuing?"写下剧情方向、必须保留的细节，或留空自由续写…":"可留空 · "+defaultPrompt()
 }
 for(const b of $("#placements").children)b.onclick=()=>{
  if(placement===b.dataset.place)return
  const example=input.value===defaultPrompt()
  choose(b.dataset.place)
  if(example)input.value=defaultPrompt()
  refresh()
 }
 before.onchange=auto.onchange=refresh
 let outline, sourceMessages, previous=null, continuing=false
 const next=$("#continueToggle"), countInput=$("#continueCount"), direct=$("#continueDirect")
 const at=$("#continueAt"), length=$("#continueLength"), style=$("#continueStyle")
 const plans=new Map()
 function models(){
  const area=$("#moreModels")
  const old=Array.from(area.children,s=>s.value)
  area.replaceChildren()
  for(let i=1;i<+countInput.value;i++){
   const select=document.createElement("select")
   select.setAttribute("aria-label","版本 "+(i+1)+" 模型")
   const options=Array.from(state().writer.options,o=>[o.value,o.textContent]).filter(o=>o[0])
   fillSelect(select,[["","版本 "+(i+1)+" · 同当前模型"],...options])
   if(old[i-1])select.value=old[i-1]
   area.append(select)
  }
  direct.disabled=+countInput.value>1
  if(direct.disabled)direct.checked=false
 }
 countInput.onchange=()=>{models();refresh()}
 const scope=$("#continueScope"),refButton=$("#pickContinueRefs")
 let chapterRefs=[],activeScope="recent"
 function pickChapters(){
  // Keep the last confirmed scope until the reader commits their selection.
  scope.value=activeScope
  state().references.choose(chapterRefs,items=>{
   chapterRefs=items
   scope.value="selection"
   refresh()
  })
 }
 refButton.onclick=pickChapters
 function reference(){
  if(scope.value==="selection"){
   return {...state().material("notes"),mode:"selection",body:state().references.read(chapterRefs,outline)}
  }
  if(scope.value==="custom"||scope.value==="latest"){
   const {source,ranges}=outline
   const start=scope.value==="latest"?ranges.at(-1):ranges[+from.value]
   const end=scope.value==="latest"?ranges.at(-1):ranges[+to.value]
   return {...state().material("notes"),mode:scope.value==="latest"?"latest":"selection",body:source.slice(start.start,end.end)}
  }
  return state().material(scope.value)
 }
 function insertion(novel){
  const point=chapters.insertion(at.value)
  if((at.value==="全书末尾"||at.value==="下一章")&&["recent","full","latest"].includes(novel.mode)){
   point.before=Array.from(novel.body.trimEnd().slice(-4800)).slice(-2400).join("")
  }
  return point
 }
 scope.onchange=()=>{
  if(scope.value==="selection")return pickChapters()
  if(scope.value==="recent"||scope.value==="latest")at.value="全书末尾"
  if(scope.value==="chapter")at.value="章末"
  refresh()
 }
 at.onchange=()=>{
  if(["光标","章末"].includes(at.value)&&["recent","latest"].includes(scope.value))scope.value="chapter"
  if(["下一章","全书末尾"].includes(at.value)&&scope.value==="chapter")scope.value="recent"
  refresh()
 }
 const include=$("#includeCurrent"), picker=createSourcePicker(state,refresh)
 include.onchange=refresh
 function close(){
  continuing=false
  next.setAttribute("aria-pressed","false")
  panel.hidden=true
  toggle.setAttribute("aria-pressed","false")
  input.placeholder=placeholder
  $("#writing .novelBar").hidden=false
  $("#novelHint").hidden=$("#novelMode").value==="off"
  if(!$("#send").disabled&&$("#writer").value)$("#send").textContent="发送"
  outline=sourceMessages=null
  picker.set([])
  include.checked=true
 }
 function refresh(){
  const {messages,files}=state()
  if(messages!==sourceMessages){
   sourceMessages=messages
   const options=messages.flatMap((m,i)=>m.excluded?[]:[[String(i),(i+1)+" · "+(m.role==="user"?"我":"AI")+" · "+m.content.slice(0,22)]])
   fillSelect(first,options.length?options:[["0","无可用消息"]])
   fillSelect(last,options.length?options:[["-1","无可用消息"]])
   last.selectedIndex=last.options.length-1
  }
  const source=chapters.full()
  if(!outline||outline.source!==source||outline.active!==chapters.position()){
   const old=outline
   outline=chapters.outline()
   const items=outline.ranges.map((p,i)=>[String(i),p.title])
   fillSelect(from,items,!!old)
   fillSelect(to,items,!!old)
   const positions=items.filter(([i])=>outline.ranges[i].raw)
   fillSelect(before,positions.length?positions:[["","暂无章节"]],!!old)
   if(!old&&outline.ranges[outline.active]?.raw)before.value=String(outline.active)
   if(!old||old.active!==outline.active||old.ranges.length!==items.length){
    from.selectedIndex=Math.max(0,outline.active)
    to.selectedIndex=outline.active<0?items.length-1:outline.active
   }
  }
  $("#currentRange").hidden=!include.checked
  const selected=include.checked?messages.slice(+first.value,+last.value+1).filter(m=>!m.excluded):[]
  const extra=picker.summary()
  const count=selected.reduce((n,m)=>n+(m.attachments||[]).length,files.length)
  const length=placement==="update"?outline.ranges[+to.value].end-outline.ranges[+from.value].start:0
  const total=extra.chars+length+selected.reduce((n,m)=>n+m.content.length+(m.attachments||[]).reduce((x,f)=>x+f.text.length,0),0)+files.reduce((n,f)=>n+f.text.length,0)
  const model=state().writer.selectedOptions[0]?.textContent||"当前模型"
  if(!continuing){
   const slot=placement==="update"?null:chapterBridge.destination(outline,placement,before.value)
   $("#draftAction").textContent=slot?.error?"请先核对入稿位置":placement==="add"?"整理后自动追加到书末草稿（从"+slot.label+"开始）":placement==="insert"?"整理后自动插入草稿并顺延章号":"整理完成后直接替换所选草稿"
   auto.disabled=!!slot?.error
   $("#organizeInfo").textContent=slot?.error||((selected.length+extra.count)+" 条消息 · "+(count+extra.attachments)+" 个附件 · 设定"+(slot?"（不读取已有正文）":"及所选正文")+" · "+model+" · "+(auto.checked?"写入后可撤销，需手动保存。":"先预览，确认后再写入草稿。")+(total>12000?"长稿按段落编号编排。":""))
  }else{
   activeScope=scope.value
   const novel=reference(),pos=insertion(novel)
   $("#continueRefs").hidden=scope.value!=="selection"
   if(scope.value==="selection"){
    $("#continueTitles").textContent=chapterRefs.map(([,title])=>title).join("、")
    refButton.textContent=novel.body?"已选 "+chapterRefs.length+" 章":"重选章节"
   }
   $("#rangeLabel").parentElement.hidden=scope.value!=="custom"
   $("#anchorTitle").textContent="从「"+pos.target+"」"+(at.value==="光标"?"光标处":at.value==="下一章"?"之后新建一章":"末尾")+"续写"
   const tail=Array.from(pos.before.trimEnd()).slice(-70).join("")
   $("#anchorLine").toggleAttribute("data-empty",!tail)
   $("#anchorLine").textContent=tail||"接续点前暂无正文"
   $("#anchorLine").title=pos.before.slice(-320)
   $("#organizeInfo").textContent="正文 "+Array.from(novel.body).length.toLocaleString()+" 字 · 设定及接续点 · "+(selected.length+extra.count)+" 条消息 · "+(count+extra.attachments)+" 个附件 · "+countInput.value+" 次模型请求"
  }
 }
 function open(retry,isContinue=false){
  continuing=!!retry?.continuing||isContinue
  next.setAttribute("aria-pressed",String(continuing))
  $("#continueOptions").hidden=!continuing
  $("#autoDraftLabel").hidden=continuing
  choose(retry?.data.placement||"add",retry?.autoDraft)
  $("#skillTitle").textContent=continuing?"智能续写 · 仅本次":"整理入稿 · 仅本次"
  $("#rangeLabel").textContent=continuing?"参考":"更新"
  include.checked=!continuing
  if(continuing){
   const mode=state().mode
   chapterRefs=retry?.chapterRefs??state().references.data()
   scope.value=retry?.scope||(mode==="off"?"notes":mode)
   at.value=scope.value==="chapter"?"章末":"全书末尾"
   if(retry){
    at.value=retry.data.position
    length.value=retry.data.length
    style.value=retry.data.style
   }
   countInput.value=retry?.data.variants.length||"1"
   direct.checked=!!retry?.direct
   models()
   if(retry)Array.from($("#moreModels").children).forEach((s,i)=>{
    const v=retry.data.variants[i+1];s.value=v.profile+"|"+v.model
   })
  }
  panel.hidden=false
  toggle.setAttribute("aria-pressed",String(!continuing))
  $("#writing .novelBar").hidden=true
  $("#novelHint").hidden=true
  refresh()
  if(retry&&retry.source===outline.source&&retry.wid===state().wid){
   include.checked=retry.include
   picker.set(retry.chosen)
   first.value=retry.first
   last.value=retry.last
   from.value=retry.index
   to.value=retry.toIndex
   if(placement==="insert")before.value=retry.data.destination.split("-")[0]
   refresh()
  }
  if($("#writer").value)$("#send").textContent=continuing?"续写":"开始整理"
  input.focus()
 }
 next.onclick=()=>{const was=continuing;close();if(!was)open(null,true)}
 toggle.onclick=()=>{const was=!panel.hidden&&!continuing;close();if(!was)open()}
 $("#organizeExample").onclick=()=>{input.value+=(input.value?"\n":"")+(continuing?"保持原有视角，写出两人之间的误会，先不要揭开真相。":defaultPrompt());input.focus()}
 for(const [a,b] of [[from,to],[first,last]]){
  a.onchange=()=>{if(b.selectedIndex<a.selectedIndex)b.selectedIndex=a.selectedIndex;refresh()}
  b.onchange=()=>{if(a.selectedIndex>b.selectedIndex)a.selectedIndex=b.selectedIndex;refresh()}
 }
 function plan(){
  refresh()
  const {source,ranges,active}=outline
  const left=ranges[+from.value],right=ranges[+to.value]
  const {wid,notes,title}=state()
  const target=left===right?left.title:left.title+" 至 "+right.title
  const chosen=picker.get()
  const sources=chosen.map(({chat,revision,first,last})=>({chat,revision,first,last}))
  const extra={}
  let point
  if(continuing){
   if(!length.reportValidity())return null
   extra.novel=reference()
   if(extra.novel.mode==="selection"&&!extra.novel.body){
    if(scope.value==="selection"){
     pickChapters()
     return null
    }
    toast("参考章节已变化，请重新指定章节或切换参考范围",true)
    return null
   }
   point=insertion(extra.novel)
   const choices=[state().writer,...$("#moreModels").children]
   Object.assign(extra,{length:+length.value,style:style.value,position:at.value,variants:choices.map(s=>{
    const [profile,model]=(s.value||state().writer.value).split("|")
    return {profile,model}
   }),target:point.target,before:point.before,after:point.after})
  }else{
   extra.placement=placement
   if(placement!=="update"){
    const slot=chapterBridge.destination(outline,placement,before.value)
    if(slot.error){toast(slot.error,true);return null}
    Object.assign(extra,{target:slot.target,chapter_number:slot.n,last_chapter:0,destination:slot.token,
      novel:{mode:"notes",title,notes,body:""}})
   }
  }
  return {wid,source,active,chosen,continuing,point,chapterRefs:continuing?chapterRefs:[],scope:scope.value,autoDraft:$("#autoDraft").checked,direct:direct.checked,include:include.checked,first:first.value,last:last.value,start:left.start,end:right.end,index:+from.value,toIndex:+to.value,
   data:{target,sources,first:include.checked?+first.value:0,last:include.checked?+last.value:-1,chapter_number:+from.value+1,last_chapter:+to.value+1,
         novel:{mode:continuing?"selection":"full",title,notes,body:source.slice(left.start,right.end)},...extra}}
 }
 function reset(){
  close()
  plans.clear()
  previous=null
  result.hidden=true
 }
 function insert(reply){
  const plan=plans.get(reply.turn)
  const now=state()
  if(!plan||now.saving||now.wid!==plan.wid||chapters.full()!==plan.source||now.notes!==plan.data.novel.notes||now.title!==plan.data.novel.title){
   toast("稿件或位置已变化。续写保留在对话，可用追加按钮写入当前章。",true)
   return
  }
  const {source,point,data}=plan
  const left=source.slice(0,point.at),right=source.slice(point.at)
  const cursor=data.position==="光标",newChapter=data.position==="下一章"
  const pad=cursor||!left?"":newChapter?(left.endsWith("\n\n")?"":left.endsWith("\n")?"\n":"\n\n"):left.endsWith("\n")?"":"\n"
  const heading=chapterBridge.nextHeading(chapters.outline())
  const text=(newChapter?heading+"\n":"")+novelText(reply.content)
  const updated=left+pad+text+(!cursor&&right&&!right.startsWith("\n")?"\n":"")+right
  previous={...plan,updated}
  plans.delete(reply.turn)
  result.hidden=false
  $("#undoOrganize").textContent="撤销续写"
  result.querySelector("small").textContent="续写已写入草稿"
  chapters.replaceDraft(updated,point.index,left.length+pad.length+text.length)
  return true
 }
 function apply(plan,reply){
  if(plan.continuing){
   if(plans.size>=5)plans.delete(plans.keys().next().value)
   plans.set(reply.turn,plan)
   if(plan.direct)insert(reply)
   return
  }
  if(!plan.autoDraft)return
  const {wid,source,start,end,index}=plan
  const now=state()
  if(wid!==now.wid||now.saving||now.title!==plan.data.novel.title||now.notes!==plan.data.novel.notes||chapters.full()!==source){
   toast("稿件已改变，未覆盖正文。整理稿保留在原对话中。",true)
   return
  }
  if(plan.data.placement!=="update"){
   const draft=chapterBridge.newChapters({...chapters.outline(),wid},reply,chapters.parse)
   if(draft.error)return toast(draft.error,true)
   stage(draft.updated,draft.index,draft.offset,draft.shift)
   return
  }
  $("#undoOrganize").textContent="撤销整理"
  if(reply.content.length<(end-start)*0.55&&!ui.confirm("整理稿比原文短了近一半或更多。确认替换草稿？取消后可在对话中查看。"))return
  const tail=source.slice(end)
  const updated=source.slice(0,start)+novelText(reply.content)+(tail?"\n\n":"")+tail
  previous={...plan,updated}
  result.hidden=false
  result.querySelector("small").textContent=(reply.indexed?"按原文编排 ":"已整理 ")+reply.chapters+" 章 · 请核对后保存"
  chapters.replaceDraft(updated,index)
  toast("整理稿已写入正文，可撤销")
 }
 function stage(updated,index,offset,label){
  const source=chapters.full()
  const prior=previous?.updated===source?previous:null
  if(prior){
   prior.button=$("#undoOrganize").textContent
   prior.caption=result.querySelector("small").textContent
  }
  previous={source,active:chapters.position(),wid:state().wid,updated,prior}
  result.hidden=false
  $("#undoOrganize").textContent=label==="已移动章节"?"撤销移动":label==="已统一段距"?"撤销段距":"撤销入稿"
  result.querySelector("small").textContent=label+" · 已入稿未保存"
  chapters.replaceDraft(updated,index,offset)
 }
 $("#undoOrganize").onclick=()=>{
  if(!previous||previous.wid!==state().wid)return
  if(chapters.full()!==previous.updated&&!ui.confirm("撤销将同时放弃本次写入后对正文的修改，继续吗？"))return
  const {source,active,prior}=previous
  previous=prior
  result.hidden=!prior
  if(prior){
   $("#undoOrganize").textContent=prior.button
   result.querySelector("small").textContent=prior.caption
  }
  chapters.replaceDraft(source,active)
 }
 function sync(disabled,saving){
  next.disabled=toggle.disabled=disabled
  $("#undoOrganize").disabled=saving
  if(!panel.hidden){
   $("#novelHint").hidden=true
   refresh()
  }
 }
 return {plan,defaultPrompt,close,open,apply,insert,stage,canInsert:turn=>plans.has(turn),continuing:()=>continuing,sync,reset,enabled:()=>!panel.hidden}
}
