'use strict';
const $ = (id) => document.getElementById(id);
const dbKey = 'xingjian.workjournal.v1:';
const pad = n => String(n).padStart(2, '0');
const key = d => [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join('-');
const parse = k => new Date(k+'T12:00:00');
const today = () => key(new Date());
let selected = today(), cursor = parse(selected), records = new Map(), blocked = false, dirty = false;
let cleared = null;
const entry = $('entry');
const blank = () => ({saved:null, draft:null});
const record = () => records.get(selected) || blank();
function status(message, cls='') {
  $('saveState').textContent = message;
  $('saveState').className = cls;
}
function readDay(k) {
  const raw=localStorage.getItem(dbKey+k);
  if(raw===null){records.delete(k);return;}
  const r=JSON.parse(raw);
  if(!r || !['saved','draft'].every(p=>r[p]===null || typeof r[p]==='string'))throw Error('无效的日志');
  // Older builds kept edits to a submitted day in draft. Display its latest
  // text in every view without migrating or overwriting the user's files.
  records.set(k,r.saved!==null && r.draft!==null?{saved:r.draft,draft:null}:r);
}
function readNotebook(){
  records.clear();
  try{
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);if(k?.startsWith(dbKey))readDay(k.slice(dbKey.length));
    }
    blocked=false;
  }catch{blocked=true;}
}
readNotebook();
function persist(r) {
  if(blocked){status('无法读取本地存储，请先复制正文','error');return false;}
  try {
    if(r.saved===null && r.draft===null){localStorage.removeItem(dbKey+selected);records.delete(selected);}
    else {localStorage.setItem(dbKey+selected,JSON.stringify(r));records.set(selected,r);}
    dirty=false;
    return true;
  }catch{status('保存失败，请先复制正文','error');return false;}
}
function paperSize(){
  if(!CSS.supports('field-sizing','content')){
    entry.style.height='0px';
    entry.style.height=entry.scrollHeight+'px';
  }
}
function state(){
  const r=record(), submitted=r.saved!==null;
  $('chars').textContent=new Intl.NumberFormat('zh-CN').format([...entry.value.replace(/\s/g,'')].length)+' 字';
  $('clearDay').hidden=!submitted || blocked;
  $('undoClear').hidden=cleared?.day!==selected || blocked;
  $('submit').disabled=submitted || blocked;
  $('submit').querySelector('span').textContent=submitted?'已提交':'提交日志';
  if(blocked)status('本地存储不可用，请先复制正文','error');
  else if(!dirty)status(submitted?'已提交 · 修改自动同步':cleared?.day===selected?'已清除当日提交':r.draft!==null?'草稿已保存':'尚未填写', submitted?'committed':'');
}
function renderDays(){
  const y=cursor.getFullYear(),m=cursor.getMonth(),first=new Date(y,m,1),offset=(first.getDay()+6)%7;
  $('month').textContent=y+' 年 '+(m+1)+' 月';
  const total=Math.ceil((offset+new Date(y,m+1,0).getDate())/7)*7;
  const frag=document.createDocumentFragment();
  for(let i=0;i<total;i++){
    const d=new Date(y,m,1-offset+i),k=key(d),r=records.get(k),logged=r?.saved!=null,draft=r?.draft!=null,b=document.createElement('button');
    b.className=['day',d.getMonth()!==m?'out':'',k===today()?'now':'',k===selected?'sel':'',logged?'logged':draft?'draft':''].join(' ');
    b.textContent=d.getDate();b.dataset.date=k;
    b.setAttribute('aria-label',k+(logged?' 已提交':'')+(draft?' 有草稿':''));b.setAttribute('aria-pressed',String(k===selected));
    if(k===today())b.setAttribute('aria-current','date');
    frag.append(b);
  }
  $('days').replaceChildren(frag);
}
const committed = () => [...records].filter(([,r])=>r.saved!==null).sort(([a],[b])=>b.localeCompare(a));
function history(){
  const rows=committed(),box=$('history');box.replaceChildren();$('total').textContent=pad(rows.length);
  $('export').hidden=!rows.length;
  if(!rows.length){
    const p=document.createElement('p');p.className='empty';p.textContent='还没有已提交的日志。';box.append(p);return;
  }
  rows.slice(0,4).forEach(([k,r])=>{
    const b=document.createElement('button'),time=document.createElement('time'),s=document.createElement('span');
    b.className='hist';time.dateTime=k;time.textContent=k.slice(5).replace('-','/');
    s.textContent=r.saved.trim().split('\n')[0] || '（正文为空）';b.title=k+' · '+s.textContent;b.append(time,s);
    b.onclick=()=>select(k,true);box.append(b);
  });
}
function select(k,scroll=false){
  if(dirty && !saveEdit())return;
  selected=k;cursor=parse(k);
  $('weeklyLink').href='#week/'+k;$('monthlyLink').href='#month/'+k;
  const r=record(),d=parse(k);
  $('pageDate').textContent=pad(d.getMonth()+1)+' 月 '+pad(d.getDate())+' 日';
  $('week').textContent='星期'+'日一二三四五六'[d.getDay()]+' ▾';
  $('week').setAttribute('aria-label',k+'，选择日期');
  entry.value=r.draft??r.saved??'';paperSize();state();renderDays();
  if(scroll && matchMedia('(max-width:680px)').matches)document.querySelector('.intro').scrollIntoView();
}
function refreshRecords(updateEditor=false){
  if(updateEditor && !dirty){
    const r=record(),text=r.draft??r.saved??'';
    if(entry.value!==text){entry.value=text;paperSize();}
  }
  state();renderDays();history();
  window.dispatchEvent(new Event('journal:change'));
}
function saveEdit(){
  const submitted=record().saved!==null;
  const r=submitted?{saved:entry.value,draft:null}:{saved:null,draft:entry.value || null};
  if(!persist(r)){state();return false;}
  if(cleared?.day===selected)cleared=null;
  refreshRecords();return true;
}
entry.addEventListener('input',()=>{dirty=true;paperSize();saveEdit();});
function submit(){
  if(!entry.value.trim()){status('写下工作内容后再提交','error');entry.focus();return;}
  if(persist({saved:entry.value,draft:null})){if(cleared?.day===selected)cleared=null;refreshRecords();}
}
const dialog=$('clearDialog');
let clearTarget=null;
$('clearDay').onclick=()=>{
  if(record().saved===null || blocked)return;
  clearTarget=selected;
  $('clearHint').textContent='将清除 '+selected+' 的正文，并从周、月工作记录中移除这一天。其他日期不变。';
  dialog.returnValue='cancel';dialog.showModal();
};
dialog.querySelector('form').addEventListener('submit',e=>{
  if(e.submitter!==$('confirmClear'))return;
  e.preventDefault();
  dialog.close();
  if(clearTarget!==selected || record().saved===null)return;
  const previous=record();
  if(persist(blank())){
    cleared={day:selected,previous};refreshRecords(true);$('undoClear').focus();
  }
});
$('undoClear').onclick=()=>{
  if(cleared?.day!==selected || record().saved!==null || record().draft!==null)return;
  if(persist(cleared.previous)){cleared=null;refreshRecords(true);$('clearDay').focus();}
};
// The storage event fires in other windows, not the window doing the write.
// Reread the key rather than replaying a potentially superseded event value.
window.addEventListener('storage',e=>{
  if(e.storageArea!==localStorage || (e.key!==null && !e.key.startsWith(dbKey)))return;
  const k=e.key===null?null:e.key.slice(dbKey.length);
  if(k===null || blocked)readNotebook();
  else {try{readDay(k);}catch{blocked=true;}}
  if(k===null || k===cleared?.day)cleared=null;
  if((k===null || k===selected) && dialog.open)dialog.close('cancel');
  refreshRecords(k===null || k===selected);
});
window.addEventListener('pageshow',e=>{
  if(e.persisted){readNotebook();cleared=null;refreshRecords(true);}
});
$('submit').onclick=submit;
entry.onkeydown=e=>{if(!e.isComposing && (e.metaKey||e.ctrlKey) && e.key==='Enter'){e.preventDefault();submit();}};
$('days').onclick=e=>{if(e.target.dataset.date)select(e.target.dataset.date,true);};
$('week').onclick=()=>{cursor=parse(selected);renderDays();const d=$('days').querySelector('.sel');d.focus();};
$('prev').onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()-1,1);renderDays();};
$('next').onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()+1,1);renderDays();};
$('today').onclick=()=>select(today(),true);
$('export').onclick=()=>{
  const content=committed().map(([k,r])=>'## '+k+'\n\n'+r.saved+'\n').join('\n');
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob(['# 行间 · 工作日志\n\n'+content],{type:'text/markdown;charset=utf-8'}));
  a.href=url;a.download='行间-工作日志-'+today()+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};
window.addEventListener('resize',paperSize);
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
select(selected);history();
