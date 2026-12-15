"use strict"
;(()=>{
 const dialog=$("#publisher"), info=$("#pubInfo"), wx=$("#wechat"), cards=$("#cards")
 const palette=$("#palette"), density=$("#density"), withTitle=$("#withTitle")
 const themes={
  jade:["#137469","#e8f4ef","#fafbf6","#1c3532"],
  ink:["#4148a0","#eeedff","#f7f8ff","#202542"],
  clay:["#ae4d30","#fbeade","#fff9ed","#432b24"]
 }
 const md=markdownit({html:false,breaks:true})
 // Do not fetch external images from text produced by a model.
 md.renderer.rules.image=(tokens,i)=>esc("〔配图："+(tokens[i].content||"图片")+"〕")
 let cardMode=false, pages=[], articleTitle="", theme, size
 let automatic=false, formatted="", sourceAtOpen=""
 function formatArticle(source){
  const structure=$("#wxStructure").checked, emphasis=$("#wxEmphasis").checked
  const limit=Number($("#wxLength").value)
  const lines=source.split("\n")
  // Work only on top-level prose. Leave lists, tables, code and nested blocks intact.
  const paragraphs=md.parse(source,{}).filter(t=>t.type==="paragraph_open"&&t.level===0)
  for(const token of paragraphs.reverse()){
   const [start,end]=token.map
   const group=lines.slice(start,end)
   const output=[]
   let bullet=false
   for(const raw of group){
    const line=raw.trim()
    const list=structure&&/^[•●▪◆]\s*\S/u.test(line)
    if(output.length&&!(bullet&&list))output.push("")
    bullet=list
    if(list){
     output.push(line.replace(/^[•●▪◆]\s*/u,"- "))
    }else if(structure&&line.length<=38&&!/[。！；，,]$/u.test(line)&&
       /^(?:[一二三四五六七八九十百]+[、．]|第[一二三四五六七八九十百\d]+[章节部分篇]|【.{1,28}】$|\d{2}(?:\s+|[｜、.．])\D|前言$|引言$|结语$|写在最后$|尾声$)/u.test(line)){
     output.push("## "+line)
    }else if(emphasis&&/^(?:“.+”|「.+」)$/u.test(line)){
     output.push("> "+line)
    }else{
     let text=line
     if(limit&&line.length>limit&&!/[\x60*_[\]<>~]/.test(line)){
      let paragraph="", parts=[]
      for(const {segment} of new Intl.Segmenter("zh",{granularity:"sentence"}).segment(line)){
       if(paragraph&&paragraph.length+segment.length>limit){
        parts.push(paragraph)
        paragraph=""
       }
       paragraph+=segment
      }
      text=[...parts,paragraph].join("\n\n")
     }
     if(emphasis)text=text.replace(/^(重点|提示|核心观点|注意事项|注意|结论|建议|小结|关键点|导语|摘要)([：:])/u,"**$1$2** ")
     output.push(text)
    }
   }
   lines.splice(start,end-start,output.join("\n"))
  }
  return lines.join("\n")
 }
 function documentTree(){
  const article=document.createElement("section")
  const source=automatic?formatArticle(sourceAtOpen):sourceAtOpen
  formatted=source
  $("#wxApply").disabled=source===sourceAtOpen
  article.innerHTML=md.render(cardMode?source.replace(/^---[ \t]*$/gm,"\n---\n"):source)
  if(withTitle.checked&&articleTitle&&article.firstElementChild?.textContent.trim()!==articleTitle){
   const h=document.createElement("h1")
   h.textContent=articleTitle
   article.prepend(h)
  }
  return article
 }
 function styleArticle(root){
  const [accent,tint,,ink]=theme
  const base=16+size
  root.style.cssText=`font-family:-apple-system,"Microsoft YaHei",sans-serif;color:${ink};font-size:${base}px;line-height:1.9;letter-spacing:0.5px;word-break:break-word;text-align:left`
  const style={
   P:`font-size:${base}px;line-height:1.9;margin:0 0 1.15em`,
   BLOCKQUOTE:`border-left:4px solid ${accent};padding:14px 18px 1px;margin:18px 0;background:${tint};color:${accent}`,
   STRONG:`color:${accent};font-weight:700`, A:`color:${accent};text-decoration:underline`,
   LI:"margin:6px 0;line-height:1.9", UL:"padding-left:24px;margin:12px 0 20px", OL:"padding-left:24px;margin:12px 0 20px",
   PRE:`white-space:pre-wrap;background:${tint};color:${ink};padding:14px;border-radius:8px;font-size:14px`,
   CODE:`background:${tint};padding:2px 4px;color:${ink}`,HR:`border:0;border-top:1px solid ${accent};margin:26px 0`,
   TABLE:"border-collapse:collapse;width:100%;font-size:14px;table-layout:fixed",
   TD:"border:1px solid #d9dfe1;padding:6px",TH:`border:1px solid #d9dfe1;background:${tint};padding:6px`
  }
  for(const el of root.querySelectorAll("*")){
   if(/^H[1-6]$/.test(el.tagName)){
    const big=el.tagName==="H1"
    el.style.cssText=`color:${big?ink:accent};font-weight:700;line-height:1.45;font-size:${base+(big?9:4)}px;margin:1.3em 0 .8em;`+
     (big?"":`border-left:4px solid ${accent};padding-left:10px`)
   }else if(style[el.tagName])el.style.cssText=style[el.tagName]
  }
  wx.replaceChildren(root)
 }
 async function copyArticle(){
  try{
   await navigator.clipboard.write([new ClipboardItem({
    "text/html":new Blob([wx.innerHTML],{type:"text/html"}),
    "text/plain":new Blob([wx.innerText],{type:"text/plain"})
   })])
  }catch{
   const range=document.createRange()
   range.selectNodeContents(wx)
   const selection=getSelection()
   selection.removeAllRanges();selection.addRange(range)
   if(!document.execCommand("copy")){
    info.textContent="已选中预览，请按 Ctrl+C 或 ⌘C 复制"
    return
   }
   selection.removeAllRanges()
  }
  info.textContent="已复制富文本，前往公众号编辑器粘贴并检查版式。"
 }
 // Measure the same glyphs, font sizes and line heights used for the PNG.
 const font=(n,bold=false)=>`${bold?700:400} ${n}px "Microsoft YaHei","PingFang SC",sans-serif`
 const measure=document.createElement("canvas").getContext("2d")
 const segments=new Intl.Segmenter("zh",{granularity:"grapheme"})
 function wrap(text,width,face){
  measure.font=face
  const lines=[]
  for(const para of text.split("\n")){
   let line=""
   for(const {segment:g} of segments.segment(para)){
    if(line&&measure.measureText(line+g).width>width){
     if(/[，。！？、；：”’）》】…,.!?]/u.test(g)||/[“‘（《【]$/u.test(line)){
      const chars=Array.from(segments.segment(line),x=>x.segment)
      if(chars.length>1){
       lines.push(chars.slice(0,-1).join(""))
       line=chars.at(-1)
      }else{lines.push(line);line=""}
     }else{lines.push(line);line=""}
    }
    line+=g
   }
   if(line)lines.push(line)
  }
  return lines
 }
 function blocks(node,out=[],prefix=""){
  for(const el of node.children){
   const t=el.tagName
   if(t==="UL"||t==="OL"){
    Array.from(el.children).forEach((li,i)=>blocksFromText(li,out,t==="UL"?"•  ":(+el.start+i)+".  "))
   }else if(t==="TABLE"){
    for(const row of el.rows)out.push({text:Array.from(row.cells,c=>c.textContent).join("  /  ")})
   }else if(t==="HR")out.push({break:true})
   else blocksFromText(el,out,prefix)
  }
  return out
 }
 function blocksFromText(el,out,prefix){
  for(const br of el.querySelectorAll("br"))br.replaceWith("\n")
  const text=el.textContent.replace(/\n{2,}/g,"\n").trim()
  if(text)out.push({text:prefix+text,heading:/^H/.test(el.tagName),quote:el.tagName==="BLOCKQUOTE"})
 }
 function paginate(root){
  const result=[]
  let page=[],y=148
  function next(){if(page.length)result.push(page);page=[];y=148}
  for(const block of blocks(root)){
   if(block.break){next();continue}
   const {heading,quote,text}=block
   const n=(heading?57:42)+size*4
   const face=font(n,heading), height=Math.round(n*(heading?1.44:1.63))
   const lines=wrap(text,quote?842:896,face)
   const keep=heading?Math.min(lines.length+1,5):Math.min(lines.length,2)
   if(y+keep*height>1300)next()
   for(let i=0;i<lines.length;i++){
    if(y+height>1300||(i===lines.length-2&&y+height*2>1300&&i>1))next()
    page.push({text:lines[i],face,heading,quote,y,height})
    y+=height
   }
   y+=heading?22:32
  }
  next()
  return result
 }
 function paint(index,scale=1){
  const canvas=document.createElement("canvas")
  canvas.width=1080*scale;canvas.height=1440*scale
  const c=canvas.getContext("2d")
  c.scale(scale,scale)
  const [accent,tint,paper,ink]=theme
  c.fillStyle=paper;c.fillRect(0,0,1080,1440)
  c.fillStyle=accent;c.fillRect(92,76,42,9)
  c.font=font(26,true);c.textBaseline="middle"
  c.fillText(withTitle.checked&&articleTitle?wrap(articleTitle.slice(0,90),750,c.font)[0]:"随笔",158,80)
  for(const line of pages[index]){
   const {quote,heading,face,text,y,height}=line
   if(quote){
    c.fillStyle=tint;c.fillRect(92,y,896,height)
    c.fillStyle=accent;c.fillRect(92,y,7,height)
   }
   c.font=face;c.fillStyle=heading||quote?accent:ink
   c.fillText(text,quote?120:92,y+height/2)
  }
  c.fillStyle=tint;c.fillRect(92,1350,704,7)
  c.fillStyle=accent;c.fillRect(92,1350,704*(index+1)/pages.length,7)
  c.font=font(27,true);c.textAlign="right"
  c.fillText(String(index+1).padStart(2,"0")+"  /  "+String(pages.length).padStart(2,"0"),988,1354)
  return canvas
 }
 function png(i){
  return new Promise((resolve,reject)=>paint(i).toBlob(b=>b?resolve(b):reject(Error("无法生成图片")),"image/png"))
 }
 function save(blob,name){
  const link=document.createElement("a")
  link.href=URL.createObjectURL(blob);link.download=name;link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 }
 const filename=i=>String(i+1).padStart(3,"0")+".png"
 async function zip(){
  const buttons=dialog.querySelectorAll("button:enabled,select:enabled,input:enabled")
  buttons.forEach(b=>b.disabled=true)
  dialog.oncancel=e=>e.preventDefault()
  try{
   const files={}
   for(let i=0;i<pages.length;i++){
    info.textContent=`正在导出 ${i+1} / ${pages.length}`
    files[filename(i)]=new Uint8Array(await (await png(i)).arrayBuffer())
   }
   save(new Blob([fflate.zipSync(files,{level:0})],{type:"application/zip"}),"小红书图文.zip")
   info.textContent="已生成 "+pages.length+" 张图片"
  }catch(e){info.textContent=e.message}
  finally{buttons.forEach(b=>b.disabled=false);dialog.oncancel=null}
 }
 function redraw(){
  theme=themes[palette.value];size=Number(density.value)
  const root=documentTree()
  $("#pubStage").scrollTop=0
  if(!cardMode){
   styleArticle(root)
   info.textContent=automatic?"本地排版预览 · 可直接复制。应用到草稿会写入 Markdown 标记，可撤销。":"支持 Markdown 标题、强调、列表、引用和表格。公众号标题可单独填写。"
   return
  }
  pages=paginate(root)
  info.textContent=`共 ${pages.length} 张 · 1080 × 1440 · 单独一行 --- 可手动分页`
  $("#zipCards").disabled=!pages.length
  cards.replaceChildren()
  for(let i=0;i<pages.length;i++){
   const box=document.createElement("div"), b=document.createElement("button")
   b.textContent="下载第 "+(i+1)+" 张"
   b.onclick=async()=>save(await png(i),filename(i))
   const thumb=paint(i,0.5)
   thumb.setAttribute("aria-label","第 "+(i+1)+" 张")
   box.append(thumb,b);cards.append(box)
  }
 }
 function open(asCards,auto=false){
  if(!$("#article-manuscript").value.trim())return toast("先在右侧写入正文",true)
  automatic=auto
  sourceAtOpen=$("#article-manuscript").value
  $("#wxFormat").hidden=!auto
  cardMode=asCards
  articleTitle=$("#article-subject").value.trim()
  withTitle.checked=asCards&&!!articleTitle
  withTitle.disabled=!articleTitle
  $("#pubHeading").textContent=asCards?"小红书切图":auto?"公众号 · 一键排版":"公众号预览"
  $("#zipCards").hidden=cards.hidden=!asCards
  $("#wxCopy").hidden=wx.hidden=asCards
  dialog.showModal()
  redraw()
 }
 $("#article-autoWX").onclick=()=>open(false,true)
 $("#wxStructure").onchange=$("#wxEmphasis").onchange=$("#wxLength").onchange=redraw
 $("#wxApply").onclick=()=>{
  if($("#article-manuscript").value!==sourceAtOpen||!articleWriting.applyFormat(formatted)){
   info.textContent="草稿已变化或正在保存，请重新打开排版"
   return
  }
  dialog.close()
  toast("排版已应用，保存文章后生效")
 }
 $("#article-previewWX").onclick=()=>open(false)
 $("#article-previewCards").onclick=()=>open(true)
 $("#pubClose").onclick=()=>dialog.close()
 $("#wxCopy").onclick=copyArticle
 $("#zipCards").onclick=zip
 palette.onchange=density.onchange=withTitle.onchange=redraw
 dialog.onclose=()=>{pages=[];cards.replaceChildren();wx.replaceChildren()}
})()
