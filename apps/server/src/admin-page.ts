/** The internal admin console: one self-contained page that talks to /admin/api. */
export const ADMIN_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Admin console</title>
<style>
  :root{color-scheme:dark;--bg:#0B0D10;--surface:#15181D;--raised:#1D2128;--border:#2A2F38;--text:#F2F4F7;--dim:#9AA3B2;--accent:#F5A524;--pos:#3DDC97;--neg:#FF5A5F}
  *{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,sans-serif}
  header{display:flex;gap:12px;align-items:center;padding:14px 20px;border-bottom:1px solid var(--border);flex-wrap:wrap}
  h1{font-size:18px;margin:0 auto 0 0} h2{font-size:16px;margin:0 0 10px}
  nav{display:flex;gap:6px;flex-wrap:wrap;padding:12px 20px}
  button{font:inherit;background:var(--raised);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:7px 12px;cursor:pointer;min-height:36px}
  button:hover{border-color:var(--accent)} button[aria-pressed=true]{background:var(--accent);color:#1A1203;border-color:var(--accent);font-weight:700}
  button.danger{border-color:var(--neg)} button.ok{border-color:var(--pos)}
  input{font:inherit;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:7px 10px;min-height:36px}
  main{padding:8px 20px 40px;max-width:1100px}
  table{border-collapse:collapse;width:100%} th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border);vertical-align:middle}
  th{color:var(--dim);font-weight:600;font-size:13px} .dim{color:var(--dim)} .pos{color:var(--pos)} .neg{color:var(--neg)}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
  .state{display:flex;justify-content:space-between;align-items:center;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px 10px}
  #msg{padding:0 20px;min-height:22px} .wrap{overflow-x:auto}
</style></head><body>
<header><h1>Admin console</h1>
  <label class="dim" for="token">Admin token</label>
  <input id="token" type="password" autocomplete="off" placeholder="token">
  <button id="save">Use token</button>
</header>
<nav id="nav"></nav><div id="msg" role="status" class="dim"></div><main id="main"></main>
<script>
const TABS=['States','Users','Withdrawals','Reports','Tables','Groups','Reconcile','Audit'];let tab='States';
const $=(s)=>document.querySelector(s);const esc=(v)=>String(v??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=(c)=>(c<0?'-':'')+'$'+(Math.abs(c)/100).toFixed(2);
const token=()=>sessionStorage.getItem('adminToken')||'';
async function api(method,path,body){const r=await fetch('/admin/api'+path,{method,headers:{'x-admin-token':token(),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  const j=await r.json().catch(()=>null);if(!r.ok)throw new Error(j&&j.error?j.error.message:'Request failed ('+r.status+')');return j;}
function say(t,bad){const m=$('#msg');m.textContent=t;m.className=bad?'neg':'dim';}
async function run(fn){try{await fn();}catch(e){say(e.message,true);}}
function nav(){$('#nav').innerHTML=TABS.map((t)=>'<button data-tab="'+t+'" aria-pressed="'+(t===tab)+'">'+t+'</button>').join('');}
const views={
  async States(){const s=await api('GET','/states');
    return '<h2>State switches</h2><p class="dim">Switching a state off removes seated players in that state at once and returns their chips. No app release is needed.</p><div class="grid">'+
      s.map((x)=>'<div class="state"><span>'+esc(x.code)+' <span class="dim">'+esc(x.name)+'</span></span><button data-act="state" data-code="'+esc(x.code)+'" data-on="'+(!x.enabled)+'" class="'+(x.enabled?'ok':'danger')+'">'+(x.enabled?'On':'Off')+'</button></div>').join('')+'</div>';},
  async Users(){const q=sessionStorage.getItem('q')||'';const u=await api('GET','/users?q='+encodeURIComponent(q));
    return '<h2>Users</h2><p><input id="q" value="'+esc(q)+'" placeholder="username, name or last 4 digits"> <button data-act="search">Search</button></p><div class="wrap"><table><tr><th>User</th><th>Phone</th><th>Identity</th><th>State</th><th>Balance</th><th>Held</th><th>Status</th><th></th></tr>'+
      u.map((x)=>'<tr><td>'+esc(x.user.displayName)+' <span class="dim">@'+esc(x.user.username)+'</span></td><td>…'+esc(x.phoneLast4)+'</td><td>'+esc(x.identity)+'</td><td>'+esc(x.state||'—')+'</td><td>'+money(x.balance)+'</td><td>'+money(x.held)+'</td><td class="'+(x.status==='active'?'pos':'neg')+'">'+esc(x.status)+'</td><td>'+
        (x.status==='active'?'<button class="danger" data-act="suspend" data-id="'+esc(x.user.id)+'">Suspend</button>':'<button class="ok" data-act="unsuspend" data-id="'+esc(x.user.id)+'">Lift</button>')+
        (x.socialStatus==='muted'?' <button class="ok" data-act="unmute" data-id="'+esc(x.user.id)+'">Allow posting</button>':'')+
        ' <button data-act="hold" data-id="'+esc(x.user.id)+'">Hold funds</button>'+(x.held>0?' <button data-act="release" data-id="'+esc(x.user.id)+'">Release</button>':'')+'</td></tr>').join('')+'</table></div>';},
  async Withdrawals(){const w=await api('GET','/withdrawals');
    return '<h2>Withdrawals in review</h2>'+(w.length?'<div class="wrap"><table><tr><th>User</th><th>Amount</th><th>Fee</th><th>Speed</th><th>Requested</th><th>Why in review</th><th></th></tr>'+
      w.map((x)=>'<tr><td>'+esc(x.user.displayName)+'</td><td>'+money(x.amount)+'</td><td>'+money(x.fee)+'</td><td>'+esc(x.speed)+'</td><td>'+new Date(x.requestedAt).toLocaleString()+'</td><td>'+esc(x.reviewReason||'')+'</td><td><button class="ok" data-act="approve" data-id="'+esc(x.id)+'">Approve</button> <button class="danger" data-act="reject" data-id="'+esc(x.id)+'">Reject</button></td></tr>').join('')+'</table></div>':'<p class="dim">Nothing waiting.</p>');},
  async Reports(){const r=await api('GET','/reports');
    return '<h2>Reports</h2><p class="dim">One row per story, message or person reported. The words are as the reporters saw them. A story reported by three people is hidden until it is decided here. Mute takes the content down and stops its author posting; it does not touch play or money. Every decision goes to the audit log.</p>'+(r.length?'<div class="wrap"><table><tr><th>First reported</th><th>What</th><th>About</th><th>Reported words</th><th>Reasons</th><th>Reports</th><th></th></tr>'+
      r.map((x)=>'<tr><td>'+new Date(x.firstAt).toLocaleString()+'</td><td>'+esc(x.kind)+(x.hidden?' <span class="neg">(hidden)</span>':'')+'</td><td>'+(x.subject?esc(x.subject.displayName)+' <span class="dim">@'+esc(x.subject.username)+'</span>'+(x.subjectSocialStatus==='muted'?' <span class="neg">(muted)</span>':''):'—')+'</td><td>'+esc(x.content)+(x.notes.length?'<br><span class="dim">Notes: '+x.notes.map(esc).join(' · ')+'</span>':'')+'</td><td>'+x.reasons.map(esc).join(', ')+'</td><td>'+x.reporters+'</td><td>'+
        '<button data-act="report-dismiss" data-id="'+esc(x.id)+'">Dismiss</button>'+(x.kind==='user'?'':' <button class="danger" data-act="report-remove" data-id="'+esc(x.id)+'">Remove</button>')+' <button class="danger" data-act="report-mute" data-id="'+esc(x.id)+'">Mute from posting</button></td></tr>').join('')+'</table></div>':'<p class="dim">Nothing waiting.</p>');},
  async Tables(){const t=await api('GET','/tables');
    return '<h2>Live tables</h2>'+(t.length?'<div class="wrap"><table><tr><th>Table</th><th>Group</th><th>Game</th><th>Blinds</th><th>Seated</th><th>Hands</th><th></th></tr>'+
      t.map((x)=>'<tr><td>'+esc(x.config.name)+'</td><td>'+esc(x.groupName)+'</td><td>'+esc(x.config.game)+'</td><td>'+money(x.config.smallBlind)+' / '+money(x.config.bigBlind)+'</td><td>'+x.seated+'/'+x.config.seats+'</td><td>'+x.handsPlayed+'</td><td><button class="danger" data-act="close" data-id="'+esc(x.id)+'">Close</button></td></tr>').join('')+'</table></div>':'<p class="dim">No tables open.</p>');},
  async Groups(){const g=await api('GET','/groups');
    return '<h2>Groups</h2><p class="dim">Closing a group closes its tables, returns all chips and hides it. Members and hand history are kept, so it can be reopened.</p><div class="wrap"><table><tr><th>Group</th><th>Who can join</th><th>Members</th><th>Live tables</th><th>Hands</th><th>Status</th><th></th></tr>'+
      g.map((x)=>'<tr><td>'+esc(x.name)+(x.isDefault?' <span class="dim">(main room)</span>':'')+'</td><td>'+esc(x.privacy)+'</td><td>'+x.memberCount+'</td><td>'+x.liveTables+'</td><td>'+x.handsPlayed+'</td><td class="'+(x.closedAt?'neg':'pos')+'">'+(x.closedAt?'closed: '+esc(x.closedReason||''):'open')+'</td><td>'+
        (x.isDefault?'':x.closedAt?'<button class="ok" data-act="reopen-group" data-id="'+esc(x.id)+'">Reopen</button>':'<button class="danger" data-act="close-group" data-id="'+esc(x.id)+'">Close</button>')+'</td></tr>').join('')+'</table></div>';},
  async Reconcile(){const r=await api('GET','/reconcile');
    return '<h2>Ledger check</h2><p class="'+(r.ok?'pos':'neg')+'">'+(r.ok?'All accounts balance and every table matches its escrow.':'Problems found:')+'</p><ul>'+r.problems.map((p)=>'<li>'+esc(p)+'</li>').join('')+'</ul>';},
  async Audit(){const a=await api('GET','/audit');
    return '<h2>Audit log</h2><div class="wrap"><table><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr>'+
      a.map((x)=>'<tr><td>'+new Date(x.at).toLocaleString()+'</td><td>'+esc(x.actor)+'</td><td>'+esc(x.action)+'</td><td>'+esc(x.target)+'</td><td>'+esc(x.detail)+'</td></tr>').join('')+'</table></div>';},
};
async function render(){nav();await run(async()=>{$('#main').innerHTML=await views[tab]();say('');});}
document.addEventListener('click',(e)=>{const b=e.target.closest('button');if(!b)return;
  if(b.id==='save'){sessionStorage.setItem('adminToken',$('#token').value);render();return;}
  if(b.dataset.tab){tab=b.dataset.tab;render();return;}
  const id=b.dataset.id,act=b.dataset.act;if(!act)return;
  run(async()=>{
    if(act==='state')await api('POST','/states/'+b.dataset.code,{enabled:b.dataset.on==='true'});
    if(act==='search')sessionStorage.setItem('q',$('#q').value);
    if(act==='suspend'){const reason=prompt('Reason for the suspension (shown to the user):');if(!reason)return;await api('POST','/users/'+id+'/suspend',{reason});}
    if(act==='unsuspend')await api('POST','/users/'+id+'/unsuspend',{});
    if(act==='hold'){const amt=prompt('Amount to hold, in dollars:');const reason=amt&&prompt('Reason:');if(!amt||!reason)return;await api('POST','/users/'+id+'/hold',{amount:Math.round(parseFloat(amt)*100),reason});}
    if(act==='release')await api('POST','/users/'+id+'/release',{});
    if(act==='unmute')await api('POST','/users/'+id+'/social-status',{status:'ok'});
    if(act==='report-dismiss')await api('POST','/reports/'+id,{action:'dismiss'});
    if(act==='report-remove'){const reason=prompt('Reason for removing:');if(!reason)return;await api('POST','/reports/'+id,{action:'remove',reason});}
    if(act==='report-mute'){const reason=prompt('Reason for muting this person from posting:');if(!reason)return;await api('POST','/reports/'+id,{action:'mute',reason});}
    if(act==='approve')await api('POST','/withdrawals/'+id,{approve:true});
    if(act==='reject'){const reason=prompt('Reason for rejecting:');if(!reason)return;await api('POST','/withdrawals/'+id,{approve:false,reason});}
    if(act==='close-group'){const reason=prompt('Reason for closing this group:');if(!reason)return;await api('POST','/groups/'+id+'/close',{reason});}
    if(act==='reopen-group')await api('POST','/groups/'+id+'/reopen',{});
    if(act==='close'){if(!confirm('Close this table and return all chips?'))return;await api('POST','/tables/'+id+'/close',{});}
    await render();});});
$('#token').value=token();render();
</script></body></html>`;
