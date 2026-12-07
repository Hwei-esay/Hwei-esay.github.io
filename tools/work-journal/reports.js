'use strict';
// Hash routes keep the notebook's original file URL and local storage.
(() => {
  const weekDay = d => '星期'+'日一二三四五六'[d.getDay()];
  const shift = (d,n) => {const copy=new Date(d);copy.setDate(copy.getDate()+n);return copy;};
  function bounds(mode,k){
    const d=parse(k);
    if(mode==='week'){
      const first=shift(d,-((d.getDay()+6)%7));
      return [key(first),key(shift(first,6))];
    }
    const first=new Date(d),last=new Date(d);first.setDate(1);last.setMonth(d.getMonth()+1,0);
    return [key(first),key(last)];
  }
  function dateLabel(k,year=false){
    const d=parse(k);
    return (year?d.getFullYear()+' 年 ':'')+(d.getMonth()+1)+' 月 '+d.getDate()+' 日';
  }
  function rangeLabel(mode,lo,hi){
    if(mode==='month'){const d=parse(lo);return d.getFullYear()+' 年 '+(d.getMonth()+1)+' 月';}
    return dateLabel(lo,true)+' — '+dateLabel(hi,lo.slice(0,4)!==hi.slice(0,4));
  }
  const route=(mode,k)=>'#'+mode+'/'+k;
  const make=(tag,txt,cls)=>{const el=document.createElement(tag);el.textContent=txt;if(cls)el.className=cls;return el;};
  let downloadURL=null;
  function clearDownload(){
    if(downloadURL)URL.revokeObjectURL(downloadURL);
    downloadURL=null;$('reportDownload').hidden=true;$('reportDownload').removeAttribute('href');
  }
  function draw(){
    const match=/^#(week|month)(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(location.hash);
    const mode=match?.[1]??'day';
    const anchor=match?.[2] && key(parse(match[2]))===match[2]?match[2]:selected;
    for(const [id,type] of [['dailyLink','day'],['weeklyLink','week'],['monthlyLink','month']]){
      const a=$(id);
      if(type===mode)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
      if(type!=='day')a.href=route(type,mode==='day'?selected:anchor);
    }
    clearDownload();
    $('dayView').hidden=mode!=='day';$('reportView').hidden=mode==='day';
    if(mode==='day'){document.title='行间 · 工作日志';paperSize();return;}
    const isWeek=mode==='week',unit=isWeek?'周':'月',title=unit+'工作记录';
    document.title=title+' · 行间';
    const [lo,hi]=bounds(mode,anchor),period=rangeLabel(mode,lo,hi);
    const all=blocked?[]:committed(),rows=all.filter(([k])=>k>=lo && k<=hi).reverse();
    $('reportEnglish').textContent=isWeek?'WEEKLY JOURNAL':'MONTHLY JOURNAL';
    $('reportTitle').textContent=title;$('reportSeal').textContent=unit+'录';
    $('rangeTitle').textContent=period;
    $('reportCount').textContent=blocked?'本地记录不可用':'已提交 '+rows.length+' 天';
    const pages=$('reportEntries');pages.replaceChildren();
    for(const [k,r] of rows){
      const article=document.createElement('section');article.className='reading-entry';
      const heading=make('h3',''),dt=make('time',dateLabel(k));dt.dateTime=k;
      heading.append(dt,make('small',weekDay(parse(k))));
      article.append(heading,make('p',r.saved,'reading-text'));pages.append(article);
    }
    if(!rows.length){
      const empty=make('div','','report-empty');
      empty.append(make('h3',blocked?'无法读取本地日志':'这一'+unit+'还没有已提交的日志'),
        make('p',blocked?'请在原浏览器中打开笔记本，确认本地存储可用。':'在「写日志」中提交后，正文就会出现在这里。'));
      pages.append(empty);
    }else{
      const source=['# '+title,lo+' 至 '+hi,...rows.map(([k,r])=>'## '+k+' '+weekDay(parse(k))+'\n\n'+r.saved)].join('\n\n')+'\n';
      downloadURL=URL.createObjectURL(new Blob([source],{type:'text/markdown;charset=utf-8'}));
      const a=$('reportDownload');a.download=title+'_'+lo+'_'+hi+'.md';a.href=downloadURL;a.hidden=false;
    }
    const first=parse(lo);
    function adjacent(n){const d=new Date(first);if(isWeek)d.setDate(d.getDate()+7*n);else d.setMonth(d.getMonth()+n);return key(d);}
    for(const [id,txt,k] of [['earlier','← 上'+unit,adjacent(-1)],['present','本'+unit,today()],['later','下'+unit+' →',adjacent(1)]]){
      $(id).href=route(mode,k);$(id).textContent=txt;
    }
    $('periodIndexTitle').textContent=(isWeek?'周':'月')+'目录  /  INDEX';
    const periods=new Map();
    for(const [k] of all){const [a,b]=bounds(mode,k);
      if(!periods.has(a))periods.set(a,{end:b,count:0});periods.get(a).count++;
    }
    const index=$('periodIndex');index.replaceChildren();
    for(const [k,{end,count}] of periods){
      const d=parse(k),short=isWeek?k.replaceAll('-','.')+' — '+(end.slice(0,4)===k.slice(0,4)?end.slice(5):end).replaceAll('-','.'):
        d.getFullYear()+' 年 '+(d.getMonth()+1)+' 月';
      const a=make('a','','index-row');a.href=route(mode,k);
      if(k===lo)a.setAttribute('aria-current','true');
      a.append(make('span',short),make('small',count+' 天'));index.append(a);
    }
    if(!periods.size)index.append(make('p',blocked?'暂不可用':'暂无归档','empty'));
  }
  window.addEventListener('journal:change',()=>{if(!$('reportView').hidden)draw();});
  window.addEventListener('hashchange',()=>{draw();window.scrollTo(0,0);if(!$('reportView').hidden)$('reportTitle').focus({preventScroll:true});});
  draw();
})();
