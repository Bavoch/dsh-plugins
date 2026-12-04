const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
// Exercise the registered component's scoped styles; animation is verified separately with real React.
const source=fs.readFileSync(require('node:path').join(__dirname, '../plugins/dsh-concise-replies/client.js'),'utf8');
assert.match(fs.readFileSync(require('node:path').join(__dirname, '../plugins/dsh-concise-replies/index.js'),'utf8'), /foldedReplies: 'all'/);
const components={};let styles='';
const React={createElement:(tag,props,...children)=>({tag,props:props||{},children}),Fragment:'fragment',useState:value=>[value,()=>{}],useRef:()=>({current:null}),useLayoutEffect(){},useEffect(){},useId:()=> 'test-seat',useMemo:f=>f(),useSyncExternalStore:(_sub,get)=>get()};
const ctx={uiConversation:{events:{register(){}}},effect:f=>f(),locale:{register:()=>()=>{}},slots:{inject:(_n,f)=>f(),register:(config,fn)=>{components[config.key||config.id]=fn;return ()=>{}}}};
vm.runInNewContext(source,{window:{__ModuleLoader__:{load:({factory})=>factory(n=>n==='react'?React:n==='react-dom'?{}:{Button:'button',IconClockOutlineRegular:'span',TextShimmer:({children})=>children}).apply(ctx)}},document:{documentElement:{lang:'zh'},createElement:()=>({dataset:{},set textContent(v){styles=v;}}),head:{append(){}}},CSS:{escape:s=>s},Intl,URL,Set,Map});
let turn,assistant=[],calls=[],pending;
const snapshots={timeline:{turns:{get:()=>turn},turnOrder:[1]},locations:{getStep:(_turn,step)=>assistant.flatMap((a,i)=>a.step===step?['a'+i]:[])},nodes:{get:key=>({kind:'assistant-step',data:assistant[Number(key.slice(1))]}),turnDataSource:(_t,kind)=>({subscribe:()=>()=>{},getSnapshot:()=>kind==='assistant-step'?assistant:kind==='tool-call'?calls:[]})}};
const props={node:{data:{turn:1}},useChat:f=>f(snapshots),useProjection:(k,f)=>f(k==='userQuestions'?{active:[]}:undefined),useSessionStatus:f=>f(new Map([['test',{pendingInteraction:pending?{kind:pending}:undefined}]])),sessionId:'test',inspectCall(){},t:k=>k};
function html(node){if(node==null||node===false)return '';if(Array.isArray(node))return node.map(html).join('');if(typeof node==='string'||typeof node==='number')return String(node).replaceAll('&','&amp;').replaceAll('<','&lt;');if(typeof node.tag==='function')return html(node.tag({...node.props,children:node.children}));if(node.tag==='fragment')return node.children.map(html).join('');const attrs=Object.entries(node.props).filter(([k,v])=>k!=='children'&&k!=='key'&&typeof v!=='function'&&v!==undefined).map(([k,v])=>` ${k}="${String(v).replaceAll('"','&quot;')}"`).join('');return `<${node.tag}${attrs}>${node.tag==='style'?node.children.join(''):node.children.map(html).join('')}</${node.tag}>`;}
const summary=()=>html(components['turn-process'](props));
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.DSH_TEST_CHROMIUM ? {executablePath:process.env.DSH_TEST_CHROMIUM} : {})});try{
const page=await browser.newPage();let checks=0;
for(const width of [640,1280]){
 props.node.data.answerStep=undefined;await page.setViewportSize({width,height:700});turn={status:'open',steps:[{step:1,status:'open',data:new Map()}]};assistant=[{step:1,status:'running',blocks:[{kind:'text',text:'第一段内容。'}]}];calls=[];pending=undefined;
 await page.setContent(`<style>${styles}</style><main data-chat-flow><div id="status" data-chat-flow-kind="turn-process" data-chat-turn="1">${summary()}</div><article data-chat-flow-kind="assistant-step" data-chat-turn="1" data-chat-node-key="a0"><div data-text-interaction-source><p id="first" tabindex="0">第一段内容。</p><a href="#file">文件链接</a><pre><code>const answer = 42;</code></pre></div></article><div data-chat-flow-kind="tool-call" data-chat-turn="1">工具详情</div></main><section data-chat-flow><article id="other" data-chat-flow-kind="assistant-step" data-chat-turn="2">其他会话</article></section>`);
 const first=await page.$('#first');
 for(const phase of ['append','tool','next-step','question','completed','aborted']){
  if(phase==='append'){assistant[0].blocks[0].text+='\n\n第二段'+ '连续文字'.repeat(100);await page.locator('#first').evaluate((el,text)=>el.append(document.createTextNode(text)),assistant[0].blocks[0].text.slice(6));}
  if(phase==='tool')calls=[{root:{step:1,callId:'c1',name:'read',phase:'start',time:1}}];
  if(phase==='next-step'){assistant[0].status='completed';calls=[];turn.steps.push({step:2,status:'open',data:new Map()});assistant.push({step:2,blocks:[{kind:'text',text:'第三段继续回复。'}]});await page.locator('main').evaluate(el=>el.insertAdjacentHTML('beforeend','<article data-chat-flow-kind="assistant-step" data-chat-turn="1" data-chat-node-key="a1">第三段继续回复。</article><article id="reasoning" data-chat-flow-kind="assistant-step" data-chat-turn="1" data-chat-node-key="a1" data-chat-group-part="reasoning">内部过程长文</article>'));}
  if(phase==='question')pending='approval';
  if(phase==='completed'||phase==='aborted'){pending=undefined;turn.status='closed';turn.start={time:1};turn.end={time:2,data:{reason:{kind:phase==='completed'?'completed':'aborted'}}};props.node.data.answerStep=phase==='completed'?2:undefined;}
  await page.locator('#status').evaluate((el,markup)=>{el.innerHTML=markup;},summary());
  assert.equal(await first.isVisible(),false,`full progress exposed at ${width}/${phase}`);
  if(turn.status==='open'){assert(await page.locator('[data-dsh-reply-feed]').isVisible());const text=await page.locator('[data-dsh-reply-feed]').innerText(); assert(text.includes('第一段内容。')); if(phase==='next-step'||phase==='question') assert(text.indexOf('第三段继续回复。') > text.indexOf('第一段内容。'),'progress order');}
  else {assert.equal(await page.locator('[data-dsh-reply-feed]').count(),0);assert.equal(await page.locator('[data-chat-node-key="a1"]:not([data-chat-group-part="reasoning"])').isVisible(),phase==='completed');assert.equal(await page.locator('#reasoning').isVisible(),false);assert.equal(await page.locator('main > [data-chat-flow-kind="assistant-step"]:visible').count(),phase==='completed'?1:0);}
  assert(await page.locator('#other').isVisible(),'parallel session affected');
  assert.equal(await page.locator('[data-dsh-execution-update]').count(),0,'duplicate preview');
  assert.equal(await page.locator('main > [data-chat-flow-kind="tool-call"]').isVisible(),false,'process detail leaked');
  checks++;
 }
 assert((await first.textContent()).includes('连续文字'.repeat(100)),'public reply truncated');

}
console.log(`PASS: ${checks} headless render transitions; bounded progress retention, hidden full transcript, tool/step/wait/final/stop transitions, narrow/wide layout, parallel scope and no duplicate preview.`);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
