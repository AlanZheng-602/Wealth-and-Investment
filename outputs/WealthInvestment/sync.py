import sqlite3, datetime as dt, json,sys,math,time
from pathlib import Path
from contextlib import closing
def configured_accounts():
    rows=json.loads(Path(__file__).with_name('accounts.local.json').read_text(encoding='utf-8-sig'))
    accounts={x['id']:x for x in rows}
    verify(rows and len(accounts)==len(rows) and all(x['group'] in ('fund_key','manual_id','rzrq_fund_key') and x['id'] and x['name'] for x in rows),'请核对本地证券配置')
    return accounts
def now():return dt.datetime.now().isoformat(' ',timespec='seconds')
def today():return now()[:10]
def ensure(c):
    c.execute('create table if not exists daily(day text primary key, stamp text, rev integer, fx real, parts text, total real)')
    c.execute('create table if not exists runs(id integer primary key,stamp text,status text, detail text, rev integer)')
def snapshot(c,rev,s):
    ensure(c);fx=s['fx'];parts=[sum(x['total'] for x in s['stocks'])]
    for k in ('现金','储蓄','定期','基金','在途'):
        parts.append(sum(a['amount']*(fx if a['cur']=='HKD' else 1) for a in s['accounts'] if a['type']==k and a['active']))
    stamp=now();c.execute('insert or replace into daily values(?,?,?,?,?,?)',(stamp[:10],stamp,rev,fx,json.dumps(parts),round(sum(parts),2)))
def info(c):
    return dict(daily=[dict(day=d,time=t,rev=r,fx=f,parts=json.loads(p),total=v) for d,t,r,f,p,v in c.execute('select * from daily order by day')],runs=c.execute('select stamp,status,detail,rev from runs order by id desc limit 15').fetchall(),lastOK=c.execute("select max(stamp) from runs where status in ('已更新','无变化')").fetchone()[0])
def verify(ok,why):
    if not ok:raise ValueError(why)
def merge(s,packet):
    start=dt.date.fromisoformat(packet['from']).isoformat();verify(start<=today(),'查询区间错误')
    accounts=configured_accounts()
    items={x['id']:x for x in packet['items']};verify(len(packet['items'])==len(items) and (not s['stocks'] or len(items)==len(s['stocks'])) and items.keys()==accounts.keys(),'账户不完整或有变化')
    if not s['stocks']:
        s['stocks']=[dict(sourceId=k,name=row['name'],trend=[],trades=[]) for k,row in accounts.items()]
    for key,row in accounts.items():
        name=row['name']
        x=items[key];a=next(y for y in s['stocks'] if y.get('sourceId')==key or ('sourceId' not in y and y['name']==name))
        verify(x['trend'] and isinstance(x['trades'],list) and isinstance(x['hold'],list),'缺少明细')
        verify(all(type(x[k]) in (float,int) and math.isfinite(x[k]) and x[k]>=0 for k in ('total','cash')),'余额错误')
        verify(abs(x['total']-x['cash']-sum(h[4] for h in x['hold']))<.10,'持仓和余额未对平，稍后重试')
        verify(not a['trend'] or x['trend'][-1][0]>=a['trend'][-1][0],'拒绝回退行情日期')
        verify(abs(x['trend'][-1][1]-x['total'])<.10,'净资产与持仓时点不一致')
        if row['group']!='manual_id':
            verify(x['sync'] and dt.datetime.fromisoformat(x['sync'])>=dt.datetime.fromisoformat(a.get('sync') or '1970-01-01'),'股票同步时间缺失或回退')
        elif not x['sync']:x['sync']='上游未提供时间'
        old=[t for t in a['trades'] if t[0]<start];new=x['trades']
        verify(all(start<=dt.date.fromisoformat(t[0]).isoformat()<=today() for t in new),'流水区间错误')
        verify(len(old)+len(new)>=len(a['trades']),'流水条数减少，需人工核对')
        trend={t[0]:t for t in a['trend']+x['trend']}
        a.update(sourceId=key,sync=x['sync'],total=x['total'],cash=x['cash'],hold=x['hold'],trend=[trend[d] for d in sorted(trend)],trades=sorted(old+new,key=lambda t:t[0],reverse=True))
def apply(db,packet=None,fail=False):
    from app import load,put,dump
    with closing(sqlite3.connect(db,timeout=20)) as c,c:
        c.execute('begin immediate');ensure(c);rev,s=load(c);before=dump(s['stocks']);status='失败';detail='MCP 读取失败，保留原账本'
        if packet is not None:
            try:
                merge(s,packet);diff=before!=dump(s['stocks'])
                if diff:rev=put(c,s,'同花顺自动同步')
                status='已更新' if diff else '无变化';detail='已核对配置的证券账户'
            except Exception as ex:
                rev,s=load(c);detail=str(ex)[:80] if type(ex)==ValueError else '数据不完整，未替换证券账户';fail=True
        if fail or packet is not None:c.execute('insert into runs(stamp,status,detail,rev) values(?,?,?,?)',(now(),status,detail,rev))
        snapshot(c,rev,s)
        return {'ok':not fail,'rev':rev,'day':today(),'last':info(c)['runs'][:1]}
def clock(db):
    from app import load
    while True:
        try:
            with closing(sqlite3.connect(db,timeout=15)) as c,c:
                c.execute('begin immediate');ensure(c);rev,s=load(c)
                if not c.execute('select 1 from daily where day=? and rev=?',(today(),rev)).fetchone():snapshot(c,rev,s)
        except sqlite3.Error:pass
        time.sleep(60)
if __name__=='__main__':
    from app import DB
    mode=sys.argv[1];packet=None;fail=mode=='fail'
    if mode=='update':
        try:packet=json.loads(Path(sys.argv[2]).read_text(encoding='utf-8-sig'));verify(isinstance(packet,dict),'bad data')
        except Exception:fail=True;packet=None
    elif mode not in ('fail','snapshot'):sys.exit(2)
    result=apply(DB,packet,fail);print(json.dumps(result));sys.exit(0 if result['ok'] else 1)
