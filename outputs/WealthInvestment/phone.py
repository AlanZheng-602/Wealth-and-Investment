"""One PC publishes encrypted snapshots. Each phone entry is immutable."""
from pathlib import Path
from contextlib import closing
import base64,sys,sqlite3,json,datetime as dt,os,secrets,threading,re,copy,time
from decimal import Decimal
from sync import now,today
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'vendor'))
mutex=threading.RLock()
message='尚未启用'
def ensure(c):
    c.execute('create table if not exists mobile_config(folder text,secret text,enabled int)')
    c.execute('create table if not exists mobile_seen(id text primary key,result text,stamp text)')
def config(c):return c.execute('select * from mobile_config limit 1').fetchone()
CONTAINER='iCloud~dk~simonbs~Scriptable'
def script_folder(path):
    folder=Path(path).expanduser()
    if folder.name.lower()=='iclouddrive':folder=folder/'Scriptable'
    if folder.name.lower()=='scriptable':
        native=folder.with_name(CONTAINER)
        if native.is_dir():return native
    return folder
def default_folder():return script_folder(Path.home()/'iCloudDrive')
def status(db):
    with closing(sqlite3.connect(db)) as c:
        ensure(c);r=config(c);f=Path(r[0]) if r else default_folder()
        return dict(path=str(f),found=f.is_dir(),enabled=bool(r and r[2]),message=message,history=c.execute('select stamp,result from mobile_seen order by rowid desc limit 8').fetchall())
def require(ok,msg):
    if not ok:raise ValueError(msg)
def write(path,txt):
    temp=path.with_name('.'+secrets.token_hex(10)+'.tmp');temp.write_text(txt,encoding='utf8');os.replace(temp,path)
def publish(root,box,data):
    blob=pack(box,data)
    name=f"wi-{data['rev']:012d}-{len(data['ack']):010d}-{data['stamp'].translate(str.maketrans('','','- :'))}.txt"
    write(root/name,blob)
    write(root/'portfolio.txt',blob)
    versions=sorted(p for p in root.glob('wi-*.txt') if re.fullmatch(r'wi-[0-9]{12}-[0-9]{10}-[0-9]{14}.txt',p.name))
    for old in versions[:-3]:
        try:
            if unpack(box,old.read_text(encoding='utf8'))['kind']=='portfolio':old.unlink()
        except Exception:pass
def configure(db,p):
    global message
    with mutex,closing(sqlite3.connect(db)) as c,c:
        ensure(c);r=config(c);act=p['action']
        if act=='pause':
            c.execute('update mobile_config set enabled=0');message='已暂停，云端既有文件仍保留';return {}
        if act=='enable':
            folder=script_folder(p['folder'].strip().strip('"'))
            require(folder.is_absolute() and folder.name.lower() in ('scriptable',CONTAINER.lower()) and folder.is_dir(),'未找到 Scriptable，请从 iCloud 云盘复制 Scriptable 文件夹路径')
            folder=folder.resolve();target=folder/'WealthMobile.js';src=(ROOT/'WealthMobile.js').read_bytes()
            require(not target.exists() or target.read_bytes()==src,'已有同名脚本，请备份并移走旧版后再启用')
            if not r:require(not (folder/'WealthData'/'portfolio.txt').exists(),'发现其他账本，请先核对 iCloud 账户')
            if not target.exists():target.write_bytes(src)
            secret=r[1] if r else base64.b64encode(secrets.token_bytes(32)).decode()
            c.execute('delete from mobile_config');c.execute('insert into mobile_config values(?,?,1)',(str(folder),secret));c.commit()
        if act=='key':
            require(r and r[2],'请先开启同步');return {'key':r[1]}
        require(act in ['enable','refresh'],'未知操作')
        cycle(db,True);return status(db)
def pack(box,v):return base64.b64encode(bytes(box.encrypt(json.dumps(v,ensure_ascii=False,separators=(',',':')).encode()))).decode()
def unpack(box,s):return json.loads(box.decrypt(base64.b64decode(s,validate=True)))
def summary(c,rev,s):
    def select(a,fields):return {k:a[k] for k in fields.split() if k in a}
    return dict(kind='portfolio',rev=rev,stamp=now(),fx=s['fx'],start=s['start'],accounts=[select(a,'id type name cur amount qty nav cost end born code') for a in s['accounts'] if a['active']],stocks=[dict(select(a,'name total cash hold sync'),date=a['trend'][-1][0],pnl=a['trend'][-1][2]) for a in s['stocks']],events=[select(e,'id date type label amount cur cat memo') for e in s['events'] if not e.get('void')][-80:],days=list(reversed(c.execute('select day,total from daily order by day desc limit 60').fetchall())),ack=dict(c.execute('select id,result from mobile_seen')))
def apply_entry(s,t):
    require(t['kind']=='entry' and t['type'] in ['收入','支出'],'类型无效')
    a=next((x for x in s['accounts'] if x['id']==t['account']),None)
    require(a and a['active'] and a['type'] in ['现金','储蓄'] and a['cur']==t['cur'] and a['name']==t['name'],'账户已变化，请核对')
    d=dt.date.fromisoformat(t['date']).isoformat();require(max(a['born'],s['start'])<=d<=today(),'日期超出范围')
    require(not any(e['date']>d and not e.get('void') and any(y['id']==a['id'] for y in e['changes']) for e in s['events']),'已有更晚流水，请在电脑核对补录')
    require(type(t['cents']) is int and 0<t['cents']<=10**12,'金额无效');value=Decimal(t['cents'])/100;inc=t['type']=='收入';balance=Decimal(str(a['amount']))+(value if inc else -value)
    require(balance>=0,'余额不足，请核对');before=copy.deepcopy(a);a['amount']=float(balance);a['time']=now();m=float(value);fx=next((r[1] for r in reversed(s['rates']) if r[0]<=d),s['fx']);v=m*(fx if a['cur']=='HKD' else 1)
    s['events'].append(dict(id=t['id'],date=d,time=now(),source='iPhone',type=t['type'],amount=m,fee=0,cur=a['cur'],label=a['name'],cat=str(t['cat'])[:30],memo=str(t['memo'])[:150],fx=fx,income=v if inc else 0,expense=0 if inc else v,changes=[dict(id=a['id'],before=before,after=copy.deepcopy(a))]))
def cycle(db,force=False):
    global message
    from app import load,put
    with mutex,closing(sqlite3.connect(db,timeout=12)) as c:
        ensure(c);r=config(c)
        if not r or not r[2]:return
        from nacl.secret import SecretBox
        box=SecretBox(base64.b64decode(r[1]));folder=Path(r[0]);require(folder.is_dir(),'未找到 iCloud 文件夹');root=folder/'WealthData';root.mkdir(exist_ok=True);pending=[];bad=0
        seen=set(x[0] for x in c.execute('select id from mobile_seen'))
        for path in root.glob('tx-*.txt'):
            uid=path.stem[3:];
            if uid in seen:continue
            try:
                require(re.fullmatch('[0-9a-f]{32}',uid) and path.stat().st_size<16000,'文件异常');t=unpack(box,path.read_text(encoding='utf8').strip());require(t['id']==uid,'编号不符');pending.append(t)
            except Exception:bad+=1
        with c:
            c.execute('begin immediate');rev,s=load(c)
            for t in sorted(pending,key=lambda x:(str(x.get('date')),str(x.get('made')))):
                if c.execute('select 1 from mobile_seen where id=?',(t['id'],)).fetchone():continue
                res='已入账';new=copy.deepcopy(s)
                try:
                    if not any(e['id']==t['id'] for e in s['events']):
                        apply_entry(new,t);rev=put(c,new,'iPhone '+t['type']);s=new
                except (ValueError,TypeError,KeyError) as ex:res='未入账 · '+(str(ex)[:60] if isinstance(ex,ValueError) else '格式错误')
                c.execute('insert into mobile_seen values(?,?,?)',(t['id'],res,now()))
            data=summary(c,rev,s)
        target=root/'portfolio.txt';marker=(str(db),str(root),rev,today(),len(data['ack']))
        if force or marker!=getattr(cycle,'last',None) or not target.exists():
            publish(root,box,data);cycle.last=marker
        message=now()+' · 已检查本机同步目录'+('，有 '+str(bad)+' 个文件待核对' if bad else '')
def worker(db):
    global message
    while True:
        try:cycle(db)
        except Exception:message='同步目录不可用，请检查 iCloud 及文件权限，稍后自动重试'
        time.sleep(20)
