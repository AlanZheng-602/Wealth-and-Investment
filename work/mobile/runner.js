// Variables used by Scriptable.
// icon-color: teal; icon-glyph: wallet;
// Wealth&Investment · iPhone 1.2 · includes TweetNaCl.js (public domain)
const fm=FileManager.iCloud(),lf=FileManager.local(),root=fm.joinPath(fm.documentsDirectory(),'WealthData'),cache=lf.joinPath(lf.documentsDirectory(),'WealthCache'),keyName='WealthInvestment.Mobile.v1';
if(!lf.fileExists(cache))lf.createDirectory(cache,true);
const local=n=>lf.joinPath(cache,n),cloud=n=>fm.joinPath(root,n),snapshot='portfolio.txt';
async function keyInput(){const a=new Alert();a.title='连接 Wealth&Investment';a.message='在电脑的「汇率与数据 → iPhone」查看本机配对码。';a.addSecureTextField('配对码');a.addAction('连接');a.addCancelAction('取消');if(await a.presentAlert()<0)return null;return a.textFieldValue(0).replaceAll(' ','').trim()}
const view=new WebView();let closed=false;
const invoke=async(name,...args)=>view.evaluateJavaScript(name+'('+args.map(a=>JSON.stringify(a)).join(',')+')');
function deliver(n){if(!fm.fileExists(root))return false;let p=cloud(n);if(!fm.fileExists(p))fm.writeString(p,lf.readString(local(n)));return true}
async function update(key){let names=lf.listContents(cache).filter(n=>/^tx-[0-9a-f]{32}[.]txt$/.test(n));for(let n of names){try{deliver(n)}catch{}}
let files=names.map(n=>lf.readString(local(n))), candidates=[];
let versions=[];
try{versions=fm.listContents(root).filter(n=>/^wi-[0-9]{12}-[0-9]{10}-[0-9]{14}[.]txt$/.test(n)).sort().reverse().slice(0,2)}catch{}
async function readCloud(n){try{
  let path=cloud(n);if(!fm.fileExists(path))return null;
  await Promise.race([fm.downloadFileFromiCloud(path),new Promise((_,reject)=>Timer.schedule(7000,false,()=>reject(Error('timeout'))))]);
  return {blob:fm.readString(path),source:n===snapshot?'云盘原文件':'云盘版本文件'}
}catch{return null}}
candidates=(await Promise.all([...versions,snapshot].map(readCloud))).filter(Boolean);
if(lf.fileExists(local(snapshot)))candidates.push({blob:lf.readString(local(snapshot)),source:'本机缓存'});
if(!candidates.length)throw Error('请等待 iCloud 同步第一份资产快照，然后重新打开。');
let index=await invoke('chooseSnapshot',key,candidates,files);
if(index<0||!candidates[index])throw Error('没有可解密的快照，请检查 iCloud 下载状态和配对。');
if(candidates[index].source!=='本机缓存')lf.writeString(local(snapshot),candidates[index].blob)
}
async function main(){let key=Keychain.contains(keyName)?Keychain.get(keyName):await keyInput();if(!key)return;await view.loadHTML(__HTML__);
try{await update(key)}catch(e){let a=new Alert();a.title='尚未连接';a.message=e.message;a.addAction('稍后重试');a.addDestructiveAction('重新配对');if(await a.presentAlert()===1&&Keychain.contains(keyName))Keychain.remove(keyName);return}
Keychain.set(keyName,key);
async function listen(){while(!closed){let cmd;try{cmd=await view.evaluateJavaScript('receive(completion)',true)}catch{return}if(!cmd||closed)return;try{if(cmd.cmd==='refresh'){await update(key);continue}if(cmd.cmd!=='save'||!/^[0-9a-f]{32}$/.test(cmd.t.id))throw Error('invalid');let n='tx-'+cmd.t.id+'.txt';lf.writeString(local(n),cmd.blob);let sent=false;try{sent=deliver(n)}catch{}await invoke('done',cmd.t,sent?'已写入云盘目录 · 待电脑确认':'已存本机 · 请联网后点刷新')}catch{await invoke('fail','读写未完成，请刷新核对，再决定是否补记。')}}}
let task=listen();await view.present(true);closed=true}
await main();Script.complete();
