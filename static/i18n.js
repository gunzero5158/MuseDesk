// Translate interface chrome locally. Keep form values, provider IDs and writing intact.
const ui = (() => {
 const picker=document.querySelector("#language")
 const key="musedesk.locale"
 const columns=["zh-TW","ja","en"]
 const attrs=["title","placeholder","aria-label","alt"]
 const originals=new WeakMap()
 const patterns=Object.keys(uiStrings).filter(k=>k.includes("{0}")).sort((a,b)=>b.length-a.length).map(k=>[
  new RegExp("^"+k.split(/\{\d\}/).map(s=>s.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&")).join("(.+?)")+"$"),k
 ])
 function detect(){
  for(const tag of navigator.languages?.length?navigator.languages:[navigator.language]){
   const lang=tag.toLowerCase()
   if(/^zh\b/.test(lang))return /-hant\b/.test(lang)||(!/-hans\b/.test(lang)&&/-(tw|mo|hk)\b/.test(lang))?"zh-TW":"zh-CN"
   if(/^ja\b/.test(lang))return "ja"
   if(/^en\b/.test(lang))return "en"
  }
  return "en"
 }
 let column=-1
 function translate(s){
  if(column<0||!s||!/[一-龥]/.test(s))return s
  if(Object.hasOwn(uiStrings,s))return uiStrings[s][column]
  if(s.length>1000)return s
  if(s.includes(" · ")&&!patterns.some(([re,key])=>key.includes(" · ")&&re.test(s))&&!s.startsWith("可留空 · "))return s.split(" · ").map(translate).join(" · ")
  if(s.includes("。")&&!s.includes("永久删除")&&!s.startsWith("将已保存"))return s.split(/(?<=。)/).map(part=>{
   if(part.endsWith("。")&&Object.hasOwn(uiStrings,part.slice(0,-1)))return translate(part.slice(0,-1))+(column===2?".":"。")
   return Object.hasOwn(uiStrings,part)?translate(part):part
  }).join(column===2?" ":"")
  for(const [pattern,k] of patterns){
   const m=s.match(pattern)
   if(m)return uiStrings[k][column].replace(/\{(\d)\}/g,(_,i)=>{
    const v=m[+i+1]
    return Object.hasOwn(uiStrings,v)?uiStrings[v][column]:v
   })
  }
  return s.replace(/^(✓ |⚠ |✅ |❌ )(.+)$/,(_,a,b)=>a+translate(b))
 }
 // Ignore author content, file names, API names and generated output, even when
 // a passage happens to be identical to a button label.
 const skip='script,style,pre,textarea,[translate=no],.prompt,#wechat,#cards,#historyBefore,#historyAfter,#historyWork,#modelOptions,legend,#model option:not([value^="doubao-seedance-"]),[id$="library"] option:not([value=""]),[id$="writer"] option:not([value=""]),#choice option:not([value=""]),#route option:not([value=""]),#saved span,[id$="dialogue"] p,[id$="attachments"],[id$="threads"] button,#chapterList button[data-chapter]:not([data-chapter="-1"]) span,#chapterLabel:not([data-empty]),#historyItems b,#refList span,#works article small,#works article p,#historyStart,#historyEnd,#fromPart,#toPart,#insertBefore,#anchorLine:not([data-empty]),#sourceRows option'
 function bind(node,attr){
  const isText=!attr
  const current=isText?node.data:node.getAttribute(attr)
  if(current==null)return
  const prop=attr||"text"
  const saved=originals.get(node)||{}
  const prev=saved[prop]
  const raw=prev?.rendered===current?prev.raw:current
  const value=raw.trim()
  if(!value)return
  const next=raw.replace(value,()=>translate(value))
  if(current===next)return
  saved[prop]={raw,rendered:next}
  originals.set(node,saved)
  if(isText)node.data=next
  else node.setAttribute(attr,next)
 }
 function scan(node){
  if(node.nodeType===Node.TEXT_NODE){
   if(node.parentElement&&!node.parentElement.closest(skip))bind(node)
   return
  }
  if(node.nodeType!==Node.ELEMENT_NODE)return
  for(const attr of attrs)if(node.hasAttribute(attr)&&!node.closest('.prompt,[translate=no],#chapterList button,[id$="threads"] button'))bind(node,attr)
  if(node.matches(skip))return
  for(const child of node.childNodes)scan(child)
 }
 const observer=new MutationObserver(changes=>{
  if(column<0)return
  for(const m of changes){
   if(m.type==="childList"){
    for(const n of m.addedNodes)if(n.isConnected)scan(n)
   }else if(m.type==="attributes"){
    if(!m.target.closest('.prompt,[translate=no],#chapterList button,[id$="threads"] button,#anchorLine,#chapterLabel:not([data-empty])'))bind(m.target,m.attributeName)
   }
   else scan(m.target)
  }
 })
 function apply(){
  const locale=picker.value==="auto"?detect():picker.value
  column=columns.indexOf(locale)
  document.documentElement.lang=locale
  observer.disconnect()
  scan(document.querySelector("title"))
  scan(document.body)
  observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributeFilter:attrs})
 }
 try{
  const saved=localStorage.getItem(key)??localStorage.getItem("createport.locale")
  if(columns.includes(saved)||saved==="zh-CN")picker.value=saved
 }catch{}
 picker.onchange=()=>{
  try{localStorage.setItem(key,picker.value)}catch{}
  apply()
 }
 window.addEventListener("languagechange",()=>{if(picker.value==="auto")apply()})
 // Run after the writing templates have been cloned, before first interaction.
 document.addEventListener("DOMContentLoaded",apply)
 return {translate,confirm:s=>window.confirm(translate(s))}
})()
