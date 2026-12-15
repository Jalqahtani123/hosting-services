export const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DriftPVP fallback</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#09090b;color:#e4e4e7;font:15px/1.4 system-ui,sans-serif;padding:16px;max-width:760px;margin-inline:auto}
h1{font-size:20px;margin:0 0 4px}p.sub{margin:0 0 16px;color:#a1a1aa;font-size:13px}
.card{background:#18181b;border:1px solid #27272a;border-radius:14px;padding:14px;margin-bottom:10px}
.top{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.name{font-weight:700;word-break:break-all}.badge{font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px}
.run{background:#14532d;color:#86efac}.off{background:#3f3f46;color:#d4d4d8}.bad{background:#7f1d1d;color:#fca5a5}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:10px 0;font-size:13px;color:#a1a1aa}.meta b{display:block;color:#e4e4e7;font-size:14px}
.btns{display:flex;gap:8px}button{flex:1;min-height:44px;border:0;border-radius:10px;font-weight:700;font-size:14px;color:#fff;background:#3f3f46;cursor:pointer}
button.go{background:#15803d}button.stop{background:#b91c1c}button.re{background:#1d4ed8}button:disabled{opacity:.4;cursor:default}
#msg{position:sticky;top:8px;margin-bottom:10px;padding:10px 12px;border-radius:10px;background:#1e3a8a;display:none}#msg.err{background:#7f1d1d}
.empty{color:#a1a1aa;text-align:center;padding:30px 0}
</style></head><body>
<h1>Emergency server control</h1>
<p class="sub">Use this only while the main website is down. It talks straight to Docker. <span id="count"></span></p>
<div id="msg" role="status"></div><div id="list"><div class="empty">Loading...</div></div>
<script>
const $=id=>document.getElementById(id);
function say(t,err){const m=$('msg');m.textContent=t;m.className=err?'err':'';m.style.display='block';clearTimeout(say.t);say.t=setTimeout(()=>m.style.display='none',6000)}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
async function act(name,action,btn){
  if(action==='stop'&&!confirm('Stop '+name+'? Players will be kicked.'))return;
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{const r=await fetch('/api/containers/'+encodeURIComponent(name)+'/'+action,{method:'POST',headers:{'X-Requested-With':'fallback'}});
    const j=await r.json();if(!r.ok)throw new Error(j.error||'Failed');say(name+': '+action+' done')}
  catch(e){say(e.message,true)}
  load()}
function card(s){
  const c=el('div','card'),top=el('div','top');
  top.append(el('span','name',s.name.replace('driftpvp_customer_','')),el('span','badge '+(s.running?'run':s.state==='exited'||s.state==='created'?'off':'bad'),s.state));
  const meta=el('div','meta'),u=el('div');u.append('Uptime',el('b','',s.uptime));
  const m=el('div');m.append('Memory',el('b','',s.memory+(s.memoryLimit?' / '+s.memoryLimit:'')));meta.append(u,m);
  const b=el('div','btns');
  for(const [a,l,k] of [['start','Start','go'],['stop','Stop','stop'],['restart','Restart','re']]){
    const x=el('button',k,l);x.disabled=(a==='start'&&s.running)||(a==='stop'&&!s.running);x.onclick=()=>act(s.name,a,x);b.append(x)}
  c.append(top,meta,b);return c}
async function load(){
  try{const r=await fetch('/api/containers');const j=await r.json();if(!r.ok)throw new Error(j.error||'Failed');
    const list=$('list');list.replaceChildren();
    if(!j.servers.length)list.append(el('div','empty','No driftpvp_customer_* containers found.'));
    j.servers.forEach(s=>list.append(card(s)));
    $('count').textContent=j.servers.filter(s=>s.running).length+' of '+j.servers.length+' running.'}
  catch(e){say(e.message,true)}}
load();setInterval(()=>{if(!document.hidden&&!document.querySelector('button:disabled[class]'))load()},10000);
</script></body></html>`;
