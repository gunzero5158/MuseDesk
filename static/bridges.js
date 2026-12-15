// Chapter numbering is edited locally; model output supplies only the inserted chapter.
const chapterBridge=(()=>{
 const digits="零一二三四五六七八九", units=" 十百千"
 function number(s){
  s=s.normalize("NFKC").replaceAll("两","二").replaceAll("〇","零")
  if(/^\d+$/.test(s))return Number(s)
  if(!/[十百千]/.test(s))return Number([...s].map(c=>digits.indexOf(c)).join(""))
  let sum=0,last=0
  for(const c of s){
   if(units.includes(c)){sum+=(last||1)*10**units.indexOf(c);last=0}
   else last=digits.indexOf(c)
  }
  return sum+last
 }
 function format(n,style){
  if(/^\d+$/.test(style.normalize("NFKC"))){
   const s=String(n).padStart(style.length,"0")
   return /[０-９]/.test(style)?s.replace(/\d/g,c=>String.fromCharCode(65296+Number(c))):s
  }
  let out="",zero=false
  for(let i=3;i>=0;i--){
   const d=Math.floor(n/10**i)%10
   if(!d){zero=!!out;continue}
   if(zero)out+="零"
   if(!(i===1&&d===1&&!out))out+=digits[d]
   if(i)out+=units[i]
   zero=false
  }
  return out
 }
 const chars="[零〇一二三四五六七八九十百千两0-9０-９]+"
 const ref="第?\\s*("+chars+")\\s*章?"
 const between=new RegExp(ref+"\\s*(?:和|与|到|、|跟|及|至|及其|以及|[-~—，,])\\s*"+ref+"\\s*(?:之间|中间|间)")
 const header=new RegExp("^(\\s*(?:#{1,3}\\s+)?第[ \\t]*)("+chars+")([ \\t]*章)")
 const after=new RegExp(ref+"\\s*(?:之?后|后面|结束后)")
 const before=new RegExp(ref+"\\s*(?:之?前|前面|开头前)")
 const position=new RegExp("(?:作为|变成|成为|改成|当作|写成|做为|设为|新增的?|插入|插个|新的?|原本的?|原来的?)\\s*第?\\s*("+chars+")\\s*章")
 function pair(n){return {left:n-1,number:n}}
 function location(text){
  const m=text.match(between)
  if(m)return {left:number(m[1]),number:number(m[2])}
  const dst=text.match(position)
  if(dst)return pair(number(dst[1]))
  const left=text.match(after),right=text.match(before)
  if(left)return pair(number(left[1])+1)
  if(right)return pair(number(right[1]))
 }
 function intent(prompt,messages=[]){
  const text=prompt.trim().replace(/\s+/g,"")
  if(!text||/(?:不要|不用|不必|别|取消|无需|不需要|暂不|不想)(?:再|去|直接|自动)?(?:写|插|加|补|生成|顺延)|只讨论|只分析|只给建议|先讨论|如何插|怎么插|为什么/.test(text))return
  const insert=/(?:插入|插一|插个|插章|增补|加入|新增|加一|加个|补一|补写|增加|加上|添一|衔接|过渡|顺延|后移|往后挪|后推)/.test(text)
  const specific=between.test(text)
  const reuse=/(?:刚才|刚刚|新写|刚写|上面|上一条|这段|这章|这一章|这个版本|刚生成|刚返回|刚回复|就用这)/.test(text)&&/(?:插|放到|放进|加入|变成|顺延|入稿|放入|移到)/.test(text)&&!/(?:重写|重新写|再写|重新生成)/.test(text)
  const correction=/(?:错了|改成|改为|应该是|说错|不对)/.test(text)
  const hasChapter=/(?:章节|一章|新章|插章|第[零〇一二三四五六七八九十百千两\d０-９]+章|章号|章数|章名)/.test(text)
  if(!reuse&&!(specific&&(insert||correction||/写|生成/.test(text)))&&!(hasChapter&&insert&&/(?:插|顺延|后移|往后挪|后推|之间|中间|衔接|过渡|章之?后|章之?前)/.test(text)))return
  let where=location(text)
  const recent=messages.filter(m=>!m.excluded).slice(-8).reverse()
  if(!where){
   for(const m of recent){
    if(m.bridge?.number){where=pair(m.bridge.number);break}
    if(m.role!=="user")continue
    where=location(m.content.replace(/\s+/g,""))
    if(where)break
   }
  }
  const reply=reuse?recent.find(m=>m.role==="assistant"):null
  return {...where,reuse,reply}
 }
 function positions(book){
  const result=[]
  for(let i=1;i<book.ranges.length;i++){
   const l=book.ranges[i-1].raw?.match(header),r=book.ranges[i].raw?.match(header)
   if(l&&r&&number(l[2])+1===number(r[2]))result.push([String(number(r[2])),book.ranges[i-1].title+" 和 "+book.ranges[i].title+" 之间"])
  }
  return result
 }
 function splitReply(text){
  const lines=text.trim().split("\n")
  const candidate=lines[0].replace(/^\*{1,2}|\*{1,2}$/g,"").trim()
  const m=candidate.match(header)
  const titled=lines.length>1&&(m||/^#{1,3}\s+/.test(candidate))
  const name=titled?lines.shift().replace(/^\*{1,2}|\*{1,2}$/g,"").replace(header,"").replace(/^#{1,3}\s*/,"").trim():""
  return {name,body:lines.join("\n").trim(),number:m?number(m[2]):null}
 }
 function locate(book,pair){
  const {ranges,source}=book,n=pair.number
  if(n<2||n>9999||pair.left!==n-1)return {error:"请指定两个相邻的章节。"}
  const rows=ranges.map((p,i)=>{
   const m=p.raw?.match(header)
   return m?{p,i,n:number(m[2]),m}:null
  }).filter(Boolean)
  const candidates=rows.filter(r=>r.n===n&&rows.some(a=>a.i===r.i-1&&a.n===n-1))
  if(candidates.length!==1)return {error:"没有找到唯一匹配的相邻章节，请核对作品和目录。"}
  const start=candidates[0],left=ranges[start.i-1]
  const affected=rows.filter(r=>r.i>=start.i)
  if(affected.some((r,i)=>r.n!==n+i||r.n>=9999))return {error:"后续章号不连续或存在重号，请先核对目录。"}
  const body=source.slice(left.start,start.p.end)
  let hash=2166136261
  for(let i=0;i<body.length;i++)hash=Math.imul(hash^body.charCodeAt(i),16777619)
  const anchor=body.length+"-"+(hash>>>0)
  const end=affected.at(-1).n
  const shift=affected.length===1?"原第 "+n+" 章 → 第 "+(n+1)+" 章":"原第 "+n+"–"+end+" 章 → 第 "+(n+1)+"–"+(end+1)+" 章"
  return {body,affected,index:start.i,bridge:{number:n,prefix:start.m[0].trim(),anchor},shift,target:left.title+" 与 "+start.p.title+" 之间"}
 }
 function project(book,item){
  const b=item.bridge
  if(book.source.includes(novelText(item.content.slice(item.content.indexOf("\n")+1))))return {error:"此章已在正文中。"}
  if((item.source_work||item.work)&&(item.source_work||item.work)!==book.wid)return {error:"请先打开生成时的作品。"}
  const match=locate(book,{left:b.number-1,number:b.number})
  if(match.error||match.bridge.anchor!==b.anchor)return {error:"相邻章节已变化，请核对作品后重新生成衔接章。"}
  const {affected,index,shift}=match
  return spliceChapters(book,index,affected,novelText(item.content),[item.content.split("\n",1)[0]],shift)
 }
 function spliceChapters(book,index,affected,content,titles,shift){
  const pieces=[],old=[],count=titles.length
  const start=book.ranges[index]?.start??book.source.length
  let offset=start
  for(const {p,m,n} of affected){
   const pos=p.start+m[1].length
   const num=format(n+count,m[2])
   pieces.push(book.source.slice(offset,pos),num)
   offset=pos+m[2].length
   old.push(p.raw)
   titles.push(m[1]+num+p.raw.slice(m[1].length+m[2].length))
  }
  const left=book.source.slice(0,start)
  const pad=!left||left.endsWith("\n\n")?"":left.endsWith("\n")?"\n":"\n\n"
  const tail=pieces.join("")+book.source.slice(offset)
  const updated=left+pad+content+(tail?"\n\n":"")+tail
  return {updated,index,offset:start+pad.length+titles[0].length+1,shift,old:old.join("\n"),titles:titles.join("\n"),content}
 }
 function destination(book,placement,before){
  const {ranges}=book,add=placement==="add"
  const index=add?ranges.length:Number(before)
  const target=ranges[index]
  if(!add&&(!target?.raw||before===""))return {error:"请选择插入位置。没有章节时请先用「新增章节」。"}
  const previous=ranges.slice(0,index).findLast(p=>p.raw?.match(header))
  const prev=previous?.raw.match(header),next=target?.raw?.match(header)
  const n=next?number(next[2]):prev?number(prev[2])+1:ranges.slice(0,index).filter(p=>p.raw).length+1
  const affected=[]
  for(const p of ranges.slice(index)){
   const m=p.raw?.match(header)
   if(m)affected.push({p,m,n:number(m[2])})
  }
  if(n<1||n>9999||affected.some((r,i)=>r.n!==n+i||r.n>=9999)||ranges.slice(0,index).some(p=>{
   const m=p.raw?.match(header)
   return m&&number(m[2])>=n
  }))return {error:"章号存在冲突或超出范围，请先核对目录。"}
  const style=next?.[2]||prev?.[2]||"一"
  const label="第"+format(n,style)+"章"
  const boundary=JSON.stringify([ranges[index-1]?.title,target?.title])
  let hash=2166136261
  for(const c of boundary)hash=Math.imul(hash^c.charCodeAt(0),16777619)
  return {index,affected,style,n,token:index+"-"+(hash>>>0),label,
   target:add?"书末新增 · "+label:"插在「"+target.title+"」之前"}
 }
 function newChapters(book,item,parse){
  const origin=item.source_work||item.work
  if(origin&&origin!==book.wid)return {error:"请打开原作品后再入稿。"}
  const raw=novelText(item.content),parts=parse(raw)
  if(parts.length!==item.chapters||parts.some(p=>!p.raw||!p.text.trim()))return {error:"章节边界不清，请先核对整理稿。"}
  const seen=new Set()
  for(const p of parts){
   const body=p.text.trim()
   if(book.source.includes(body)||seen.has(body))return {error:"正文中已有相同内容，已阻止重复入稿。"}
   seen.add(body)
  }
  const slot=destination(book,item.placement,item.destination?.split("-")[0])
  if(slot.error||slot.token!==item.destination||slot.n!==(item.first_chapter??item.first))return {error:"目录或插入位置已变化，请核对后重新选择位置整理。"}
  const {index,n,affected,style}=slot
  if((affected.at(-1)?.n??n-1)+parts.length>9999)return {error:"写入后章号超出范围，请核对目录。"}
  const titles=parts.map((p,i)=>{
   const name=p.title.replace(header,"").trim()
   return "第"+format(n+i,style)+"章"+(name?" "+name:"")
  })
  if(titles.some(t=>t.length>160))return {error:"整理稿章名过长，请缩短后重试。"}
  const content=parts.map((p,i)=>titles[i]+"\n"+p.text).join("\n\n")
  const note=item.placement==="add"?"书末新增 "+parts.length+" 章":"插入 "+parts.length+" 章"+(affected.length?"，后续 "+affected.length+" 个章号顺延":"")
  const result=spliceChapters(book,index,affected,content,titles,note)
  if(!affected.length)result.old=book.ranges.at(-1).title
  return result
 }
 // Move complete chapter blocks. Keep separators at their original positions.
 function reorder(book,from,to,renumber){
  const {source,ranges}=book
  const low=Math.min(from,to),high=Math.max(from,to)
  const order=ranges.slice()
  order.splice(to,0,...order.splice(from,1))
  const numbered=order.slice(low,high+1).filter(p=>p.raw.match(header))
  const prev=order.slice(0,low).reverse().find(p=>p.raw.match(header))
  const initial=ranges.slice(low,high+1).find(p=>p.raw.match(header))
  let next=prev?number(prev.raw.match(header)[2])+1:initial?number(initial.raw.match(header)[2]):1
  const safe=renumber&&next+numbered.length<=10000
  const chunks=[],gaps=[]
  for(const p of ranges){
   const chunk=source.slice(p.start,p.end)
   const gap=chunk.match(/\n+$/)?.[0]||""
   gaps.push(gap)
   chunks.push(chunk.slice(0,chunk.length-gap.length))
  }
  const positions=new Map(ranges.map((p,i)=>[p,i]))
  const updated=order.map((p,i)=>{
   let value=chunks[positions.get(p)]
   if(safe&&i>=low&&i<=high){
    value=value.replace(header,(_,prefix,style,suffix)=>prefix+format(next++,style)+suffix)
   }
   return value+gaps[i]
  }).join("")
  return {updated,index:to}
 }
 function nextHeading(book){
  const last=book.ranges.at(-1).raw?.match(header)
  const numberNext=last?number(last[2])+1:book.ranges.filter(p=>p.raw).length+1
  return "第"+format(numberNext,last?.[2]||"一")+"章"
 }
 function latest(book,item,request=""){
  const raw=item.content.trim()
  const lines=raw.split(/\r?\n/)
  const first=lines[0].replace(/^#{1,3}\s+/,"").replace(/^\*{1,2}|\*{1,2}$/g,"").trim()
  const match=first.match(header)
  const source=book.source
  const last=book.ranges.at(-1).raw?.match(header)
  const expected=last?number(last[2])+1:book.ranges.filter(p=>p.raw).length+1
  let title,body
  if(match&&first.length<=150&&lines.length>1){
   const n=number(match[2])
   title=first
   body=novelText(lines.slice(1).join("\n")).trim()
   if(n!==expected){
    if(book.ranges.some(p=>p.raw&&number(p.raw.match(header)?.[2]||"0")===n)){
     return {error:"正文已有第 "+n+" 章，请使用插入并顺延，或选择要替换的章节。"}
    }
    return {error:"下一章应为第 "+expected+" 章，请先核对回复中的章号。"}
   }
  }else{
   const explicit=request.match(new RegExp("(?:写|生成|创作|接着写|续写)\\s*第\\s*("+chars+")\\s*章"))
   if(!item.next_chapter&&!(explicit&&number(explicit[1])===expected)&&!/(?:写|生成|创作|续写|接着写)(?:一下|一段|一篇)?下一章/.test(request))return null
   if(/大纲|提纲|分析|建议|讨论|不要写|不写|先别写/.test(request)||expected>9999)return null
   const named=/^#{1,3}\s+/.test(raw)&&lines.length>1
   title="第"+format(expected,last?.[2]||"一")+"章"+(named?" "+first:"")
   body=novelText(named?lines.slice(1).join("\n"):raw).trim()
  }
  if(!body||source.includes(body))return {error:"本章正文为空或已在作品中，请核对后再追加。"}
  const left=source.trimEnd()
  const prefix=left?left+"\n\n":""
  const content=title+"\n"+body
  return {updated:prefix+content,offset:prefix.length+title.length+1,title,content}
 }
 return {intent,locate,project,destination,newChapters,reorder,positions,splitReply,pair,latest,nextHeading}
})()
